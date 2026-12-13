import {clone, hash, SceanError} from './contracts.mjs';

const stale = () => { throw new SceanError('STAGE_SOURCE_STALE'); };
export const resumeFormat = 'single-writer-tools-v1';

export function stageBasis(run, request) {
  return hash({format:resumeFormat, runId:run.runId, request, snapshot:run.snapshot.hash,
    head:run.head??null, version:run.version, epoch:run.storyEpoch, lifecycle:run.recycle?.revision??0,
    ...(run.author?{authorHead:run.author.head}:{}),clock:run.storyClock, state:run.state, activity:run.worldActivity,
    calendarCut:run.worldRoutine?.currentCalendarCut??null, banList:run.banList});
}

export function newStageRecord(basis) {
  return {format:resumeFormat,basis,calls:{},tools:{},batches:{},dispatches:{},routes:{},next:'director'};
}

export function recoverStageRecord(source, basis) {
  const record=source?.stageCheckpoint;
  if(source?.provisional || !record || record.format!==resumeFormat || record.basis!==basis ||
     hash(record)!==source.stageChecksum || !source.assembly || hash(source.assembly)!==record.assemblyHash) stale();
  return clone(record);
}

export const retryableStageTransport=code=>/^(?:CHARACTER_SLOT_RETRY_REQUIRED|INTERRUPTED_BEFORE_COMMIT|MODEL_TRANSPORT_ERROR|MODEL_TIMEOUT|API_TIMEOUT|ETIMEDOUT|TIMEOUT|CANCELLED|TRANSPORT|SERVER|RATE_LIMIT|EMPTY_RESPONSE|MALFORMED_RESPONSE|STREAM_CLOSED|MODEL_OUTPUT_TRUNCATED|INCOMPLETE_MODEL_RESPONSE|INVALID_MODEL_RESPONSE|(?:MODEL_)?HTTP_(?:408|429|5[0-9]{2}))$/.test(code??'');
export const uncertainStageCharge=code=>/^(?:CHARACTER_SLOT_RETRY_REQUIRED|INTERRUPTED_BEFORE_COMMIT|MODEL_TRANSPORT_ERROR|MODEL_TIMEOUT|API_TIMEOUT|ETIMEDOUT|TIMEOUT|CANCELLED|TRANSPORT|SERVER|STREAM_CLOSED|(?:MODEL_)?HTTP_5[0-9]{2})$/.test(code??'');
export function stageFailure(attempt) {
  const cp=attempt?.stageCheckpoint;
  if(!cp?.assemblyHash || attempt.bodyCheckpoint || attempt.provisional) return {};
  const code=attempt.error?.code;
  if(/(?:^|_)(?:AUTH|AUTHENTICATION|UNAUTHORIZED|FORBIDDEN|PERMISSION|QUOTA|CREDENTIAL|ISOLATION|SOURCE_INVALID|HTTP_40[123])(?:_|$)/.test(code??'')||attempt.error?.category==='persistence')return {stageAvailable:true,resumeAttemptId:attempt.attemptId,resumeStage:cp.next,canStageResume:false};
  const blocked=['INVALID_CONSULT_ARGUMENTS','UNKNOWN_CHARACTER','ARCHITECT_CONTEXT_REQUIRED','RUNTIME_ATTEMPT_CONTRACT_CHANGED','STAGE_SOURCE_STALE','STAGE_LEDGER_INVALID','STAGE_CHECKPOINT_TOO_LARGE','STAGE_DISPATCH_LIMIT','WRITER_BODY_FORMAT','WRITER_BODY_HASH_CHANGED','CHARACTER_ADVICE_TOO_LARGE','INVALID_TOOL_ID','INVALID_TOOL_ARGUMENTS','TOOL_NOT_ALLOWED','TOOL_RECOVERY_INCOMPLETE','MODEL_SELECTION_REQUIRED','MODEL_ROUTE_REQUEST_CHANGED','MODEL_ROUTE_PIN_CORRUPT','CONTEXT_PACKET_TOO_LARGE','MODEL_CATALOG_CHANGED',
    'WRITER_HANDOFF_INVALID','WRITER_HANDOFF_SOURCE_INVALID','WRITER_ADVICE_NOT_COMMITMENT','BANLIST_REPAIR_EXHAUSTED',
    'DIRECTOR_TOOL_LIMIT','HISTORY_TOOL_LIMIT','CHARACTER_ADVICE_IDENTITY','COMMIT_OUTCOME_UNKNOWN','PERSISTENCE_READ_FAILED'];
  if((cp.waiting?.group==='writer'||cp.rejectedProducer?.key==='writer') && (cp.dispatches.writer??0)>=2)return {stageAvailable:true,resumeAttemptId:attempt.attemptId,resumeStage:'writer',canStageResume:false};
  if(cp.rejectedProducer&&attempt.error?.code===cp.rejectedProducer.code)return {stageAvailable:true,resumeAttemptId:attempt.attemptId,resumeStage:cp.next,canStageResume:true,approvalRequired:true,failedStepId:cp.rejectedProducer.key,autoRetriesUsed:cp.rejectedProducer.autoRetriesUsed,possibleDuplicateCharge:false,canSkip:cp.pendingArchitect?.key===cp.rejectedProducer.key};
  const pending=cp.actorRepair;
  const repairable=['CHARACTER_ADVICE_JSON','CHARACTER_ADVICE_FIELDS','CHARACTER_ADVICE_SHAPE','CHARACTER_ADVICE_VERSION','MODEL_TIMEOUT','API_TIMEOUT','ETIMEDOUT','TIMEOUT','MODEL_FAILED','CANCELLED','INCOMPLETE_MODEL_RESPONSE'];
  if(pending && (repairable.includes(code)||retryableStageTransport(code)))return {stageAvailable:true,resumeAttemptId:attempt.attemptId,resumeStage:'character',canStageResume:true,approvalRequired:true,failedStepId:'character:'+pending.toolKey,autoRetriesUsed:pending.autoRetriesUsed,possibleDuplicateCharge:uncertainStageCharge(code),canSkip:pending.optional===true};
  const transport=retryableStageTransport(code);
  if(cp.waiting && (transport || attempt.status==='pending')&&!cp.calls[cp.waiting.key]?.output){
    const {key,group}=cp.waiting;
    return {stageAvailable:true,resumeAttemptId:attempt.attemptId,resumeStage:cp.next,canStageResume:true,approvalRequired:true,failedStepId:key,autoRetriesUsed:Math.max(0,Math.min(2,(cp.dispatches[key]??0)-1-(cp.manualGrants?.[group]??0))),possibleDuplicateCharge:(cp.dispatches[key]??0)>0&&(uncertainStageCharge(code)||attempt.status==='pending'),canSkip:cp.pendingArchitect?.key===key||cp.optionalActor?.key===key};
  }
  const room=!cp.waiting || ((cp.dispatches[cp.waiting.group]??0)<cp.waiting.limit && (cp.dispatches[cp.waiting.key]??0)<2);
  return {stageAvailable:true,resumeAttemptId:attempt.attemptId,resumeStage:cp.next,
    canStageResume:!blocked.includes(attempt.error?.code) && !(/^(CHARACTER_ADVICE_|BANLIST_REPAIR_|WRITER_HANDOFF_)/.test(attempt.error?.code??'')) && (room || !!cp.calls[cp.waiting?.key]?.output)};
}

// Only the original stage event contains the possibly private packet and output.
// References survive later attempts; use run-local checked reads, never client data.
export async function stageEvent(store, attempt, ref) {
  const source=ref.attempt===attempt.attemptId?attempt:await store.readAttempt(attempt.runId,ref.attempt);
  if(source.requestId!==attempt.requestId || source.runId!==attempt.runId) stale();
  const event=source.stages[ref.index];
  if(!event || event.stage!==ref.stage || hash(event.prompt)!==ref.promptHash) stale();
  if(ref.output && (!event.result || hash(event.result)!==ref.output)) stale();
  return event;
}

export function stageAllowance(budget, cp, {key,group,limit,keyLimit=2}, reserve, checkpoint) {
  return {...budget, get remaining(){return Math.min(budget.remaining,limit-(cp.dispatches[group]??0),keyLimit-(cp.dispatches[key]??0));},
    get effectiveSelection(){return cp.routes[group]??budget.effectiveSelection;},
    pinEffective(route){
      if(cp.routes[group] && hash(cp.routes[group])!==hash(route)) stale();
      cp.routes[group]??=clone(route); return budget.pinEffective(route);
    },
    async take(){
      if((cp.dispatches[group]??0)>=limit || (cp.dispatches[key]??0)>=keyLimit) throw new SceanError('STAGE_DISPATCH_LIMIT');
      await budget.take();
      cp.dispatches=await reserve({key,group,limit,keyLimit},cp.dispatches);
      cp.waiting={key,group,limit};
      await checkpoint();
      return cp.dispatches[group];
    }};
}
