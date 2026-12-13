import {validateStoredPlayerView} from './player-view.mjs';
import {validateCharacterWorkspaces} from './character-workspace.mjs';
import {validateSettlementState} from './chapter-settlement.mjs';
import {validateAuthorHistory} from './author-workspace.mjs';
import {validScene} from './scene-snapshot.mjs';
import {validateTemporalRun} from './state-operations.mjs';
import {publicTurnDialogue} from './dialogue-projection.mjs';
import {validateWritingMethodConfig,validateWritingMethodReference} from './writing-method.mjs';
import {validateWritingMode,validateWritingModeReference} from './writing-mode.mjs';
import {validateProseStyle,validateProseStyleReference} from './prose-style.mjs';
import {validatePlayerIdentity} from './player-identity.mjs';
import { SceanError, clone, hash, json, safeId, validateSnapshot, validateState, validProvenanceSpan } from './contracts.mjs';
import { validateMemoryPolicy } from './memory-policy.mjs';
import { validateBlueprint, materializeInitialState, validateBlueprintState, validateBlueprintStateChanges } from './state-blueprint.mjs';
import { normalizeBanList } from './banlist.mjs';
import { applyStatProposal } from './stat-contract.mjs';
import { validateNarrative } from './narrative.mjs';
import {validateCharacterSources} from './character-sources.mjs';

export const SAVE_FORMAT = 'scean.run';
export const POST_BODY_SAVE_CAPABILITY='storyState.postBodyAdjudication.v1';
const postBody=run=>[...(run.turns??[]),...(run.retired??[])].some(t=>t.timeResolution?.receiptVersion===2||t.postBodyPolicy==='post-body-v1')||Object.values(run.worldActivityCheckpoints??{}).some(a=>(a.occurrences??a.append?.occurrences??[]).some(o=>o.recordVersion===2));
// Explicit incompatible author capability, retaining the exact v9 safety limits.
export const AMBIENT_SAVE_CAPABILITIES=Object.freeze(['worldRoutine.v2.ambientPosts.v1']);
export const TIME_CONFIRMATION_CAPABILITY='storyTime.playerConfirmation.v1';
const confirmedTime=run=>run.turns?.some(t=>t.timeConfirmation?.schemaVersion===1)===true;
export const TIME_ORIGIN_CAPABILITY='storyTime.originResolution.v1';
const originTime=run=>run.turns?.some(t=>t.timeConfirmation?.schemaVersion===2||['refine_only','refine_then_advance'].includes(t.timeResolution?.operation?.kind))===true;
export const AUTHOR_SAVE_CAPABILITY='storyArchitect.v1';
export const CHARACTER_COGNITION_SAVE_CAPABILITY='characterCognition.chapterWorkspace.v1';
export const CHARACTER_PERFORMANCE_SAVE_CAPABILITY='characterCognition.performance.v1';
const characterDomains=['chapterSettlement','characterWorkspaces'];
const cognition=run=>characterDomains.some(k=>Object.hasOwn(run??{},k))||Object.hasOwn(run?.snapshot??{},'characterCognitionSeeds');
const methodDomain=run=>Object.hasOwn(run??{},'writingMethod')||[...Object.values(run?.receipts??{}),...Object.values(run?.operationReceipts??{})].some(r=>r?.result?.trace?.writingMethod!==undefined);
export const WRITING_METHOD_SAVE_CAPABILITY='writingMethod.pinned.v1';
const capabilities=run=>[...(methodDomain(run)?[WRITING_METHOD_SAVE_CAPABILITY]:[]),...(cognition(run)?[CHARACTER_COGNITION_SAVE_CAPABILITY]:[]),...(run.snapshot?.characterCognitionSeeds?.performanceVersion===1?[CHARACTER_PERFORMANCE_SAVE_CAPABILITY]:[]),...(run.author?[AUTHOR_SAVE_CAPABILITY]:[]),...(postBody(run)?[POST_BODY_SAVE_CAPABILITY]:[]),...(run.worldRoutine?.schemaVersion===2?AMBIENT_SAVE_CAPABILITIES:[]),...(confirmedTime(run)?[TIME_CONFIRMATION_CAPABILITY]:[]),...(originTime(run)?[TIME_ORIGIN_CAPABILITY]:[])];
export const SAVE_LIMITS = Object.freeze({ bytes: 16 * 1024 * 1024, depth: 64, nodes: 300000, turns: 1000, retired: 256, receipts: 4096, records: 100000 });
const ROOT = [...characterDomains,'author','worldRoutine','worldActivityCheckpoints','storyClock','baselineStoryClock','storyEpoch','storyRevision','worldActivity','baselineWorldActivity','schemaVersion','runId','version','head','snapshot','openingId','baselineState','baselineProvenance','state','stateProvenance','memories','playerHistory','turns','receipts','operationReceipts','retired','banList','proseStyle','writingMode','writingMethod','createdAt','updatedAt'];
const ROOT_D = [...ROOT, 'narrative'];
const fail = code => { throw new SceanError(code); };
const plain = v => v && typeof v === 'object' && !Array.isArray(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v));
const same = (a,b) => json(a) === json(b);
const integer = (v, min=0) => Number.isSafeInteger(v) && v >= min;
const fields = (v, allowed, required=[]) => { if (!plain(v) || required.some(k=>!Object.hasOwn(v,k)) || Object.keys(v).some(k=>!allowed.includes(k))) fail('SAVE_FIELDS'); };
const digest = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const ENV = /^(?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|bearer[_-]?token|providerCredentials|credentials|permissionToken|csrfToken|hostLease|sdkPath|runtimePath|profilePath|dataRoot|tempPath)$/i;
// Environment paths: Windows drive, UNC share, file URL, or a POSIX path with at least two
// segments whose first segment looks like a directory name ("/home/...", "/../...").
// Story text that merely starts with a slash ("/24" units, "/roll" inputs, "/3 天") is content.
const ABS = /^(?:[a-z]:[\\/]|\\\\|file:\/\/|\/[A-Za-z_.~][\w.~-]*\/)/i;

// This is a structural portability boundary, not a semantic secret classifier.
// Unknown story keys remain intact. No payload-provided reference is opened.
function capacityExceeded(metric,value) {
  const limit=SAVE_LIMITS[metric], error=new SceanError('SAVE_LIMIT','可攜存檔容量超限（'+metric+' '+value+' / '+limit+'）。本次變更尚未保存。');
  error.capacity={metric,value,limit};throw error;
}
function bounded(value, { portability=true }={}) {
  let nodes=0,checkPortability=false; const active=new Set(),cardSelectors=new WeakSet();
  function walk(v, depth,cardPointer=false,at='') {
    if (++nodes > SAVE_LIMITS.nodes) capacityExceeded('nodes',nodes);
    if (depth > SAVE_LIMITS.depth) capacityExceeded('depth',depth);
    if (typeof v === 'string') { if(Buffer.byteLength(v,'utf8')>SAVE_LIMITS.bytes)capacityExceeded('bytes',Buffer.byteLength(v,'utf8'));if (checkPortability && ABS.test(v)&&!cardPointer) { const e=new SceanError('SAVE_ENVIRONMENT_PATH'); e.portabilityPath=at; throw e; } if (/\p{Surrogate}/u.test(v)) fail('SAVE_UNICODE'); return; }
    if (v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) return;
    if ((!Array.isArray(v) && !plain(v)) || active.has(v)) fail('SAVE_JSON');
    if (Object.getOwnPropertySymbols(v).length) fail('SAVE_JSON'); active.add(v);
    const descriptors=Object.getOwnPropertyDescriptors(v);
    for (const [key,d] of Object.entries(descriptors)) {
      if (Array.isArray(v) && key==='length') continue;
      if (['__proto__','constructor','prototype'].includes(key) || !Object.hasOwn(d,'value') || !d.enumerable) fail('SAVE_JSON');
      if (Array.isArray(v) && !/^(0|[1-9]\d*)$/.test(key)) fail('SAVE_JSON');
      if (checkPortability && ENV.test(key)) {
        const error=new SceanError('SAVE_ENVIRONMENT_FIELD');
        error.portabilityPath=at+'/'+key.replaceAll('~','~0').replaceAll('/','~1');
        error.portabilityField=key;
        throw error;
      }
      if (checkPortability && /^(?:\$ref|\$include|externalFile|loadFrom|filePath)$/i.test(key) && typeof d.value==='string' && /^(?:\.\.[\\/]|https?:|file:|[a-z]:|[\\/])/i.test(d.value)) fail('SAVE_EXTERNAL_REFERENCE');
      if (/\p{Surrogate}/u.test(key)) fail('SAVE_UNICODE');
      walk(d.value,depth+1,key==='path'&&cardSelectors.has(v),at+'/'+key.replaceAll('~','~0').replaceAll('/','~1'));
    }
    if (Array.isArray(v) && Object.keys(v).length!==v.length) fail('SAVE_JSON'); active.delete(v);
  }
  // Complete the data-only validation before examining any domain fields: a
  // getter/proxy-shaped payload must not execute through selector validation.
  walk(value,0); const bytes=Buffer.byteLength(json(value),'utf8');
  if (bytes > SAVE_LIMITS.bytes) capacityExceeded('bytes',bytes);
  if(portability){
    const run=value?.format===SAVE_FORMAT?value.run:value,snapshot=run?.schemaVersion===1?run.snapshot:null;
    if(snapshot){
      // Only the two canonical roster locations may contain this exception.
      // Revalidate each binding's exact card target and digest. A `path` in an
      // arbitrary extension or a merely similar object remains nonportable.
      for(const actors of [snapshot.characters,snapshot.card?.data?.extensions?.scean?.characters])if(Array.isArray(actors))for(const actor of actors){
        try{validateCharacterSources(actor,snapshot);}catch{continue;}
        for(const source of actor?.sourceBindings?.sources??[])if(source.kind==='card_field'&&typeof source.path==='string'&&source.path.startsWith('/data/')&&!source.path.split('/').some(part=>part==='.'||part==='..')&&!/[\\\u0000-\u001f]/.test(source.path))cardSelectors.add(source);
      }
    }
    nodes=0;checkPortability=true;walk(value,0);
  }
  return {nodes,bytes};
}

/** Static pre-start check: would a Run started from this snapshot be portable (savable/exportable)?
 * Returns null, or {code, path} with a JSON pointer into the snapshot. Same rules as the save boundary. */
export function snapshotPortabilityIssue(snapshot) {
  try { bounded({schemaVersion:1,snapshot}); return null; }
  catch (e) { if (!(e instanceof SceanError)) throw e; return {code:e.code, path:typeof e.portabilityPath==='string'?e.portabilityPath.replace(/^\/snapshot/,''):null}; }
}

/** Parse raw JSON without accepting duplicate members, before normal JSON.parse. */
export function parseRunBundle(raw) {
  if (typeof raw !== 'string') fail('SAVE_JSON');
  if (Buffer.byteLength(raw,'utf8') > SAVE_LIMITS.bytes) fail('SAVE_LIMIT');
  let i=0,nodes=0; const ws=()=>{while(/[\x20\t\r\n]/.test(raw[i]??'!'))i++;};
  const string=()=> { const start=i++; while(i<raw.length){const c=raw[i++];if(c==='"'){try{return JSON.parse(raw.slice(start,i));}catch{fail('SAVE_JSON');}}if(c==='\\')i++;}fail('SAVE_JSON'); };
  function value(depth) {
    if(++nodes>SAVE_LIMITS.nodes || depth>SAVE_LIMITS.depth) fail('SAVE_LIMIT'); ws();
    if(raw[i]==='"'){string();return;}
    if(raw[i]==='{') { i++;ws();const keys=new Set();if(raw[i]==='}'){i++;return;}
      while(true){ws();if(raw[i]!=='"')fail('SAVE_JSON');const k=string();if(keys.has(k))fail('SAVE_DUPLICATE_MEMBER');keys.add(k);ws();if(raw[i++]!==':')fail('SAVE_JSON');value(depth+1);ws();const c=raw[i++];if(c==='}')return;if(c!==',')fail('SAVE_JSON');}
    }
    if(raw[i]==='['){i++;ws();if(raw[i]===']'){i++;return;}while(true){value(depth+1);ws();const c=raw[i++];if(c===']')return;if(c!==',')fail('SAVE_JSON');}}
    const match=/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(raw.slice(i));if(!match)fail('SAVE_JSON');i+=match[0].length;
  }
  value(0);ws();if(i!==raw.length)fail('SAVE_JSON');
  try { const parsed=JSON.parse(raw);bounded(parsed);return parsed; } catch(e) { if(e instanceof SceanError)throw e;fail('SAVE_JSON'); }
}

function checkSources(records, turns, run, kind) {
  if (!Array.isArray(records) || records.length>SAVE_LIMITS.records) fail('SAVE_LIMIT');
  const byId=new Map(), known=new Set(run.snapshot.characters.map(c=>c.id));
  for(const row of records) {
    if(!plain(row))fail('SAVE_RECORD');safeId(row.id);if(byId.has(row.id))fail('SAVE_DUPLICATE_ID');byId.set(row.id,row);
    if(!integer(row.version,1) || typeof row.text!=='string' || !row.text.trim() || row.text.length>10000)fail('SAVE_RECORD');
    const s=row.source, t=s&&turns.get(s.commitId);
    fields(s,['runId','turn','commitId','bodyHash','requestId','attemptId','snapshotHash','cardId','revision','rosterHash'],['runId','turn','commitId','bodyHash','requestId','attemptId','snapshotHash','cardId','revision','rosterHash']);
    if(!t || s.runId!==run.runId || s.turn!==t.turn || s.bodyHash!==t.bodyHash || s.requestId!==t.requestId || s.attemptId!==t.attemptId || s.snapshotHash!==run.snapshot.hash || s.cardId!==run.snapshot.cardId || !same(s.revision,run.snapshot.revision) || s.rosterHash!==hash(run.snapshot.characters))fail('SAVE_SOURCE');
    if(kind==='memory'){fields(row,['id','version','source','text','characterIds','visibility','participants','quotes','metadata','schemaVersion','access','knowers','epistemic','credibility']);validateMemoryPolicy(row,known);}
    else {fields(row,['id','version','source','text','epistemic','credibility','participants','quotes','metadata','schemaVersion','role','scope']);if(row.schemaVersion!==1 || row.role!=='player_history' || !same(row.scope,{kind:'player_only'}) || !plain(row.epistemic)||Object.keys(row.epistemic).length!==1||!['fact','experience','belief','rumor','unverified'].includes(row.epistemic.kind) || !['confirmed','subjective','unverified','disputed'].includes(row.credibility))fail('SAVE_PLAYER_HISTORY');}
    fields(row.participants,['speakers','actors','decisionMakers'],['speakers','actors','decisionMakers']);
    for(const ids of Object.values(row.participants)) if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(id=>id!=='player'&&!known.has(id)))fail('SAVE_RECORD_ACTOR');
    if(row.quotes!==undefined) {if(!Array.isArray(row.quotes)||row.quotes.length>20)fail('SAVE_QUOTES');for(const q of row.quotes){fields(q,['speakerId','text'],['speakerId','text']);if(typeof q.text!=='string'||!q.text.trim()||q.text.length>10000||!t.body.includes(q.text)||(q.speakerId!==null&&q.speakerId!=='player'&&!known.has(q.speakerId)))fail('SAVE_QUOTES');}}
  }
  const owned=new Set();
  for(const t of turns.values()) {
    const ids=kind==='memory'?t.memoryIds:t.playerHistoryIds;
    if(!Array.isArray(ids)||ids.length>100||new Set(ids).size!==ids.length)fail('SAVE_RECORD_IDS');
    for(const id of ids){if(owned.has(id)||byId.get(id)?.source.commitId!==t.commitId)fail('SAVE_RECORD_IDS');owned.add(id);}
  }
  if(owned.size!==records.length)fail('SAVE_RECORD_IDS');return byId;
}

function validateRun(run, { narrative=false, player=false }={}) {
  fields(run,[...(narrative?ROOT_D:ROOT),...(player?['playerIdentity']:[])],['schemaVersion','runId','version','head','snapshot','state','memories','playerHistory','turns','receipts','operationReceipts','retired','banList','createdAt','updatedAt']);
  if(Object.hasOwn(run,'writingMethod'))validateWritingMethodConfig(run.writingMethod,run.runId);
  if(run.writingMode!==undefined)validateWritingMode(run.writingMode,run.runId);
  if(run.proseStyle!==undefined)validateProseStyle(run.proseStyle,run.runId);
  if(run.schemaVersion!==1)fail('SAVE_RUN_VERSION');safeId(run.runId);if(!integer(run.version))fail('SAVE_RUN_VERSION');
  if(player){if(!Object.hasOwn(run,'playerIdentity'))fail('INVALID_PLAYER_IDENTITY');validatePlayerIdentity(run.playerIdentity,run);}
  if(run.openingId!==undefined)safeId(run.openingId);
  if(!digest(run.snapshot?.hash))fail('SAVE_SNAPSHOT_HASH');const snap=validateSnapshot(run.snapshot);
  const bp=validateBlueprint(snap.stateBlueprint,snap.characters), initial=materializeInitialState(bp,snap.initialState,snap.characters);
  validateBlueprintState(bp,run.state,snap.characters);
  if(!Array.isArray(run.turns)||run.turns.length>SAVE_LIMITS.turns||!Array.isArray(run.retired)||run.retired.length>SAVE_LIMITS.retired)fail('SAVE_LIMIT');
  if(!plain(run.receipts)||!plain(run.operationReceipts)||Object.keys(run.receipts).length+Object.keys(run.operationReceipts).length>SAVE_LIMITS.receipts)fail('SAVE_LIMIT');
  if(!same(normalizeBanList(run.banList),run.banList)||typeof run.createdAt!=='string'||typeof run.updatedAt!=='string'||!Number.isFinite(Date.parse(run.createdAt))||!Number.isFinite(Date.parse(run.updatedAt)))fail('SAVE_RUN_METADATA');
  const turns=new Map(),requests=new Set(),attempts=new Set();let previous;
  for(let index=0;index<run.turns.length;index++) {
    const t=run.turns[index];fields(t,['authorChangeHash','clockBefore','clockAfter','worldActivityBefore','worldActivityAfter','timeResolution','timeConfirmation','turn','requestId','commitId','input','body','bodyHash','dialoguePresentation','playerView','sceneSnapshot','stateBefore','stateAfter','memoryIds','playerHistoryIds','attemptId','committedAt','commitVersion','stateProvenanceBefore','stateProvenanceAfter','stateProvenanceSpan'],['turn','requestId','commitId','input','body','bodyHash','stateBefore','stateAfter','memoryIds','playerHistoryIds','attemptId','committedAt']);
    for(const key of ['requestId','commitId','attemptId'])safeId(t[key]);
    if(t.turn!==index+1 || turns.has(t.commitId)||requests.has(t.requestId)||attempts.has(t.attemptId)||typeof t.input!=='string'||!t.input.trim()||t.input.length>20000||typeof t.body!=='string'||!t.body.trim()||t.body.length>200000||t.bodyHash!==hash(t.body)||typeof t.committedAt!=='string'||!Number.isFinite(Date.parse(t.committedAt)))fail('SAVE_TURN');
    if(t.sceneSnapshot!==undefined&&!validScene(t.sceneSnapshot,snap.characters))fail('SAVE_SCENE_SNAPSHOT');
    if(t.playerView!==undefined&&!validateStoredPlayerView(t.playerView))fail('SAVE_TURN');validateBlueprintState(bp,t.stateBefore,snap.characters);validateBlueprintState(bp,t.stateAfter,snap.characters);
    if(t.commitVersion!==undefined&&(!integer(t.commitVersion,1)||t.commitVersion>run.version||(index&&run.turns[index-1].commitVersion>=t.commitVersion)))fail('SAVE_TURN_VERSION');
    if(previous&&!same(previous,t.stateBefore))fail('SAVE_STATE_CHAIN');previous=t.stateAfter;turns.set(t.commitId,t);requests.add(t.requestId);attempts.add(t.attemptId);
  }
  const head=run.turns.at(-1)?.commitId??null;if(run.head!==head||run.version<run.turns.length)fail('SAVE_HEAD');
  if(previous&&!same(previous,run.state))fail('SAVE_STATE_CHAIN');
  if(run.baselineState!==undefined){validateBlueprintState(bp,run.baselineState,snap.characters);if(!same(run.turns[0]?.stateBefore??run.state,run.baselineState))fail('SAVE_BASELINE_STATE');}
  // Blueprint runs have an explicit immutable initial-state contract.
  if(bp&&!same(run.turns[0]?.stateBefore??run.state,initial.state))fail('SAVE_INITIAL_STATE');
  const memories=checkSources(run.memories,turns,run,'memory'),history=checkSources(run.playerHistory,turns,run,'history');
  const retired=new Set();
  for(const row of run.retired){
    fields(row,['authorChangeHash','predecessorCommit','postBodyPolicy','calendarCut','worldActivityBefore','worldActivityAfter','commitId','requestId','attemptId','turn','bodyHash','reason','operationId','retiredAtVersion','replacedBy'],['commitId','requestId','attemptId','turn','bodyHash','reason','operationId','retiredAtVersion','replacedBy']);
    for(const k of ['commitId','requestId','attemptId','operationId'])safeId(row[k]);
    if(row.replacedBy!==null)safeId(row.replacedBy);
    if(retired.has(row.commitId)||turns.has(row.commitId)||requests.has(row.requestId)||attempts.has(row.attemptId)||!integer(row.turn,1)||!integer(row.retiredAtVersion,1)||row.retiredAtVersion>run.version||!digest(row.bodyHash)||!['rollback','regenerate'].includes(row.reason)||(row.reason==='rollback'&&row.replacedBy!==null)||(row.reason==='regenerate'&&row.replacedBy===null))fail('SAVE_AUDIT');retired.add(row.commitId);requests.add(row.requestId);attempts.add(row.attemptId);
  }
  for(const [requestId,r] of Object.entries(run.receipts)) {
    safeId(requestId);if(!plain(r)||!digest(r.inputHash))fail('SAVE_RECEIPT');safeId(r.commitId);safeId(r.attemptId);
    if(r.status==='retired') { fields(r,['status','inputHash','commitId','attemptId','retiredBy','retiredAtVersion'],['status','inputHash','commitId','attemptId','retiredBy','retiredAtVersion']);const audit=run.retired.find(x=>x.commitId===r.commitId);if(!audit||audit.requestId!==requestId||audit.attemptId!==r.attemptId||audit.operationId!==r.retiredBy||audit.retiredAtVersion!==r.retiredAtVersion)fail('SAVE_RECEIPT');safeId(r.retiredBy);continue; }
    fields(r,['status','inputHash','timeConfirmation','commitId','attemptId','result'],['inputHash','commitId','attemptId','result']);const t=turns.get(r.commitId),v=r.result;
    if(r.status!==undefined&&r.status!=='committed')fail('SAVE_RECEIPT');
    fields(v,['storyClock','candidateRef','runId','requestId','version','turn','body','state','memories','playerHistory','commitId','status','trace'],['runId','requestId','version','turn','body','state','memories','commitId','status']);
    checkTrace(v.trace,t?.attemptId);
    if(!t||t.requestId!==requestId||r.attemptId!==t.attemptId||r.inputHash!==hash(t.input)||v.status!=='committed'||v.runId!==run.runId||v.requestId!==requestId||v.commitId!==t.commitId||v.turn!==t.turn||v.body!==t.body||!integer(v.version,1)||v.version>run.version||(t.commitVersion!==undefined&&v.version!==t.commitVersion)||!same(v.state,t.stateAfter)||!same(v.memories,t.memoryIds.map(id=>memories.get(id)))||!same(v.playerHistory??[],t.playerHistoryIds.map(id=>history.get(id))))fail('SAVE_RECEIPT');
  }
  for(const t of turns.values())if(run.receipts[t.requestId]?.commitId!==t.commitId||run.receipts[t.requestId]?.status==='retired')fail('SAVE_RECEIPT');
  for(let i=1;i<run.turns.length;i++)if(run.receipts[run.turns[i-1].requestId].result.version>=run.receipts[run.turns[i].requestId].result.version)fail('SAVE_TURN_VERSION');
  for(let i=1;i<run.retired.length;i++)if(run.retired[i-1].retiredAtVersion>=run.retired[i].retiredAtVersion)fail('SAVE_AUDIT');
  for(const row of run.retired){if(run.receipts[row.requestId]?.status!=='retired'||run.receipts[row.requestId]?.commitId!==row.commitId||!run.operationReceipts[row.operationId])fail('SAVE_AUDIT');if(row.replacedBy&&!turns.has(row.replacedBy)&&!retired.has(row.replacedBy))fail('SAVE_AUDIT');}
  for(const [operationId,r] of Object.entries(run.operationReceipts)){
    safeId(operationId);fields(r,['kind','fingerprint','request','result'],['kind','fingerprint','request','result']);const v=r.result,q=r.request;
    if(!['rollback','regenerate'].includes(r.kind)||!digest(r.fingerprint)||!plain(v))fail('SAVE_OPERATION_RECEIPT');
    const requestFields=['kind','runId','operationId','expectedVersion','expectedHead',...(r.kind==='regenerate'?['requestId','guidance']:[])];
    fields(q,requestFields,requestFields);
    if(q.kind!==r.kind||q.runId!==run.runId||q.operationId!==operationId||!integer(q.expectedVersion)||q.expectedHead!==v.retiredCommitId||q.expectedVersion!==v.version-1||hash(q)!==r.fingerprint)fail('SAVE_OPERATION_REQUEST');
    safeId(q.expectedHead);
    if(r.kind==='regenerate'){
      safeId(q.requestId);
      if(q.requestId!==v.requestId||typeof q.guidance!=='string'||q.guidance.length>10000||(q.guidance!==''&&!q.guidance.trim()))fail('SAVE_OPERATION_REQUEST');
    }
    fields(v,['storyClock','candidateRef','status','kind','runId','operationId','version','head','retiredCommitId','requestId','commitId','turn','body','state','memories','playerHistory','trace','retiredBy','retiredAtVersion'],['status','kind','runId','operationId','version','head','retiredCommitId']);
    if(v.kind!==r.kind||v.runId!==run.runId||v.operationId!==operationId||!integer(v.version,1)||v.version>run.version||!retired.has(v.retiredCommitId)||!['committed','retired'].includes(v.status))fail('SAVE_OPERATION_RECEIPT');
    if(v.head!==null&&!turns.has(v.head)&&!retired.has(v.head))fail('SAVE_OPERATION_RECEIPT');
    const target=run.retired.find(x=>x.commitId===v.retiredCommitId);if(target.operationId!==operationId||target.reason!==r.kind||target.retiredAtVersion!==v.version)fail('SAVE_OPERATION_RECEIPT');
    if(r.kind==='regenerate'&&target.replacedBy!==v.commitId)fail('SAVE_OPERATION_RECEIPT');
    if(v.status==='retired'){
      if(['body','state','memories','playerHistory','trace','turn'].some(k=>Object.hasOwn(v,k))||r.kind!=='regenerate'||!retired.has(v.commitId))fail('SAVE_OPERATION_RECEIPT');
      const a=run.retired.find(x=>x.commitId===v.commitId);if(a.requestId!==v.requestId||a.operationId!==v.retiredBy||a.retiredAtVersion!==v.retiredAtVersion)fail('SAVE_OPERATION_RECEIPT');
    }else if(r.kind==='regenerate'){
      const t=turns.get(v.commitId);if(!t||v.head!==t.commitId||target.replacedBy!==t.commitId||v.requestId!==t.requestId||v.turn!==t.turn||v.body!==t.body||!same(v.state,t.stateAfter)||!same(v.memories,t.memoryIds.map(id=>memories.get(id)))||!same(v.playerHistory??[],t.playerHistoryIds.map(id=>history.get(id))))fail('SAVE_OPERATION_RECEIPT');checkTrace(v.trace,t.attemptId);
    }else if(['requestId','commitId','turn','body','state','memories','playerHistory','trace','retiredBy','retiredAtVersion'].some(k=>Object.hasOwn(v,k)))fail('SAVE_OPERATION_RECEIPT');
  }
  const provenance=(rows,allowed)=>{if(!Array.isArray(rows)||!bp)fail('SAVE_PROVENANCE');const seen=new Set();for(const p of rows){fields(p,['target','kind','operation','blueprintId','blueprintVersion','source'],['target','kind','blueprintId','blueprintVersion','source']);if(p.blueprintId!==bp.id||p.blueprintVersion!==bp.version||typeof p.target!=='string'||seen.has(json(p)))fail('SAVE_PROVENANCE');seen.add(json(p));if(p.kind==='initial'){if(!initial.provenance.some(x=>same(x,p)))fail('SAVE_PROVENANCE');}else if(!['declared-update','dynamic'].includes(p.kind)||!['set','remove'].includes(p.operation)||!allowed.has(p.source?.id)||!integer(p.source.version,1)||p.source.version>run.version)fail('SAVE_PROVENANCE');}for(const p of initial.provenance)if(!rows.some(x=>same(x,p)))fail('SAVE_PROVENANCE');};
  if(bp&&!Array.isArray(run.stateProvenance))fail('SAVE_PROVENANCE');
  if(run.baselineProvenance!==undefined&&(!bp||!same(run.baselineProvenance,initial.provenance)))fail('SAVE_PROVENANCE');
  if(run.stateProvenance!==undefined)provenance(run.stateProvenance,turns);
  const deltas=new Map();
  for(const row of run.stateProvenance??[]) if(row.kind!=='initial'){
    if(!deltas.has(row.source.id))deltas.set(row.source.id,[]);
    deltas.get(row.source.id).push(row);
  }
  const preceding=new Map();let lastProvenance,offset=initial.provenance?.length??0;
  for(const t of run.turns){
    const count=deltas.get(t.commitId)?.length??0;
    if(t.stateProvenanceSpan!==undefined) {
      if(!run.author || !bp || t.stateProvenanceBefore!==undefined || t.stateProvenanceAfter!==undefined ||
          !validProvenanceSpan(t.stateProvenanceSpan,run.stateProvenance,t.commitId,offset,count))fail('SAVE_PROVENANCE');
      lastProvenance=null;
    } else if(run.author && bp && (t.stateProvenanceBefore===undefined || t.stateProvenanceAfter===undefined))fail('SAVE_PROVENANCE');
    offset+=count;
    if(t.stateProvenanceBefore!==undefined){provenance(t.stateProvenanceBefore,preceding);if(lastProvenance&&!same(lastProvenance,t.stateProvenanceBefore))fail('SAVE_PROVENANCE');}
    preceding.set(t.commitId,t);
    if(t.stateProvenanceAfter!==undefined){provenance(t.stateProvenanceAfter,preceding);lastProvenance=t.stateProvenanceAfter;}
  }
  if(lastProvenance&&!same(lastProvenance,run.stateProvenance))fail('SAVE_PROVENANCE');
  if(bp)for(const t of run.turns){
    const rows=deltas.get(t.commitId)??[],changes=[];
    for(const p of rows){
      let target;try{target=JSON.parse(p.target);}catch{fail('SAVE_PROVENANCE');}
      if(!Array.isArray(target)||target.length!==4)fail('SAVE_PROVENANCE');
      const [scope,characterId,category,key]=target;
      const change={scope,...(characterId===null?{}:{characterId}),category,key,operation:p.operation,...(scope==='character'?{visibility:'public'}:{})};
      const bucket=(scope==='world'?t.stateAfter.world:t.stateAfter.characters[characterId]?.public)?.[category];
      if(p.operation==='set'){if(!plain(bucket)||!Object.hasOwn(bucket,key))fail('SAVE_PROVENANCE');change.value=clone(bucket[key]);}
      else if(bucket&&Object.hasOwn(bucket,key))fail('SAVE_PROVENANCE');
      const receiptVersion=run.receipts[t.requestId].result.version;if(p.source.version!==receiptVersion)fail('SAVE_PROVENANCE');
      const expected=validateBlueprintStateChanges(bp,[change],snap.characters,{source:{id:t.commitId,version:receiptVersion},publicView:true});
      if(!same(expected,[p]))fail('SAVE_PROVENANCE');changes.push(change);
    }
    const applied=applyStatProposal({contractVersion:2,stateChanges:changes,memories:[]},t.stateBefore,snap.characters,t.body,{publicView:true});
    if(!same(applied.state,t.stateAfter))fail('SAVE_PROVENANCE_STATE');
  }
  validateAuthorHistory(run);
  validateCharacterWorkspaces(run);validateSettlementState(run.chapterSettlement,run);
  if(narrative)validateNarrative(run);validateTemporalRun(run);
  const safe=clone(run);for(const turn of safe.turns){if(turn.dialoguePresentation){const display=publicTurnDialogue(safe,turn);if(display.dialoguePresentation)turn.dialoguePresentation=display.dialoguePresentation;else delete turn.dialoguePresentation;}}return safe;
}

function checkTrace(trace,attemptId){
  if(trace===undefined)return;
  fields(trace,['attemptId','operationId','stages','proseStyle','writingMode','writingMethod'],['attemptId','stages']);
  if(Object.hasOwn(trace,'writingMethod'))validateWritingMethodReference(trace.writingMethod);
  if(trace.writingMode!==undefined)validateWritingModeReference(trace.writingMode);
  if(trace.proseStyle!==undefined)validateProseStyleReference(trace.proseStyle);
  if(trace.attemptId!==attemptId)fail('SAVE_RECEIPT');safeId(trace.attemptId);if(trace.operationId!==undefined)safeId(trace.operationId);
  if(!Array.isArray(trace.stages)||trace.stages.length>256)fail('SAVE_RECEIPT');
  const modelStages=['director','architect','character','adjudicate','draft','prose','prose_repair','writer','writer_repair','post_stat'];
  for(const [i,stage] of trace.stages.entries()) {
    fields(stage,['stage','status'],['stage','status']);
    if(!modelStages.includes(stage.stage) && stage.stage!=='validation')fail('SAVE_RECEIPT');
    if(stage.status==='completed')continue;
    if(stage.status==='reused' && modelStages.includes(stage.stage))continue;
    if(stage.stage==='character'&&stage.status==='unavailable'&&
      trace.stages.slice(i+1).some(row=>row.stage==='director'&&['completed','reused'].includes(row.status)))continue;
    const directorResumed=stage.stage==='architect' && stage.status==='failed' &&
      trace.stages.slice(i+1).some(row=>row.stage==='director' && ['completed','reused'].includes(row.status));
    if(!directorResumed)fail('SAVE_RECEIPT');
  }
}
function portableReceipt(receipt) {
  const out=clone(receipt);
  if(out.result?.trace?.proseStyle?.revision===0)delete out.result.trace.proseStyle;
  if(out.result?.trace)out.result.trace={...(out.result.trace.writingMethod?{writingMethod:clone(out.result.trace.writingMethod)}:{}),...(out.result.trace.writingMode?{writingMode:clone(out.result.trace.writingMode)}:{}),...(out.result.trace.proseStyle?{proseStyle:clone(out.result.trace.proseStyle)}:{}),attemptId:out.result.trace.attemptId,...(out.result.trace.operationId?{operationId:out.result.trace.operationId}:{}),stages:(out.result.trace.stages??[]).map(s=>({stage:s.stage,status:s.status}))};
  return out;
}
// v9 retains explicit presence declarations for optional portable domains.
// Rehashing a payload after accidentally dropping identity/style/history must
// not silently turn it into a different kind of saved Run.
function portableDomains(run){return [...(run.author?['author']:[]),...(run.worldRoutine?['worldRoutine']:[]),'storyClock','worldActivity','worldActivityCheckpoints',...['narrative','playerIdentity','proseStyle','writingMode','writingMethod',...characterDomains].filter(k=>Object.hasOwn(run,k)),...(run.turns?.some(t=>Object.hasOwn(t,'dialoguePresentation'))?['dialoguePresentation']:[])].sort();}
const legacySaveVersion=run=>cognition(run)?15:run.author?14:postBody(run)?13:originTime(run)?12:confirmedTime(run)?11:run.worldRoutine?.schemaVersion===2?10:run.storyClock?9:run.turns.some(t=>t.dialoguePresentation)?7:(run.writingMode!==undefined||Object.values(run.receipts).some(r=>r.result?.trace?.writingMode!==undefined))?6:(run.proseStyle!==undefined||Object.values(run.receipts).some(r=>r.result?.trace?.proseStyle!==undefined))?5:Object.hasOwn(run,'playerIdentity')?4:Object.hasOwn(run,'narrative')?(run.narrative.schemaVersion===2?3:2):1;
export function encodeRunBundle(run,{onCapacity}={}) {
  // Never copy Host/provider fields or raw attempt traces into the portable domain.
  const hasNarrative=Object.hasOwn(run,'narrative'),hasPlayer=Object.hasOwn(run,'playerIdentity');
  const portable=Object.fromEntries([...(hasNarrative?ROOT_D:ROOT),...(hasPlayer?['playerIdentity']:[])].filter(k=>Object.hasOwn(run,k)).map(k=>{const d=Object.getOwnPropertyDescriptor(run,k);if(!Object.hasOwn(d,'value'))fail('SAVE_JSON');bounded(d.value,{portability:false});return[k,clone(d.value)];}));
  if(portable.head===undefined)portable.head=portable.turns?.at(-1)?.commitId??null;portable.operationReceipts??={};portable.retired??=[];portable.playerHistory??=[];
  portable.receipts=Object.fromEntries(Object.entries(portable.receipts??{}).map(([key,value])=>[key,portableReceipt(value)]));
  portable.operationReceipts=Object.fromEntries(Object.entries(portable.operationReceipts).map(([key,value])=>[key,portableReceipt(value)]));
  for(const turn of portable.turns??[]){
    // The native store retains this receipt; the sidecar batch ledger is not portable.
    delete turn.inspirationBatchId;
    if(turn.dialoguePresentation){try{const display=publicTurnDialogue(portable,turn);if(display.dialoguePresentation){bounded(display.dialoguePresentation);turn.dialoguePresentation=display.dialoguePresentation;}else delete turn.dialoguePresentation;}catch{delete turn.dialoguePresentation;}}}
  if(Buffer.byteLength(JSON.stringify(portable),'utf8')>SAVE_LIMITS.bytes)for(const turn of portable.turns??[])delete turn.dialoguePresentation;
  bounded(portable);validateRun(portable,{narrative:hasNarrative,player:hasPlayer});
  const bundle={format:SAVE_FORMAT,schemaVersion:methodDomain(portable)?16:legacySaveVersion(portable),manifest:{runId:portable.runId,version:portable.version,head:portable.head,snapshotHash:portable.snapshot.hash,sha256:hash(portable),...(portable.storyClock?{domains:portableDomains(portable)}:{}),...(capabilities(portable).length?{requiredCapabilities:capabilities(portable)}:{})},run:portable};
  const stats=bounded(bundle);onCapacity?.(stats);return bundle;
}
export function validateRunBundle(value) {
  const bundle=typeof value==='string'?parseRunBundle(value):value;bounded(bundle);
  fields(bundle,['format','schemaVersion','manifest','run'],['format','schemaVersion','manifest','run']);if(bundle.format!==SAVE_FORMAT||![1,2,3,4,5,6,7,9,10,11,12,13,14,15,16].includes(bundle.schemaVersion)||(bundle.schemaVersion===2&&bundle.run?.narrative?.schemaVersion!==1)||(bundle.schemaVersion===3&&bundle.run?.narrative?.schemaVersion!==2))fail('SAVE_FORMAT_VERSION');
  if((bundle.schemaVersion===16)!==methodDomain(bundle.run))fail('SAVE_CAPABILITY_VERSION');
  const version=bundle.schemaVersion===16?legacySaveVersion(bundle.run):bundle.schemaVersion;
  if(version===10&&bundle.run?.worldRoutine?.schemaVersion!==2||bundle.run?.worldRoutine?.schemaVersion===2&&version<10)fail('SAVE_CAPABILITY_VERSION');
  const styleDomain=Object.hasOwn(bundle.run??{},'proseStyle')||Object.values(bundle.run?.receipts??{}).some(r=>r?.result?.trace?.proseStyle!==undefined);
  const modeDomain=Object.hasOwn(bundle.run??{},'writingMode')||Object.values(bundle.run?.receipts??{}).some(r=>r?.result?.trace?.writingMode!==undefined);
  const dialogueDomain=bundle.run?.turns?.some(t=>Object.hasOwn(t,'dialoguePresentation'))===true;
  if(version>=9?!bundle.run?.storyClock:bundle.run?.storyClock|| (version===7?!dialogueDomain:dialogueDomain||(version===6?!modeDomain:modeDomain||(version===5)!==styleDomain)))fail('SAVE_FORMAT_VERSION');
  if((version===15)!==cognition(bundle.run))fail('SAVE_CAPABILITY_VERSION');
  if (version<15 && (version===14)!==Object.hasOwn(bundle.run??{},'author')) fail('SAVE_CAPABILITY_VERSION');
  if(version<14 && (version===13?!postBody(bundle.run):postBody(bundle.run)||originTime(bundle.run)!==(version===12)||!originTime(bundle.run)&&confirmedTime(bundle.run)!==(version===11)))fail('SAVE_CAPABILITY_VERSION');
  const m=bundle.manifest,manifestFields=['runId','version','head','snapshotHash','sha256',...(version>=9?['domains']:[]),...((version>=10||bundle.schemaVersion===16)?['requiredCapabilities']:[])];fields(m,manifestFields,manifestFields);
  if(version>=9&&!same(m.domains,portableDomains(bundle.run)))fail('SAVE_DOMAINS');
  if((version>=10||bundle.schemaVersion===16)&&!same(m.requiredCapabilities,capabilities(bundle.run)))fail('SAVE_CAPABILITY_VERSION');
  if(!digest(m.sha256)||m.sha256!==hash(bundle.run))fail('SAVE_DIGEST');
  if(m.runId!==bundle.run.runId||m.version!==bundle.run.version||m.head!==bundle.run.head||m.snapshotHash!==bundle.run.snapshot.hash)fail('SAVE_MANIFEST');
  return validateRun(bundle.run,{narrative:version>=4?Object.hasOwn(bundle.run,'narrative'):version>=2,player:version===4||version>=5&&Object.hasOwn(bundle.run,'playerIdentity')});
}

/** Owner-requested capacity reading of the same portable representation admitted at commit time. */
export function runSaveCapacity(run) {
  const limits=Object.fromEntries(['bytes','nodes','turns','retired','receipts'].map(key=>[key,SAVE_LIMITS[key]]));
  const result={bytes:null,nodes:null,turns:run.turns.length,retired:run.retired?.length??0,
    receipts:Object.keys(run.receipts??{}).length+Object.keys(run.operationReceipts??{}).length+Object.keys(run.narrative?.operations??{}).length};
  try { encodeRunBundle(run,{onCapacity:stats=>Object.assign(result,stats)}); }
  catch(error) {
    if(error.code!=='SAVE_LIMIT') throw error;
    if(error.capacity) result[error.capacity.metric]=error.capacity.value;
    return {...result,limits,level:'limit',near:[error.capacity?.metric??'capacity']};
  }
  const near=Object.keys(limits).filter(key=>result[key]>=limits[key]*0.8);
  return {...result,limits,near,level:near.length?'warning':'ok'};
}
