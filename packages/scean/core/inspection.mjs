import { publicStageCapacity } from './context-capacity-diagnostics.mjs';
import {currentScene} from './scene-snapshot.mjs';
import {resolveActivityCheckpoint,projectStoryState,timeControlView} from './state-operations.mjs';
import {readStoryClock,storyClockLabel} from './story-clock.mjs';
import {publicTurnDialogue} from './dialogue-projection.mjs';
import {openingDisplay} from './player-identity.mjs';
import {projectDerivedFacts} from './derived-facts.mjs';
import {frontendProjection,validateFrontend} from './frontend.mjs';
import {publicBlueprintState} from './state-blueprint.mjs';
import {clone} from './contracts.mjs';
import {playerNow} from './player-view.mjs';
const safePlayerNow=run=>{try{return playerNow(run);}catch{return {schemaVersion:1,groups:[],backstageCount:0,status:'unavailable'};}};
import {publicCharacter,publicData,publicStateForModel,eligibleMemory} from './memory-policy.mjs';

const pick=(value,keys)=>Object.fromEntries(keys.filter(key=>value?.[key]!==undefined).map(key=>[key,clone(value[key])]));
// A content hash is an identifying fingerprint, not a redaction. Canonical hashes
// and provenance remain available only through the existing private grant.
const restricted=()=>({status:'restricted'});
const publicWritingMode=value=>({...pick(value,['schemaVersion','mode','revision','version','loading','hash']),skills:(value.skills??[]).map(row=>pick(row,['id','stage','version','sha256','bytes','estimatedTokens']))});
const stateView=value=>value?publicStateForModel(value):{world:{},characters:{}};
const publicMemory=(memory,runId)=>eligibleMemory(memory,{runId,audience:'public'})?publicData(memory):{
  content:restricted(),
};
const sourceReasons=new Set(['required_core','within_capacity','stage_boundary','embedded_book_requires_selection','request_rejected_core_overflow','capacity_low_priority']);
const safeReason=value=>sourceReasons.has(value)?value:'restricted';
/** Only explicitly public/system source identities cross this boundary. Unknown
 * visibility is restricted; restricted counts never carry per-source identity. */
export function publicContextBudget(value){
  if(!value||typeof value!=='object')return {status:'not_recorded'};
  const result=pick(value,['schemaVersion','stage','status','estimateMethod','estimateOnly','contextWindow','capacitySource','outputReserve','outputReserveSource','outputReservePhase','outputSnapshotBound','preparedContextWindow','providerFinalOutputReserve','providerFinalOutputSource','sdkFinishKind','toolReserve','overheadReserve','inputCapacity','candidateEstimate','requiredEstimate','includedEstimate','actualUsage','reason','policy','estimatedOverflow','softTarget']);
  result.sources=[];
  const summary={status:'restricted',count:0,includedCount:0,excludedCount:0,estimatedTokens:0,reasons:{}};
  for(const source of value.sources??[]){
    if(['public','system'].includes(source.visibility))result.sources.push(pick(source,['sourceID','path','priority','visibility','estimate','mandatory','included','reason']));
    else{summary.count++;summary[source.included?'includedCount':'excludedCount']++;if(Number.isFinite(source.estimate)&&source.estimate>=0)summary.estimatedTokens+=source.estimate;const reason=safeReason(source.reason);summary.reasons[reason]=(summary.reasons[reason]??0)+1;}
  }
  result.restrictedSources=summary;return result;
}
function publicAssemblyDiagnostics(value){
  const result=pick(value,['status','beforeBytes','afterBytes','savedBytes','tokenEstimate','narrative','derivedFacts','chapterRecall']);
  const lookup=value?.worldbookLookup;
  if(lookup?.schemaVersion===1)result.worldbookLookup={schemaVersion:1,enabled:lookup.enabled===true,indexPartial:lookup.indexPartial===true,
    ...Object.fromEntries(['eligibleIndexEntries','calls','searches','reads','references','matches','notFound','invalid','limited','truncatedPages']
      .filter(key=>Number.isSafeInteger(lookup[key])&&lookup[key]>=0).map(key=>[key,lookup[key]]))};
  if(!value?.worldbook)return result;
  const book=value.worldbook,privateBooks=new Set((book.books??[]).filter(row=>row.reason==='private_scope').map(row=>row.sourceId));
  const privateEntries=new Set((book.entries??[]).filter(row=>row.reason==='private_scope'||privateBooks.has(row.sourceId)).map(row=>row.ref));
  const allowed=row=>row.reason!=='private_scope'&&!privateBooks.has(row.sourceId)&&!privateEntries.has(row.ref);
  // Even an otherwise public book can contain a private entry. Its whole-book
  // hash and arbitrary unsupported extension names are not public diagnostics.
  const provenance=['sourceId','path','bookId','bookVersion','status','reason','identicalTo'];
  result.worldbook={...pick(book,['schemaVersion','status']),
    books:(book.books??[]).filter(allowed).map(row=>pick(row,provenance)),
    entries:(book.entries??[]).filter(allowed).map(row=>pick(row,[...provenance,'ref','entryId','primaryHits','secondaryHits','placement','priority','order','mode'])),
    warnings:(book.warnings??[]).filter(allowed).map(row=>pick(row,['code','sourceId','ref','fallback'])),
    scan:(book.scan??[]).filter(allowed).map(row=>pick(row,['sourceId','window','currentInputAlwaysIncluded','material'])),
    selectionOrder:(book.selectionOrder??[]).filter(ref=>!privateEntries.has(ref)),presentationOrder:(book.presentationOrder??[]).filter(ref=>!privateEntries.has(ref)),
    stageUse:Array.isArray(book.stageUse)?book.stageUse.map(row=>({...pick(row,['stage','status','providerDispatch']),refs:(row.refs??[]).filter(ref=>!privateEntries.has(ref))})):book.stageUse??'not_recorded',
    counts:{visibleCandidates:(book.entries??[]).filter(allowed).length,visibleSelected:(book.entries??[]).filter(row=>allowed(row)&&row.status==='selected').length},
    restrictedSources:{status:'restricted',books:privateBooks.size,entries:privateEntries.size}};
  return result;
}
function publicStage(stage){
  const result=pick(stage,['stage','status','startedAt','finishedAt','error']);
  if(['empty_private_disclosure_placeholder','redundant_post_body_schema_version_1'].includes(stage.outputNormalization))result.outputNormalization=stage.outputNormalization;
  if(stage.performance)result.performance=pick(stage.performance,['route','source','timing','usage']);
  if(stage.modelCall===false){result.modelCall=false;result.checks=(stage.checks??[]).filter(c=>['nonempty_text','well_formed_unicode','literal_banlist'].includes(c));}
  if(stage.access)result.access=stage.access.kind==='author_private'?{kind:'author_private',status:'restricted'}:stage.access.kind==='character_private'?{kind:'character_private',status:'restricted'}:pick(stage.access,['kind']);
  if(stage.derivedFactsUse)result.derivedFactsUse=pick(stage.derivedFactsUse,['stage','status','providerDispatch','providedFactIds','config','canonical','snapshotHash']);
  if(stage.contextBudget)result.contextBudget=publicContextBudget(stage.contextBudget);
  const capacity=publicStageCapacity(stage.capacity,stage.stage);if(capacity)result.capacity=capacity;
  if(stage.prompt!==undefined)result.prompt=stage.prompt?restricted():{status:'not_recorded'};
  if(stage.result!==undefined)result.result=stage.result?{...pick(stage.result,['model','route','usage','attempts']),content:restricted()}:{status:'not_recorded'};
  return result;
}
export const PRESENTATION_THEMES=Object.freeze(['neutral','campus','road','fantasy']);
export function publicSnapshot(snapshot){
  if(!snapshot)return snapshot;
  const title=snapshot.card?.data?.name??snapshot.card?.name??snapshot.cardId;
  const opening=snapshot.opening?Object.fromEntries(['id','title','text'].filter(key=>typeof snapshot.opening[key]==='string').map(key=>[key,snapshot.opening[key]])):undefined;
  // Author-chosen presentation theme: a closed enum, never free text or CSS.
  const theme=snapshot.card?.data?.extensions?.scean?.presentationTheme;
  return {...publicData(pick(snapshot,['schemaVersion','cardId','revision','hash'])),...(opening?{opening}:{}),...(PRESENTATION_THEMES.includes(theme)?{presentationTheme:theme}:{}),
    card:{name:typeof title==='string'?title:'SCEAN',content:restricted(snapshot.card)},
    worldbook:restricted(snapshot.worldbook),preset:restricted(snapshot.preset),
    characters:(snapshot.characters??[]).map(publicCharacter),source:restricted(snapshot.source)};
}
const hasPrivateEditorialContext=run=>!!run?.snapshot?.authorBaseline||run?.snapshot?.characterCognitionSeeds?.performanceVersion===1;
function publicTool(tool,hasAuthor=false){
  const base=pick(tool,['id','name','kind','status','startedAt','finishedAt']);
  // Even an ordinary lookup question can quote the private author workspace.
  if(hasAuthor||!['consult_character','adjudicate_action','search_history','read_history','lookup_lore'].includes(tool.name))return base;
  Object.assign(base,pick(tool,['arguments','error']));
  if(tool.consultation)base.consultation=pick(tool.consultation,['dispatchLimit','dispatches','formatCorrections','validation']);
  if(['format_limit','dispatch_limit','output_too_large','not_applicable','timeout','cancelled','generation_failed'].includes(tool.consultation?.stopReason))base.consultation.stopReason=tool.consultation.stopReason;
  if(tool.name==='consult_character'){
    // A.1 only forwards the explicit public advice envelope. Legacy untyped text
    // remains in authorized detailed diagnostics, never treated as a new grant.
    const advice=tool.result?.advice;
    if(advice?.adviceVersion===1)base.result={advice:pick(advice,['adviceVersion','characterId','observable','publicUtterances','intendedDisclosures']),status:'public_advice_not_event'};
    else if(tool.result)base.result=restricted(tool.result);
  }else if(['adjudicate_action','search_history','read_history'].includes(tool.name))base.result=clone(tool.result??{status:'not_recorded'});
  return base;
}
export function publicTurnResult(result,run){
  if(!result)return {status:'not_recorded'};
  const projected=pick(result,['runId','requestId','version','turn','body','commitId','status','candidateRef','storyClock']);
  if(result.state){const turn=run?.turns?.find(t=>t.commitId===result.commitId);projected.state=stateView(run&&result.storyClock?projectStoryState(run,{state:result.state,clock:result.storyClock,activity:turn?resolveActivityCheckpoint(run,turn.worldActivityAfter):run.worldActivity}):result.state);}
  if(run&&result.storyClock){projected.storyClock=readStoryClock(run,result.storyClock);projected.storyClockLabel=storyClockLabel(run,result.storyClock);}
  if(result.memories)projected.memories=result.memories.map(m=>publicMemory(m,result.runId??m.source?.runId));
  if(result.playerHistory)projected.playerHistory={status:'restricted',count:result.playerHistory.length};
  if(result.trace)projected.trace={...(result.trace.writingMode?{writingMode:publicWritingMode(result.trace.writingMode)}:{}),...(result.trace.proseStyle?{proseStyle:pick(result.trace.proseStyle,['schemaVersion','revision','source'])}:{}),...pick(result.trace,['attemptId','operationId']),stages:(result.trace.stages??[]).map(publicStage),tools:(result.trace.tools??[]).map(t=>publicTool(t,hasPrivateEditorialContext(run)))};
  return projected;
}
function publicAttempt(attempt,runId,hasAuthor){
  const result=pick(attempt,['schemaVersion','attemptId','runId','requestId','operationId','baseVersion','status','startedAt','finishedAt','input','inputSnapshot','directorComplete','requestOutcome','commitId','error','recovery']);
  if(attempt.independentStatRequest)result.independentStatRequest=pick(attempt.independentStatRequest,['policy','selectionSource','bodyHash']);
  if(attempt.performance)result.performance=pick(attempt.performance,['lockAcquiredAt','contextStartAt','contextEndAt','recallStartAt','recallEndAt','bodyValidatedAt','bodyPersistedAt','settlementEndAt','committedAt']);
  if(attempt.writingMode)result.writingMode=publicWritingMode(attempt.writingMode);
  if(attempt.proseStyle)result.proseStyle={...pick(attempt.proseStyle,['schemaVersion','revision','source']),text:restricted()};
  if(['accepted','unattributed','not_provided','invalid_annotations','body_changed'].includes(attempt.dialoguePresentation?.status))result.dialoguePresentation={status:attempt.dialoguePresentation.status,spans:Number.isSafeInteger(attempt.dialoguePresentation.spans)&&attempt.dialoguePresentation.spans>=0&&attempt.dialoguePresentation.spans<=256?attempt.dialoguePresentation.spans:0};
  if(attempt.assemblyDiagnostics)result.assemblyDiagnostics=publicAssemblyDiagnostics(attempt.assemblyDiagnostics);
  if(attempt.contextPreflights)result.contextPreflights=attempt.contextPreflights.map(publicContextBudget);
  if(attempt.assembly)result.assembly=restricted(attempt.assembly);
  result.stages=(attempt.stages??[]).map(stage=>({prompt:{status:'not_recorded'},result:{status:'not_recorded'},...publicStage(stage)}));
  result.tools=(attempt.tools??[]).map(t=>publicTool(t,hasAuthor));
  if(attempt.commit){const c=attempt.commit;result.commit={...pick(c,['status','contractVersion','commitId','expectedVersion','nextVersion','bodyHash']),
    stateBefore:stateView(c.stateBefore),stateAfter:stateView(c.stateAfter),
    memories:(c.memories??[]).map(m=>publicMemory(m,runId)),playerHistory:{status:'restricted',count:c.playerHistory?.length??0}};}
  return result;
}
/** Public/shared inspection is a projection, never a serialization of canonical storage. */
export function publicInspection(run){
  const publicIds=new Set((run.memories??[]).filter(memory=>eligibleMemory(memory,{runId:run.runId,audience:'public'})).map(memory=>memory.id));
  return {...pick(run,['schemaVersion','runId','version','head','openingId','createdAt','updatedAt','banList','availability','lastFailure']),
    history:{retiredCount:run.retired?.length??0,operationCount:Object.keys(run.operationReceipts??{}).length},
    ...(run.playerIdentity?{playerIdentity:pick(run.playerIdentity,['schemaVersion','name','boundVersion','afterTurn']),openingDisplay:openingDisplay(run)}:{}),snapshot:publicSnapshot(run.snapshot),...(run.storyClock?{storyClock:readStoryClock(run),storyClockLabel:storyClockLabel(run)}:{}),state:stateView(projectStoryState(run)),
    ...(run.snapshot?.derivedFacts?{derivedFacts:projectDerivedFacts(run)}:{}),
    ...(run.snapshot?.frontend?{frontendDiagnostics:publicFrontendDiagnostics(run)}:{}),
    ...(run.snapshot?.stateBlueprint ? {worldView:publicBlueprintState(run.snapshot.stateBlueprint,projectStoryState(run))} : {}),
    memories:(run.memories??[]).map(m=>publicMemory(m,run.runId)),
    playerHistory:{status:'restricted',count:run.playerHistory?.length??0},
    turns:(run.turns??[]).map(turn=>({...publicTurnDialogue(run,turn),...pick(turn,['turn','requestId','commitId','input','body','bodyHash','attemptId','committedAt']),
      memoryIds:(turn.memoryIds??[]).filter(id=>publicIds.has(id)),restrictedMemoryCount:(turn.memoryIds??[]).filter(id=>!publicIds.has(id)).length,
      playerHistory:{status:'restricted',count:turn.playerHistoryIds?.length??0},
      stateBefore:stateView(projectStoryState(run,{state:turn.stateBefore,clock:turn.clockBefore,activity:run.storyClock?resolveActivityCheckpoint(run,turn.worldActivityBefore):turn.worldActivityBefore})),stateAfter:stateView(projectStoryState(run,{state:turn.stateAfter,clock:turn.clockAfter,activity:run.storyClock?resolveActivityCheckpoint(run,turn.worldActivityAfter):turn.worldActivityAfter}))})),
    receipts:Object.fromEntries(Object.entries(run.receipts??{}).map(([key,r])=>[key,r.status==='retired'?pick(r,['status','commitId','attemptId','retiredBy','retiredAtVersion']):{...pick(r,['inputHash','commitId','attemptId']),result:publicTurnResult(r.result,run)}])),
    attempts:(run.attempts??[]).map(a=>a.status==='retired'?pick(a,['attemptId','requestId','commitId','status','requestOutcome']):publicAttempt(a,run.runId,hasPrivateEditorialContext(run))),
    diagnostics:{scope:'public',privateContext:'restricted',authorizationRequired:true}};
}

/** Bounded ordinary view: never walks attempts or transmits the story aggregate. */
export function publicRunView(run,{requestId}={}){
  const last=run.turns?.at(-1),receipt=requestId?run.receipts?.[requestId]:null;
  const sceneSnapshot=currentScene(run);
  return {settlementPolicy:'post-body-v1',...(run.snapshot?.authorBaseline?{architect:{enabled:true}}:{}),...(sceneSnapshot?{sceneSnapshot}:{}),...pick(run,['schemaVersion','runId','version','head','createdAt','updatedAt','banList']),lifecycleRevision:run.recycle?.revision??0,
    turnCount:run.turns?.length??0,...(run.storyClock?{timeControls:timeControlView(run)}:{}),...(run.snapshot?.derivedFacts?{derivedFacts:projectDerivedFacts(run)}:{}),cardFrontend:publicFrontend(run),...(run.playerIdentity?{playerIdentity:pick(run.playerIdentity,['schemaVersion','name','boundVersion','afterTurn']),openingDisplay:openingDisplay(run)}:{}),snapshot:publicSnapshot(run.snapshot),...(run.storyClock?{storyClock:readStoryClock(run),storyClockLabel:storyClockLabel(run)}:{}),state:stateView(projectStoryState(run)),
    ...(run.snapshot?.stateBlueprint?{worldView:publicBlueprintState(run.snapshot.stateBlueprint,projectStoryState(run))}:{}),
    playerNow:safePlayerNow(run),
    lastTurn:last?{...publicTurnDialogue(run,last),...pick(last,['turn','requestId','attemptId','bodyHash','commitId','input','body']),stateBefore:stateView(projectStoryState(run,{state:last.stateBefore,clock:last.clockBefore,activity:run.storyClock?resolveActivityCheckpoint(run,last.worldActivityBefore):last.worldActivityBefore})),stateAfter:stateView(projectStoryState(run,{state:last.stateAfter,clock:last.clockAfter,activity:run.storyClock?resolveActivityCheckpoint(run,last.worldActivityAfter):last.worldActivityAfter}))}:null,
    ...(receipt?{requestReceipt:{requestId,commitId:receipt.commitId,status:receipt.status==='retired'?'retired':run.turns.some(t=>t.commitId===receipt.commitId&&t.requestId===requestId)?'committed':'unknown'}}:{}),
    history:{retiredCount:run.retired?.length??0},diagnostics:{scope:'public',privateContext:'restricted'}};
}

// Trusted player receives an exact, minimal, commit-only projection. Card iframe
// receives rendered values only and has neither this packet nor an RPC endpoint.
export function publicFrontend(run,{frontend=run.snapshot?.frontend,presentationRevision=0}={}){
  if(!frontend)return null;
  try{const f=validateFrontend(frontend,run.snapshot.stateBlueprint,run.snapshot.characters,run.snapshot.derivedFacts);
    return {status:'ready',presentationRevision,frontend:{id:f.id,hash:f.hash,tree:f.tree,safeCss:f.safeCss,conditions:f.conditions},projection:frontendProjection(run,{frontend,presentationRevision})};
  }catch(e){return {status:'unavailable',code:/^FRONTEND_[A-Z_]+$/.test(e.code??'')?e.code:'FRONTEND_UNAVAILABLE'};}
}

export function publicFrontendDiagnostics(run){
  const p=publicFrontend(run);if(!p||p.status!=='ready')return p;
  return {status:p.status,profile:'scean-html-bindings-v1',hash:p.frontend.hash,canonical:p.projection.canonical,values:Object.fromEntries(Object.entries(p.projection.values).map(([alias,v])=>[alias,{status:v.status,type:v.type}]))};
}
