import {clone, hash, safeId, SceanError} from './contracts.mjs';
import {boundedConditionJSON, evaluateCondition, validateConditionExpression} from './condition-ast.mjs';
import {admitPublicBindings, publicBindingValues} from './public-state-bindings.mjs';
import {derivedFactsPackage, projectDerivedFacts} from './derived-facts.mjs';
import {projectStoryState} from './state-operations.mjs';
import {validateBlueprint} from './state-blueprint.mjs';
import {selectWorldbooks,snapshotWorldbookSources} from './worldbook.mjs';

const publicRecord = r => r && ['worldbook','rule'].includes(r.kind) && !r.characterId;
const fail = code => {throw new SceanError('WORLDBOOK_CONDITION_'+code);};
function fields(row, required, allowed) {
  if (!row || typeof row !== 'object' || Array.isArray(row) || required.some(k=>!Object.hasOwn(row,k)) || Object.keys(row).some(k=>!allowed.includes(k))) fail('FIELDS');
}

/** Native public records keep the original selector metadata in the immutable snapshot.
 * Ambiguous identities cannot be modified or used as condition targets. */
export function nativeAuthorRecords(snapshot) {
  const rows = new Map();
  selectWorldbooks(snapshot, {config:{maxEntries:0}, onCatalogEligible(entry) {
    if (rows.has(entry.stableId)) { rows.set(entry.stableId,null); return; }
    rows.set(entry.stableId,{id:entry.stableId,kind:'worldbook',title:entry.title || '未命名條目',text:entry.content,keys:entry.keys,revision:1,status:'active',...(entry.authorWriteLocked?{locked:true}:{})});
  }});
  return [...rows.values()].filter(Boolean);
}

/** Verify types and projections at card publication, before any predicate can reach a Run. */
export function validateConditionGroups(groups = [], snapshot, records = []) {
  boundedConditionJSON(groups,{prefix:'WORLDBOOK_CONDITION',nodes:10000,depth:32});
  if (!Array.isArray(groups) || groups.length > 64) fail('GROUP_LIMIT');
  if (!groups.length) return [];
  const available = new Set([...nativeAuthorRecords(snapshot), ...records].filter(publicRecord).map(r=>r.id));
  const groupIds = new Set(), entryIds = new Set();
  const bp = validateBlueprint(snapshot.stateBlueprint, snapshot.characters ?? []);
  const facts = derivedFactsPackage(snapshot.derivedFacts,snapshot.stateBlueprint,snapshot.characters ?? [])?.facts ?? [];
  function use(id) {
    safeId(id);
    if (!available.has(id)) fail('ENTRY_MISSING');
    if (entryIds.has(id)) fail('DUPLICATE_ENTRY');
    entryIds.add(id);
  }
  for (const group of groups) {
    fields(group,['id','variants'],['id','bindings','variants','fallbackEntryId']);
    safeId(group.id);
    if (groupIds.has(group.id)) fail('DUPLICATE_GROUP');
    groupIds.add(group.id);
    if (!Array.isArray(group.variants) || group.variants.length < 1 || group.variants.length > 32) fail('VARIANT_LIMIT');
    const types = admitPublicBindings(group.bindings ?? [], bp ?? {variables:[]}, 'WORLDBOOK_CONDITION');
    for (const fact of facts.filter(f=>f.provideToWriter)) {
      const alias = 'fact-'+fact.id;
      if(types.has(alias)) fail('ALIAS');
      types.set(alias,'boolean');
    }
    const budget = {n:0};
    for (const variant of group.variants) {
      fields(variant,['entryId','when'],['entryId','when']);
      use(variant.entryId);
      if(validateConditionExpression(variant.when,types,budget,0,'WORLDBOOK_CONDITION') !== 'boolean') fail('EXPRESSION_TYPE');
    }
    if (group.fallbackEntryId !== undefined) use(group.fallbackEntryId);
  }
  return clone(groups);
}

function conditionResults(run, groups) {
  const result = new Map();
  if (!groups?.length) return result;
  const state = projectStoryState(run);
  const derived = run.snapshot.derivedFacts ? projectDerivedFacts(run,{writerOnly:true}) : null;
  const facts = Object.fromEntries((derived?.facts ?? []).map(f=>['fact-'+f.id,{status:f.status,value:f.value}]));
  for (const group of groups) {
    const values = {...facts,...(group.bindings?.length ? publicBindingValues(group.bindings,run.snapshot.stateBlueprint,state) : {})};
    const matches = [];
    let unknown = false;
    for (const variant of group.variants) {
      const resolution = evaluateCondition(variant.when,values);
      if(resolution.status !== 'known' || typeof resolution.value !== 'boolean') unknown=true;
      else if(resolution.value) matches.push(variant.entryId);
    }
    const reason = matches.length>1 ? 'condition_ambiguous' : unknown ? 'condition_unknown' : null;
    const active = reason ? null : matches[0] ?? group.fallbackEntryId;
    for(const id of [...group.variants.map(v=>v.entryId),...(group.fallbackEntryId?[group.fallbackEntryId]:[])]) {
      result.set(id,{groupId:group.id,active:id===active,reason:reason ?? (id===active ? (matches.length?'condition_matched':'condition_fallback') : 'condition_false')});
    }
  }
  return result;
}

/** All public audience projections and lookup build from the same committed State + staged attempt records.
 * Character-specific memories are delivered separately by their authorized projector. */
const legacyLiteralBookRepair = {path: "card.data.character_book", contentHash: "27ee8db900bf6e85dcf5299defaec59047e863e95c06fbdbd2e46347d9b3f61a", entryIds: new Set(["0","1","10","11","12","13","14","16","17","18","19","20","21","22","23","24","25","26","27","29","3","30","31","32","33","35","36","37","38","39","4","40","41","42","43","44","45","47","48","49","5","50","55","56","6","7","8","9","200","57","58","59"])};
function removeRetiredDiaryExample(run,path,id,text){
  if(run.runId!=="opening-553cd203-ae42-4a98-a6fa-c93354dff088"||run.snapshot.hash!=="3db1b92c6c5a5e616b79b1f1b847088c6445af130312d152a29f044388ee2580"||!["card.data.character_book","worldbook"].includes(path)||String(id)!=="1"||typeof text!=="string"||hash(text)!=="c7070f7682f870165ff3afc996b2ecbd791c0cb4c6d09066c6fd3fad67c260e9")return text;
  return text.slice(0,672);
}
export function selectRunWorldbooks(run, view, options={}) {
  const literalFlagRepair = run.runId === "opening-553cd203-ae42-4a98-a6fa-c93354dff088" && run.snapshot.hash === "3db1b92c6c5a5e616b79b1f1b847088c6445af130312d152a29f044388ee2580" ? legacyLiteralBookRepair : undefined;
  options = {...options,literalFlagRepair,entryContentCorrection:(path,id,text)=>removeRetiredDiaryExample(run,path,id,text)};
  if (!view) return selectWorldbooks(run.snapshot,options);
  const records = new Map(view.records.filter(publicRecord).map(r=>[r.id,r]));
  const extraEntries = [];
  for(const row of records.values()) {
    if(row.id.startsWith('book-')) continue;
    const keys=row.keys ?? [];
    extraEntries.push({id:row.id,name:row.title,content:row.text,keys,constant:keys.length===0});
  }
  return selectWorldbooks(run.snapshot,{...options,worldView:{
    records, extraEntries, conditions:conditionResults(run,view.conditionGroups), generation:view.generation
  }});
}


/** Prepare the existing human readers without granting a public disclosure permission.
 * State-inapplicable editions disappear from the current catalog; their originals remain in the publication/journal.
 * Player pages may show only unchanged, explicitly published text. Rewriting a public item does not
 * authorize the new text for the player. The dedicated owner reader can inspect it. */
export function effectiveReaderBooks(run, view, {owner=false}={}) {
  if (!view) return {snapshot:run.snapshot};
  const projected = clone(run.snapshot);
  const indexed = new Map();
  const scan = selectWorldbooks(run.snapshot,{config:{maxEntries:0},onCatalogEligible:e=>indexed.set(e.ref,e.stableId)});
  const aliases = new Map(scan.diagnostics.books.filter(b=>b.status==='deduplicated').map(b=>[b.sourceId,b.identicalTo]));
  const records = new Map(view.records.filter(publicRecord).map(r=>[r.id,r]));
  const gates = conditionResults(run,view.conditionGroups);
  const sources = snapshotWorldbookSources(projected), visited = new WeakSet();
  for(const [i,{book}] of sources.entries()) {
    if(!book || !book.entries || typeof book.entries!=='object' || visited.has(book)) continue;
    visited.add(book);
    const path = 'worldbook:'+i;
    const canonical = aliases.get(path) ?? path;
    const entries = Object.entries(book.entries);
    const converted = {};
    // Shared JS references can occur in freshly created non-serialized snapshots. Rebuild
    // each source only once; a skipped alias still points at the same corrected book.
    for(const [index,[key,entry]] of entries.entries()) {
      const id=indexed.get(canonical+':entry:'+index);
      const row=records.get(id), gate=gates.get(id);
      if(gate && !gate.active || row && row.status!=='active' || !owner && row?.revision>1) continue;
      const edited=row?.revision>1;
      const updated=edited?{...entry,name:row.title,content:row.text,keys:row.keys??entry.keys}:entry;
      const content=removeRetiredDiaryExample(run,sources[i].path,updated.id??updated.uid??key,updated.content);
      Object.defineProperty(converted,key,{enumerable:true,writable:true,configurable:true,value:content===updated.content?updated:{...updated,content}});
    }
    book.entries=converted;
  }
  const extras=[...records.values()].filter(r=>owner && !r.id.startsWith('book-') && r.status==='active' && gates.get(r.id)?.active!==false);
  const extraBook=extras.length?{name:'本團世界書',entries:Object.fromEntries(extras.map(r=>[r.id,{name:r.title,content:r.text,keys:r.keys??[],enabled:true}]))}:null;
  return {snapshot:projected,extraBook,readRevision:hash([view.hash,[...gates]])};
}

