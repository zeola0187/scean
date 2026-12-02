import {SceanError} from '../core/contracts.mjs';
import {runSaveCapacity} from '../core/save-bundle.mjs';
import {authorView} from '../core/author-workspace.mjs';

const fail = code => { throw new SceanError(code); };
const pick = (value, keys) => Object.fromEntries(keys.filter(key => value?.[key] !== undefined).map(key => [key, value[key]]));
const metadata = value => Object.fromEntries(Object.entries(value ?? {}).filter(([,v]) => typeof v === 'number' && Number.isFinite(v)));
const sensitive = /\b(?:sk-proj-|sk-|gh[pousr]_|github_pat_|AIza)[A-Za-z0-9_-]{20,}\b|\bBearer\s+[A-Za-z0-9._~+\/-]{12,}={0,2}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/gi;
function scrub(page) {
  return JSON.parse(JSON.stringify(page,(_key,value)=>typeof value==='string'?value.replace(sensitive,'[敏感片段已省略]'):value));
}
function page(rows, offset, size=10) {
  if(!Number.isSafeInteger(offset)||offset<0||offset>rows.length)fail('ARCHITECT_PAGE_INVALID');
  return {items:rows.slice(offset,offset+size),offset,total:rows.length,nextOffset:offset+size<rows.length?offset+size:null};
}
async function attemptChoices(run,host) {
  const choices=new Map();
  const add=(row,status)=>{
    if(!row?.attemptId)return;
    choices.delete(row.attemptId);
    choices.set(row.attemptId,{...pick(row,['attemptId','requestId','turn','commitId','startedAt']),status});
  };
  for(const attemptId of await host.engine.store.readAttemptIds?.(run.runId)??[])add({attemptId},'archived_attempt');
  for(const row of host.jobs?.ledger?.records??[])if(row.runId===run.runId)add(row,row.status);
  for(const row of Object.values(run.receipts??{}))if(row.status==='retired')add(row,'retired');
  for(const row of run.turns??[])add(row,'committed');
  const progress=host.progressByRun?.get(run.runId);
  if(progress?.attemptId&&(!choices.has(progress.attemptId)||choices.get(progress.attemptId).status==='archived_attempt'))add(progress,progress.status);
  return [...choices.values()].reverse();
}
function consultation(tool) {
  let reply;
  try{reply=JSON.parse(tool.result?.text);}catch{}
  return {...pick(tool,['id','name','status','startedAt','finishedAt']),
    ...pick(tool.arguments,['question','proposalId']),...pick(tool.consultation,['dispatchLimit','dispatches','stopReason']),
    ...(reply?{reply:pick(reply,['status','proposalId','operationId','advice','refs','publicRefs','code'])}:{}),...(tool.error?.code?{error:tool.error.code}:{})};
}
function callInfo(stage){
  const result=stage.result??{},last=stage.attempts?.at(-1);
  return {...pick(stage,['status','startedAt','finishedAt']),model:result.model??null,
    selection:pick(result.route?.effective??last?.route?.effective,['provider','model','reasoningEffort','maxTokens']),
    usage:metadata(result.usage??last?.usage),timing:metadata(result.route?.timing??last?.route?.timing),
    ...(stage.error?.code?{error:stage.error.code}:{})};
}
/** Explicit, version-bound owner requests only. Never include SDK messages or provider reasoning. */
export async function readArchitectPage(run,request,host) {
  const {section,offset=0}=request,base={runId:run.runId,section,version:run.version,head:run.head??null};
  let data;
  if(section==='brief'||section==='records'){
    const view=authorView(run);
    if(section==='brief')data={brief:view.brief,briefRevision:view.briefRevision,commission:view.commission,locks:view.locks,generation:view.generation};
    else data=page(view.records,offset,5);
  }else if(section==='capacity')data=runSaveCapacity(run);
  else if(section==='revisions'){
    const active=new Set(run.turns.map(turn=>turn.commitId));
    data=page([...(run.author?.journal??[])].reverse().map(event=>({status:active.has(event.commitId)?'committed':'retired',...pick(event,['commitId','parent','baseHead','hash']),changes:event.changes.map(change=>pick(change,['action','id','kind','expectedRevision','reason','characterId','dependsOn']))})),offset,5);
  }else if(section==='attempts')data=page(await attemptChoices(run,host),offset,20);
  else if(['consultations','conditions'].includes(section)){
    const source=(await attemptChoices(run,host)).find(row=>row.attemptId===request.attemptId);
    if(!source)fail('ARCHITECT_ATTEMPT_UNKNOWN');
    const attempt=await host.engine.store.readAttempt(run.runId,request.attemptId);
    if(attempt.runId!==run.runId||attempt.attemptId!==request.attemptId)fail('READER_SOURCE_CHANGED');
    if(section==='conditions'){
      const rows=attempt.assemblyDiagnostics?.worldbook?.entries??[];
      data={source,...page(rows.filter(row=>row.condition||row.stableId).map(row=>pick(row,['ref','stableId','revision','status','reason','condition'])),offset,30)};
    }else data={source,
      independentStatRequest:pick(attempt.independentStatRequest,['policy','selectionSource','bodyHash']),
      ruleHandoff:(attempt.bodyCheckpoint?.applicableWorldRules??attempt.bodyCheckpoint?.adoptedWorldRules??[]).map(row=>pick(row,['id','ref','title','revision','contentHash'])),
      calls:(attempt.stages??[]).filter(row=>row.stage==='architect').map(callInfo),
      ...page((attempt.tools??[]).filter(row=>['consult_architect','adopt_architect'].includes(row.name)).map(consultation),offset),
      staged:(attempt.authorChanges??attempt.bodyCheckpoint?.authorChanges??[]).map(change=>pick(change,['id','kind','action','expectedRevision','characterId']))};
  }else fail('ARCHITECT_SECTION_INVALID');
  return scrub({...base,...data});
}
