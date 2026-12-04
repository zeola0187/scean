import {clone, hash, json, safeId, SceanError} from './contracts.mjs';
import {nativeAuthorRecords, validateConditionGroups} from './author-worldbook.mjs';

const BRIEF_ID = 'creative-brief';
export const AUTHOR_LIMITS = Object.freeze({brief:4000, maxBrief:16000, text:10000, records:512, changes:24});
const kinds = ['worldbook','rule','knowledge','truth','possibility','note'];
const actions = ['create','revise','deactivate','withdraw'];
const recordFields = ['id','kind','title','text','characterId','keys','locked','dependsOn','revision','status'];
const changeFields = ['id','kind','action','expectedRevision','reason','title','text','characterId','keys','dependsOn'];
export function authorChangeWorkSchema(){
 const string=maxLength=>({type:'string',minLength:1,maxLength});
 const object=(properties,required=Object.keys(properties))=>({type:'object',additionalProperties:false,properties,required});
 const id=string(128),reason=string(2000),expectedRevision={type:'integer',minimum:0};
 const base={id,kind:{type:'string',enum:[...kinds]},action:{type:'string',enum:actions.filter(a=>a==='create'||a==='revise')},expectedRevision,reason};
 const fields={title:string(256),text:string(AUTHOR_LIMITS.text),characterId:id,keys:{type:'array',maxItems:32,items:string(128)},
   dependsOn:{type:'array',maxItems:32,items:object({id,revision:{type:'integer',minimum:1}})}};
 return {oneOf:[
   object({...base,...fields},Object.keys(base)),
   object({...base,action:{type:'string',enum:actions.filter(a=>a==='deactivate'||a==='withdraw')}}),
   object({id:{const:BRIEF_ID},kind:{const:'brief'},action:{const:'revise'},expectedRevision,reason,text:string(AUTHOR_LIMITS.maxBrief)})
 ]};
}

function requireValue(test, code='AUTHOR_INVALID') {
  if (!test) throw new SceanError(code);
}
function fields(value, allowed) {
  requireValue(value && [Object.prototype,null].includes(Object.getPrototypeOf(value)) &&
    Object.keys(value).every(k=>allowed.includes(k)), 'AUTHOR_FIELDS');
}
function list(value, limit) {
  requireValue(Array.isArray(value) && value.length <= limit, 'AUTHOR_LIMIT');
  return value;
}
function prose(value, limit) {
  requireValue(typeof value==='string' && value.trim() && [...value].length<=limit, 'AUTHOR_TEXT_LIMIT');
  return value;
}
function refs(value) {
  list(value,32);
  const ids=new Set();
  for (const ref of value) {
    fields(ref,['id','revision']); safeId(ref.id);
    requireValue(!ids.has(ref.id) && Number.isSafeInteger(ref.revision) && ref.revision>0, 'AUTHOR_DEPENDENCY');
    ids.add(ref.id);
  }
}
function validateContent(row,snapshot) {
  safeId(row.id);
  requireValue(kinds.includes(row.kind) && row.id!==BRIEF_ID, 'AUTHOR_KIND');
  prose(row.title,256); prose(row.text,AUTHOR_LIMITS.text);
  if (row.kind==='knowledge') requireValue(snapshot.characters.some(c=>c.id===row.characterId),'AUTHOR_RECIPIENT');
  else requireValue(!Object.hasOwn(row,'characterId'),'AUTHOR_RECIPIENT');
  if(row.keys!==undefined) {
    requireValue(['worldbook','rule'].includes(row.kind),'AUTHOR_FIELDS');
    for(const key of list(row.keys,32)) prose(key,128);
  }
  if(row.locked!==undefined) requireValue(typeof row.locked==='boolean');
  if(row.dependsOn!==undefined) refs(row.dependsOn);
}
function checkRefs(rows,row) {
  for(const dep of row.dependsOn??[]) {
    const source=rows.get(dep.id);
    requireValue(dep.id!==row.id && source?.status==='active' && source.revision===dep.revision,'AUTHOR_DEPENDENCY');
  }
}
export function validateAuthorBaseline(baseline,snapshot) {
  fields(baseline,['schemaVersion','commission','locks','brief','briefLimit','records','conditionGroups']);
  requireValue(baseline.schemaVersion===1,'AUTHOR_SCHEMA');
  const limit=baseline.briefLimit??AUTHOR_LIMITS.brief;
  requireValue(Number.isSafeInteger(limit)&&limit>0&&limit<=AUTHOR_LIMITS.maxBrief,'AUTHOR_BRIEF_LIMIT');
  prose(baseline.commission,16000); prose(baseline.brief,limit);
  for(const lock of list(baseline.locks,128)) prose(lock,2000);
  const native=nativeAuthorRecords(snapshot), rows=new Map(native.map(row=>[row.id,row]));
  const records=list(baseline.records,AUTHOR_LIMITS.records).map(input=>{
    fields(input,recordFields);validateContent(input,snapshot);
    requireValue(!input.id.startsWith('book-') && !rows.has(input.id) && (input.revision??1)===1 && (input.status??'active')==='active','AUTHOR_BASELINE_RECORD');
    const row={...clone(input),revision:1,status:'active'}; rows.set(row.id,row);return row;
  });
  const visited=new Set(),visiting=new Set();
  function visit(row) {
    if (visited.has(row.id)) return;
    requireValue(!visiting.has(row.id),'AUTHOR_DEPENDENCY_CYCLE');visiting.add(row.id);
    checkRefs(rows,row);for(const r of row.dependsOn??[])visit(rows.get(r.id));
    visiting.delete(row.id);visited.add(row.id);
  }
  for(const row of records) visit(row);
  list(baseline.conditionGroups,64);
  validateConditionGroups(baseline.conditionGroups,snapshot,records);
  return {...clone(baseline),records};
}
export function createAuthorState(snapshot) {
  if(!Object.hasOwn(snapshot,'authorBaseline')) return null;
  validateAuthorBaseline(snapshot.authorBaseline,snapshot);
  requireValue(/^[a-f0-9]{64}$/.test(snapshot.hash),'AUTHOR_PUBLICATION');
  return {schemaVersion:1,publicationHash:snapshot.hash,generation:0,head:null,journal:[]};
}
function baseOf(run) {
  return {runId:run.runId,version:run.version,head:run.head??null,snapshotHash:run.snapshot.hash,authorHead:run.author.head,generation:run.author.generation};
}
function initialRows(snapshot) {
  const baseline=snapshot.authorBaseline;
  const rows=new Map(nativeAuthorRecords(snapshot).map(row=>[row.id,row]));
  for(const row of baseline.records) rows.set(row.id,{...row,status:'active',revision:1});
  rows.set(BRIEF_ID,{id:BRIEF_ID,kind:'brief',text:baseline.brief,revision:1,status:'active'});
  return rows;
}
function limitsFor(snapshot) { return snapshot.authorBaseline.briefLimit??AUTHOR_LIMITS.brief; }
function withoutBase(input) { const {base,...change}=input;return change; }

// Replay the immutable active lineage. A retirement leaves the historical delta in the journal.
function currentWorkspace(run) {
  const rows=initialRows(run.snapshot);
  const journal=new Map(run.author.journal.map(event=>[event.hash,event])), chain=[],seen=new Set();
  for(let head=run.author.head;head!==null;) {
    const event=journal.get(head);
    requireValue(event && !seen.has(head),'AUTHOR_HEAD'); seen.add(head);chain.push(event);head=event.parent;
  }
  const pinned=new Set();
  for(const event of chain.reverse()) {
    for(const change of event.changes) apply(rows,change,run.snapshot,false);
    for(const use of event.uses??[])pinned.add(use.id);
  }
  return {rows,pinned};
}
function apply(rows,change,snapshot,validate=true,pinned=new Set()) {
  const prev=rows.get(change.id);
  if(validate) {
    fields(change,changeFields);safeId(change.id);
    requireValue(actions.includes(change.action) && (kinds.includes(change.kind)||change.kind==='brief'),'AUTHOR_KIND');
    requireValue(Number.isSafeInteger(change.expectedRevision) && change.expectedRevision===(prev?.revision??0),'AUTHOR_REVISION_CONFLICT');
    prose(change.reason,2000);
    requireValue(change.action==='create'?!prev && !change.id.startsWith('book-'):prev?.status==='active','AUTHOR_ACTION_CONFLICT');
    requireValue(!prev?.locked,'AUTHOR_LOCKED');
    requireValue(!pinned.has(change.id),'AUTHOR_KNOWLEDGE_USED');
    requireValue(!prev || prev.kind===change.kind,'AUTHOR_KIND');
  }
  if(change.kind==='brief') {
    if(validate) {
      fields(change,['id','kind','action','expectedRevision','reason','text']);
      requireValue(change.id===BRIEF_ID && change.action==='revise','AUTHOR_BRIEF');
      prose(change.text,limitsFor(snapshot));
    }
    rows.set(BRIEF_ID,{...prev,text:change.text,revision:prev.revision+1});return;
  }
  const revision=(prev?.revision??0)+1;
  if(validate && prev) {
    for(const row of rows.values()) requireValue(row.status!=='active' || !row.dependsOn?.some(ref=>ref.id===prev.id && ref.revision===prev.revision),'AUTHOR_DEPENDENT_EXISTS');
  }
  if(change.action==='deactivate' || change.action==='withdraw') {
    if(validate) fields(change,['id','kind','action','expectedRevision','reason']);
    rows.set(change.id,{...prev,revision,status:change.action==='withdraw'?'withdrawn':'inactive'});return;
  }
  const row={...prev,id:change.id,kind:change.kind,revision,status:'active'};
  for(const key of ['title','text','characterId','keys','dependsOn']) if(Object.hasOwn(change,key)) row[key]=change[key];
  if(validate) {
    requireValue(!prev||row.characterId===prev.characterId,'AUTHOR_RECIPIENT');
    requireValue(['title','text','characterId','keys','dependsOn'].some(key=>Object.hasOwn(change,key)),'AUTHOR_EMPTY_CHANGE');
    validateContent(row,snapshot);checkRefs(rows,row);
  }
  rows.set(row.id,row);
}
// A successful consultation may influence a character even when the final prose paraphrases it.
function readUses(rows,uses,pinned) {
  const added=[];
  for(const use of list(uses,4096)) {
    fields(use,['id','revision','characterId']);
    const row=rows.get(use.id);
    requireValue(row?.kind==='knowledge' && row.status==='active' && row.characterId===use.characterId &&
      row.revision===use.revision,'AUTHOR_KNOWLEDGE_USED');
    if(!pinned.has(use.id)) {pinned.add(use.id);added.push(clone(use));}
  }
  return added;
}
function applyPending(run,rows,pending,pinned) {
  list(pending,AUTHOR_LIMITS.changes);
  const scope=json(baseOf(run));
  for(const p of pending) {
    requireValue(p && json(p.base??null)===scope,'AUTHOR_STALE_SCOPE');
    apply(rows,withoutBase(p),run.snapshot,true,pinned);
  }
}
export function authorView(run,pending=[]) {
  if(!run.author) return null;
  const {rows,pinned}=currentWorkspace(run);
  applyPending(run,rows,pending,pinned);
  const brief=rows.get(BRIEF_ID);rows.delete(BRIEF_ID);
  const {commission,locks,conditionGroups}=run.snapshot.authorBaseline;
  return {commission,locks:clone(locks),brief:brief.text,briefRevision:brief.revision,
    records:clone([...rows.values()]),conditionGroups:clone(conditionGroups),generation:run.author.generation,
    hash:hash({scope:baseOf(run),pending})};
}
export function stageAuthorChanges(run,pending,changes,uses=[]) {
  requireValue(run.author,'AUTHOR_DISABLED');
  const {rows,pinned}=currentWorkspace(run);applyPending(run,rows,pending,pinned);
  readUses(rows,uses,pinned);
  list(changes,AUTHOR_LIMITS.changes); requireValue(changes.length,'AUTHOR_EMPTY_CHANGE');
  const result=clone(pending), base=baseOf(run);
  for(const change of changes) {
    // Idempotent replay of an already staged batch is scoped to this attempt and input.
    if(result.some(p=>p.id===change.id && p.expectedRevision===change.expectedRevision && json(withoutBase(p))===json(change))) continue;
    apply(rows,change,run.snapshot,true,pinned);
    result.push({...clone(change),base:clone(base)});
    requireValue(result.length<=AUTHOR_LIMITS.changes,'AUTHOR_LIMIT');
  }
  return result;
}
function eventHash(run,event) {
  return hash({runId:run.runId,publicationHash:run.author.publicationHash,event});
}
export function commitAuthorChanges(run,commitId,pending,uses=[]) {
  requireValue(run.author,'AUTHOR_DISABLED');safeId(commitId);
  const {rows,pinned}=currentWorkspace(run);applyPending(run,rows,pending,pinned);
  const fresh=readUses(rows,uses,pinned);
  if(!pending.length && !fresh.length)return run.author;
  requireValue(!run.author.journal.some(event=>event.commitId===commitId),'AUTHOR_COMMIT_CONFLICT');
  const event={commitId,parent:run.author.head,baseHead:run.head??null,changes:pending.map(item=>clone(withoutBase(item))),...(fresh.length?{uses:fresh}:{})};
  const digest=eventHash(run,event);
  return {...run.author,generation:run.author.generation+1,head:digest,journal:[...run.author.journal,{...event,hash:digest}]};
}
export function retireAuthorChanges(run,next,target) {
  if(run.author)next.retired.at(-1).predecessorCommit=next.head;
  if(!target.authorChangeHash) return;
  const event=run.author?.journal.find(entry=>entry.hash===target.authorChangeHash);
  requireValue(event && event.commitId===target.commitId && run.author.head===event.hash,'AUTHOR_HEAD');
  next.author.head=event.parent;next.author.generation++;
  next.retired.at(-1).authorChangeHash=event.hash;
}

/** Validate even retired branches on restore. DFS rolls back each changed row in memory;
 * it does not need to materialize a full workspace per historical turn. */
export function validateAuthorHistory(run) {
  const active=run.turns??[], retired=run.retired??[], all=[...active,...retired];
  if(!Object.hasOwn(run.snapshot,'authorBaseline')) {
    requireValue(!Object.hasOwn(run,'author') && !all.some(row=>Object.hasOwn(row,'authorChangeHash')||Object.hasOwn(row,'predecessorCommit')),'AUTHOR_DISABLED');
    return;
  }
  const author=run.author;
  fields(author,['schemaVersion','publicationHash','generation','head','journal']);
  requireValue(author.schemaVersion===1 && author.publicationHash===run.snapshot.hash,'AUTHOR_PUBLICATION');
  const journal=list(author.journal,all.length);
  const turns=new Map(all.map(t=>[t.commitId,t])), byHash=new Map(), children=new Map();
  const authored=all.filter(t=>Object.hasOwn(t,'authorChangeHash'));
  requireValue(journal.length===authored.length && author.generation===journal.length+retired.filter(t=>Object.hasOwn(t,'authorChangeHash')).length,'AUTHOR_GENERATION');
  for(const e of journal) {
    fields(e,['commitId','parent','baseHead','changes','uses','hash']);
    const {hash:digest,...event}=e, t=turns.get(e.commitId);
    requireValue(t && t.authorChangeHash===digest && !byHash.has(digest) && digest===eventHash(run,event),'AUTHOR_RECEIPT');
    requireValue(e.baseHead===null?t.turn===1:turns.get(e.baseHead)?.turn===t.turn-1,'AUTHOR_BASE_HEAD');
    requireValue(e.parent===null || byHash.has(e.parent) && turns.get(byHash.get(e.parent).commitId).turn<t.turn,'AUTHOR_HEAD');
    requireValue(list(e.changes,AUTHOR_LIMITS.changes).length || list(e.uses??[],4096).length,'AUTHOR_EMPTY_CHANGE');
    byHash.set(digest,e);
    if(!children.has(e.parent)) children.set(e.parent,[]);
    children.get(e.parent).push(e);
  }
  for(const t of authored) requireValue(byHash.get(t.authorChangeHash)?.commitId===t.commitId,'AUTHOR_RECEIPT');
  // Retired ordinary turns carry only their predecessor ID, which suffices to verify a branch
  // that crossed any number of unmodified turns before its next author edit.
  const parents=new Map(active.map((turn,i)=>[turn.commitId,active[i-1]?.commitId??null]));
  for(const turn of retired) {
    requireValue(Object.hasOwn(turn,'predecessorCommit'),'AUTHOR_BASE_HEAD');
    parents.set(turn.commitId,turn.predecessorCommit);
  }
  const heads=new Map([[null,null]]);
  for(const turn of all.toSorted((a,b)=>a.turn-b.turn)) {
    const parent=parents.get(turn.commitId);
    requireValue(parent===null?turn.turn===1:turns.get(parent)?.turn===turn.turn-1,'AUTHOR_BASE_HEAD');
    const expected=heads.get(parent),event=byHash.get(turn.authorChangeHash);
    if(event)requireValue(event.parent===expected && event.baseHead===parent,'AUTHOR_HEAD');
    heads.set(turn.commitId,event?.hash??expected);
  }
  requireValue(author.head===heads.get(active.at(-1)?.commitId??null),'AUTHOR_HEAD');
  const rows=initialRows(run.snapshot),pinned=new Set();
  function visit(parent) {
    for(const event of children.get(parent)??[]) {
      const undo=new Map();
      for(const change of event.changes) {
        if(!undo.has(change.id)) undo.set(change.id,rows.get(change.id));
        apply(rows,change,run.snapshot,true,pinned);
      }
      const fresh=readUses(rows,event.uses??[],pinned);
      requireValue(fresh.length===(event.uses?.length??0),'AUTHOR_DUPLICATE_USE');
      visit(event.hash);
      for(const use of fresh)pinned.delete(use.id);
      for(const [id,prior] of undo) {
        if(prior===undefined) rows.delete(id); else rows.set(id,prior);
      }
    }
  }
  visit(null);
}
