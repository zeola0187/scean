// Reviewed exact DSH RC2/RC3 native port. Credentials and routing belong to existing DSH services.
import {createHash,randomUUID} from 'node:crypto';
import {ModelAdmission} from '../adapters/model-admission.mjs';
import {usageDetails} from '../adapters/usage-details.mjs';
import {outputLimits,safeError,safeUsage,safeContext} from '../adapters/model.mjs';
import {RP_MODEL_STAGES} from '../core/contracts.mjs';
import {inspectWorldbookSdk,assertWorldbookDelivery} from '../core/worldbook-delivery.mjs';
import {CHARACTER_RECALL_NAME} from '../core/character-recall.mjs';
import {resolveWorkOutputMode} from '../core/model-routing.mjs';
import {stageWorkOutputContract,checkStageWorkOutputStructure} from '../core/work-output-contract.mjs';
import {directorSessions,collectNativeBlock} from './director-session.mjs';
import {parsePromptCachePrefixRoute,serializeAuthorizedPrompt} from './prompt-cache-layout.mjs';
const codes=new Set(['CLIENT_UPGRADE_REQUIRED','MODEL_UNSUPPORTED','NO_ADAPTER','UNKNOWN_MODEL','INVALID_CONFIG','INVALID_CATALOG','MODEL_CATALOG_UNAVAILABLE','MODEL_CATALOG_CHANGED','UNKNOWN','AUTH','QUOTA','ACCOUNT_QUOTA','RATE_LIMIT','SERVER','CONTEXT_WINDOW_EXCEEDED','TIMEOUT','TRANSPORT','ABORTED','INVALID_REQUEST','REQUEST_EXTENSION','EMPTY_RESPONSE','MALFORMED_RESPONSE','STREAM_CLOSED','MISSING_CREDENTIAL','INVALID_CREDENTIAL','UNSUPPORTED_CONTENT','INVALID_REPLAY_STATE','UNSUPPORTED_REASONING_EFFORT','INVALID_MODEL_INFO','INVALID_MODEL_CONTEXT','INVALID_MODEL_MAX_TOKENS','INVALID_MODEL_REASONING','OUTPUT_CONTROL_UNSUPPORTED','INVALID_OUTPUT_CONTROL','OUTPUT_CONTROL_INVALID','OUTPUT_CONTROL_PROVIDER_REJECTED','SCHEMA_KEYWORD_UNSUPPORTED','STRICT_TOOL_UNSUPPORTED','OUTPUT_SCHEMA_UNSUPPORTED','MODEL_OUTPUT_REFUSAL']);
const retryable=code=>['MODEL_TIMEOUT','MODEL_TRANSPORT_ERROR','TIMEOUT','TRANSPORT','RATE_LIMIT','SERVER','HTTP_429'].includes(code)||/^HTTP_5\d\d$/.test(code);
const refusalMessages={CLIENT_UPGRADE_REQUIRED:'此模型要求更新 DSH 客戶端；本次已停止，未自動重試或改用其他模型。',MODEL_UNSUPPORTED:'目前的 DSH 不支援此模型；本次已停止，未自動重試或改用其他模型。'};
const error=(code,category='model')=>Object.assign(safeError(code,refusalMessages[code]??`Generation failed (${code}); incomplete output was not accepted.`),{category});
const rpStage=stage=>RP_MODEL_STAGES.includes(stage);
function outputWorkKind(stage,input,context){
  if(stage==='writer_repair')return 'prose_repair';
  if(stage==='character'&&context.characterWorkKind==='remember')return 'character_remember';
  if(stage==='character'&&context.characterWorkKind==='compaction')return 'character_compaction';
  if(stage==='ideas'&&context.outputWorkKind==='plot_compass')return 'plot_compass';
  if(stage==='inspiration'&&(context.outputWorkKind==='inspiration_plan'||input?.phase==='plan'||input?.schemaVersion==='scean-inspiration-topic-plan-v1'))return 'inspiration_plan';
  return stage.replaceAll('-','_');
}
function outputSettings(stage,input,context){
  const workKind=outputWorkKind(stage,input,context);
  if(stage==='writer'||stage==='writer_repair')return {workKind,contract:null,requestedMode:'prompt_only'};
  const requestedMode=resolveWorkOutputMode(context.routePin??{outputModes:context.outputModes},workKind);
  if(requestedMode==='prompt_only'){
    // Observe the same final Character contract across modes without asking the
    // provider for a grammar or changing the application's acceptance policy.
    const contract=workKind==='character'&&input?.outputContract?.schema?stageWorkOutputContract({stage,input,context}):null;
    return {workKind,contract,requestedMode};
  }
  const contract=stageWorkOutputContract({stage,input,context});
  if(!contract)throw error('OUTPUT_SCHEMA_UNSUPPORTED');
  if(requestedMode==='json_object')return {workKind,contract,requestedMode,outputControl:{mode:requestedMode,fallback:'reject'}};
  if(requestedMode!=='json_schema')throw error('INVALID_OUTPUT_CONTROL');
  const name=contract.id.replace(/[^a-zA-Z0-9_-]/g,'_');
  return {workKind,contract,requestedMode,outputControl:{mode:requestedMode,schema:{name,version:String(contract.version),schema:contract.schema},projections:contract.projections??[],fallback:'reject'}};
}
function safeOutputReceipt(x,effectiveMode,workKind,contract){
  if(!x||typeof x!=='object'||!['prompt_only','json_object','json_schema'].includes(x.effectiveMode))return null;
  const result={workKind,requestedMode:effectiveMode,effectiveMode:x.effectiveMode,contractId:contract?.id??null,contractVersion:contract?.version??null};
  for(const k of ['reason','schemaName','schemaVersion','schemaHash','protocol','endpoint'])if(typeof x[k]==='string'&&x[k].length<=250)result[k]=k==='endpoint'?x[k].replace(/[?#].*$/,'').replace(/\/\/[^/@]+@/,'//'):x[k];
  result.projections=Array.isArray(x.projections)?x.projections.slice(0,128).map(p=>({pointer:String(p.pointer??'').slice(0,200),keyword:String(p.keyword??'').slice(0,50)})):[];
  result.coverage=x.effectiveMode==='json_schema'?result.projections.length?'projection':'full':'none';
  return result;
}
// Resolve the map's exact output control on the same prepared handle used for
// dispatch. A route that cannot describe the requested control is ineligible
// for replaying persisted work.
function mapCheckpointRoute(prepared,routing,stage,context,input) {
  if(!prepared || !input || !(stage==='chapter_summary'||stage==='character'&&['remember','compaction'].includes(context.characterWorkKind)))return null;
  const output=outputSettings(stage,input,context);
  let plan={effectiveMode:'prompt_only'};
  if(output.outputControl){
    if(prepared.outputControlVersion!==1||typeof prepared.planOutputControl!=='function')return null;
    const planned=prepared.planOutputControl({outputControl:output.outputControl,tools:[]});
    if(planned?.effectiveMode!==output.requestedMode)return null;
    plan=safeOutputReceipt(planned,output.requestedMode,output.workKind,output.contract);
  }
  return {schemaVersion:1,effective:{provider:prepared.config.provider,model:prepared.config.model,
    reasoningEffort:prepared.config.reasoningEffort??null,maxTokens:prepared.config.maxTokens??null},
    routingEpoch:routing.epoch,outputControlVersion:prepared.outputControlVersion??null,plan};
}
function goWorkSession({stage,context,random}){
  const identity=context.requestId??context.operationId??random;
  return 'ses_scean_'+createHash('sha256').update(JSON.stringify([context.runId??null,identity,stage])).digest('hex').slice(0,40);
}
function describedLimit(value){if(value===undefined||value===null)return null;if(!Number.isSafeInteger(value)||value<1)throw error('INVALID_MODEL_MAX_TOKENS');return value;}
const finishKinds=new Set(['stop','tool-calls','max-tokens','aborted','error']);
function selection(value){
  if(!value||typeof value.provider!=='string'||!value.provider.trim()||typeof value.model!=='string'||!value.model.trim()||value.provider.length>160||value.model.length>160)throw error('MODEL_SELECTION_REQUIRED');
  if(value.reasoningEffort!==undefined&&(typeof value.reasoningEffort!=='string'||!value.reasoningEffort||value.reasoningEffort.length>80))throw error('INVALID_REASONING_EFFORT');
  return {provider:value.provider,model:value.model,...value.reasoningEffort===undefined?{}:{reasoningEffort:value.reasoningEffort}};
}
function normalizeFailure(e,signal){
  if(signal.aborted)return signal.reason?.code==='MODEL_TIMEOUT'?error('MODEL_TIMEOUT'):error('CANCELLED','cancelled');
  if(e?.safeMessage)return e;
  if(codes.has(e?.code)||/^HTTP_[1-5]\d\d$/.test(e?.code??''))return error(e.code);
  return error('MODEL_TRANSPORT_ERROR');
}
function deadline(parent,timeoutMs){
  const controller=new AbortController();
  const cancel=()=>controller.abort(parent?.reason?.code==='MODEL_TIMEOUT'?error('MODEL_TIMEOUT'):error('CANCELLED','cancelled'));
  parent?.addEventListener('abort',cancel,{once:true});if(parent?.aborted)cancel();
  const timer=setTimeout(()=>controller.abort(error('MODEL_TIMEOUT')),timeoutMs);
  let rejectAbort;const aborted=new Promise((_,reject)=>{rejectAbort=reject;});
  const notify=()=>rejectAbort(controller.signal.reason);
  controller.signal.addEventListener('abort',notify,{once:true});if(controller.signal.aborted)notify();
  return {signal:controller.signal,run:task=>Promise.race([Promise.resolve().then(()=>{controller.signal.throwIfAborted();return task();}),aborted]),close(){clearTimeout(timer);parent?.removeEventListener('abort',cancel);controller.signal.removeEventListener('abort',notify);}};
}
export function createNativeModelPort({llm,agentDefaultModel,routing,budget,usageLedger=budget,admission=new ModelAdmission(),generationGate,selection:configuredSelection,stageSelections={},maxTokens,stageMaxTokens,timeoutMs=180000,stageTimeoutMs={},technicalRetries=0,promptCachePrefixRoute,directorContinuation='json',onTrace=async()=>{}}){
  if(!llm?.stream||!llm?.resolveModelInfo||!usageLedger?.reserve||!usageLedger?.settle)throw new TypeError('DSH LLM capability service and durable usage journal are required.');
  if(generationGate&&(!generationGate.reserve||!generationGate.settle))throw new TypeError('Generation gate must support durable reserve/settle.');
  if(!Number.isInteger(technicalRetries)||technicalRetries<0||technicalRetries>1)throw new TypeError('At most one technical retry is allowed.');
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>600000)throw new TypeError('Invalid stage timeout.');
  if (!stageTimeoutMs || typeof stageTimeoutMs!=='object' || Array.isArray(stageTimeoutMs)) throw new TypeError('Invalid stage timeout overrides.');
  for(const [stage,limit] of Object.entries(stageTimeoutMs))if(!rpStage(stage)||!Number.isSafeInteger(limit)||limit<1||limit>600000)throw new TypeError('Invalid stage timeout override.');
  const replay=directorSessions(directorContinuation);
  const prefixRoute=parsePromptCachePrefixRoute(promptCachePrefixRoute);
  const perStage=Object.freeze({...stageTimeoutMs});
  const stageDeadline=(stage,context)=>stage==='architect'&&context.routePin?.architectPolicy?context.routePin.architectPolicy.timeoutMs:perStage[stage]??timeoutMs;
  const limit=outputLimits({maxTokens,stageMaxTokens});
  const budgetKind=(stage,context)=>stage==='ideas'&&context.outputWorkKind==='plot_compass'?'plot_compass':stage;
  const backgroundSource=stage=>stageMaxTokens?.[stage]!==undefined||stage==='plot_compass'&&stageMaxTokens?.ideas!==undefined?'plugin_stage_limit':maxTokens!==undefined?'plugin_limit':'scean_stage_default';
  const preparations=new WeakMap();
  async function resolveSelection(stage,context){
    if(context.routePin){const chosen=context.routePin.workRoutes?.[outputWorkKind(stage,null,context)]??context.routePin.routes?.[stage];if(!chosen)throw error('MODEL_SELECTION_REQUIRED');return {requested:selection(chosen.requested),selectionSource:chosen.selectionSource};}
    const candidates=[[context.stageModelSelections?.[stage]??(stage==='architect'?context.stageModelSelections?.director:undefined),'run_stage'],[context.modelSelection,'run'],[stageSelections?.[stage]??(stage==='architect'?stageSelections?.director:undefined),'plugin_stage'],[configuredSelection,'plugin']];
    const chosen=candidates.find(([value])=>value!=null);
    return {requested:selection(chosen?chosen[0]:await agentDefaultModel?.currentSelection()),selectionSource:chosen?chosen[1]:'dsh_current_selection'};
  }
  return {
    managesDispatchBudget:true,timeoutMs,endDirectorWork:key=>replay.end(key),
    ...(routing?{captureRoutes:args=>routing.captureRoutes(args)}:{}),
    async describe({stage='director',context={},signal,dispatchBudget,checkpointInput}={}){
      const scope=deadline(signal,stageDeadline(stage,context));
      try{return await scope.run(async()=>{const route=await (dispatchBudget?dispatchBudget.resolveSelection(()=>resolveSelection(stage,context)):resolveSelection(stage,context));const info=await llm.resolveModelInfo(route.requested.provider,route.requested.model,scope.signal);const prepared=routing&&llm.prepareCall?await llm.prepareCall({...dispatchBudget?.effectiveSelection??route.requested,...rpStage(stage)?{}:{maxTokens:limit(budgetKind(stage,context))}},scope.signal):null;if(prepared)preparations.set(context,{stage,workKind:outputWorkKind(stage,null,context),route,prepared,epoch:routing?.epoch});const outputLimit=rpStage(stage)?describedLimit(prepared?.config.maxTokens??info.defaultMaxTokens):limit(budgetKind(stage,context));return {...route,checkpointRoute:mapCheckpointRoute(prepared,routing,stage,context,checkpointInput),capabilities:{outputLimit,outputLimitSource:rpStage(stage)?outputLimit===null?'adapter_default_unknown':'dsh_model_default':backgroundSource(budgetKind(stage,context)),outputLimitPhase:'model_description',providerFinalOutputLimit:null,contextWindow:prepared?.context?.contextWindow??info.context?.contextWindow??null,defaultMaxTokens:info.defaultMaxTokens??null,reasoningEfforts:info.reasoning?.efforts?.map(x=>x.id)??[],defaultReasoningEffort:info.reasoning?.defaultEffort??null,toolUpdate:info.toolUpdate??null}};});}
      catch(e){throw normalizeFailure(e,scope.signal);}finally{scope.close();}
    },
    async generate({stage,system,input,tools,signal,context={},dispatchBudget,beforeDispatch,directorWork}){
      if(signal?.aborted)throw normalizeFailure(signal.reason,signal);
      // Player inspiration is one explicit optional call. A lost/failed result
      // never silently dispatches another paid generation.
      const retries=stage==='ideas'?0:technicalRetries;
      const normalText=typeof input==='string'?input:JSON.stringify(input);
      const toolDefinitions=(tools??[]).map(t=>t.function??t).map(t=>({name:t.name,description:t.description??'',parameters:t.parameters??t.inputSchema??{type:'object'}}));
      const standardBytes=Buffer.byteLength(String(system??'')+normalText+JSON.stringify(toolDefinitions),'utf8')+1024;
      const output=outputSettings(stage,input,context);
      const stableGoSession=goWorkSession({stage:output.workKind,context,random:randomUUID()});
      const attempts=[];
      const selectionScope=deadline(signal,stageDeadline(stage,context));let selected;
      const cached=preparations.get(context);preparations.delete(context);const reusable=cached?.stage===stage&&cached.workKind===output.workKind;let firstPrepared=reusable?cached.prepared:null,retryConfig;
      try{selected=await selectionScope.run(()=>reusable?cached.route:dispatchBudget?dispatchBudget.resolveSelection(()=>resolveSelection(stage,context)):resolveSelection(stage,context));}catch(e){throw normalizeFailure(e,selectionScope.signal);}finally{selectionScope.close();}
      for(let attempt=0;attempt<=retries;attempt++){
        const scope=deadline(signal,stageDeadline(stage,context)),requestId=randomUUID();
        let reservationId,gateId,route,usage=null,actualCostUsd=null,result,failure,finishKind=null;
        let finalizing=false,reservationPending=false,ledgerSettlement,gateSettlement;
        const settlement=()=>({actualCostUsd,usage,status:failure?(failure.code==='CANCELLED'?'cancelled':'failed'):scope.signal.aborted?(scope.signal.reason?.code==='MODEL_TIMEOUT'?'failed':'cancelled'):'completed'});
        const settleLedger=()=>reservationId===undefined?undefined:ledgerSettlement??=(async()=>usageLedger.settle(reservationId,settlement()))();
        const settleGate=()=>gateId===undefined?undefined:gateSettlement??=(async()=>generationGate.settle(gateId,settlement()))();
        const settleAdmissions=async()=>{
          const results=await Promise.allSettled([settleLedger(),settleGate()]);
          const failed=results.find(item=>item.status==='rejected');
          if(failed)throw failed.reason;
        };
        const observe=data=>{void Promise.resolve().then(()=>onTrace(data)).catch(()=>{});};
        const lateAdmission=async()=>{if(!finalizing)return;await settleAdmissions();observe({...safeContext(context),requestId,stage,lateAdmission:true,reservationId:reservationId??null,gateId:gateId??null,status:settlement().status});};
        try{
          result=await scope.run(async()=>{
            const requested=dispatchBudget?.effectiveSelection??selected.requested;
            // Omit RP maxTokens: the SDK owns provider/model defaults and any
            // protocol-specific context/thinking adjustments. Never substitute
            // the historical stage defaults or a guessed provider hard limit.
            if(routing){if(firstPrepared&&cached.epoch!==routing.epoch)throw error('MODEL_CATALOG_CHANGED');await routing.validate(requested,scope.signal);}
            const preparedEpoch=firstPrepared?cached.epoch:routing?.epoch;
            const config=retryConfig??{...requested,...rpStage(stage)?{}:{maxTokens:limit(budgetKind(stage,context))}};
            const prepared=firstPrepared??(llm.prepareCall?await llm.prepareCall(config,scope.signal):null);firstPrepared=null;
            let effective=prepared?.config,info;
            if(!prepared){
              // Older SDK/test ports have no one-shot handle. Materialize only
              // disclosed defaults; absent output capacity remains omitted.
              info=await llm.resolveModelInfo(requested.provider,requested.model,scope.signal);
              const effort=requested.reasoningEffort??info.reasoning?.defaultEffort;
              if(requested.reasoningEffort!==undefined&&!info.reasoning?.efforts?.some(x=>x.id===requested.reasoningEffort))throw error('UNSUPPORTED_REASONING_EFFORT');
              const output=rpStage(stage)?describedLimit(info.defaultMaxTokens):limit(budgetKind(stage,context));
              effective={...config,...effort===undefined?{}:{reasoningEffort:effort},...output===null?{}:{maxTokens:output}};
            }
            const sdkLimit=describedLimit(effective.maxTokens);
            retryConfig={...effective};
            dispatchBudget?.pinEffective(selection(effective));
            const outputSource=rpStage(stage)?sdkLimit===null?'adapter_default_unknown':prepared?'dsh_sdk_prepared':'dsh_model_default_legacy':backgroundSource(budgetKind(stage,context));
            // DSH contextWindow is total context metadata; defaultMaxTokens is
            // a generation default, not a maximum-output reservation. Heuristic
            // input estimates cannot authoritatively reject or trim this call.
            // prepareCall / provider enforce actual hard limits and report errors.
            route={requested:{...requested},effective:{provider:effective.provider,model:effective.model,maxTokens:sdkLimit,...effective.reasoningEffort===undefined?{}:{reasoningEffort:effective.reasoningEffort}},selectionSource:selected.selectionSource,parameterSource:{maxTokens:outputSource,reasoningEffort:requested.reasoningEffort!==undefined?selected.selectionSource:effective.reasoningEffort!==undefined?'dsh_model_default':'omitted'},outputBudget:{policy:rpStage(stage)?'dsh_rp_inheritance':'scean_background',sdkResolvedMaxTokens:sdkLimit,source:outputSource,phase:prepared?'sdk_prepared':'legacy_description',snapshotBound:!!prepared,adapterDefaultApplied:prepared?.adapterDefaults?.maxTokens===true,contextWindow:describedLimit(prepared?.context?.contextWindow??info?.context?.contextWindow),providerFinalMaxTokens:null,providerFinalSource:'not_exposed_by_sdk'},responseModel:null,responseModelSource:'not_reported',usageSource:'not_reported'};
            scope.signal.throwIfAborted();
            route.outputControl={workKind:output.workKind,requestedMode:output.requestedMode,effectiveMode:output.outputControl?null:'prompt_only',contractId:output.contract?.id??null,contractVersion:output.contract?.version??null,coverage:'none',wireEvidence:false,modeEvidence:output.outputControl?'awaiting_sdk_finish':'request_without_output_control',nativeToolsOffered:toolDefinitions.map(t=>t.name)};
            if(output.outputControl){
              if(prepared?.outputControlVersion!==1||typeof prepared.planOutputControl!=='function')throw error('OUTPUT_CONTROL_UNSUPPORTED');
              // Admit the capability and projection before recording a paid dispatch.
              const plan=prepared.planOutputControl({outputControl:output.outputControl,tools:toolDefinitions});
              if(!plan||plan.effectiveMode!==output.requestedMode)throw error('OUTPUT_CONTROL_UNSUPPORTED');
              route.outputControl.planned=safeOutputReceipt(plan,output.requestedMode,output.workKind,output.contract);
            }
            const {text,layout}=serializeAuthorizedPrompt(stage,input,{route:prefixRoute,requested:selected.requested,effective,normalText});
            if(layout)route.promptLayout=layout;
            const inputBytes=layout?standardBytes+Buffer.byteLength(text)-Buffer.byteLength(normalText):standardBytes;
            const request={kind:'generation',caseId:`${context.requestId??'interactive'}:${stage}`,requestId,retry:attempt,meta:{...safeContext(context),provider:effective.provider,model:effective.model,stage,inputBytes,maxTokens:sdkLimit,...(context.routePin?{routePinHash:context.routePin.hash,globalRevision:context.routePin.globalRevision,runRevision:context.routePin.runRevision}:{})}};
            // Durable reservations are awaited before provider dispatch; pending counts survive a crash.
            const transport=replay.dispatch({key:directorWork,stage,input,system,tools:toolDefinitions,effective,context,text});
            if(transport.receipt)route.directorReplay={...transport.receipt};
            const options={...effective,system:String(system??''),messages:transport.messages,signal:scope.signal,purpose:'scean',sessionId:effective.provider==='opencode-go'?stableGoSession:'scean-'+requestId,...toolDefinitions.length?{tools:toolDefinitions}:{},...(output.outputControl?{outputControl:output.outputControl}:{})};
            const freeze=v=>{if(v&&typeof v==='object'&&v!==scope.signal){Object.values(v).forEach(freeze);Object.freeze(v);}};freeze(options);
            const delivery=context.worldbookDelivery?inspectWorldbookSdk(context.worldbookDelivery,stage,options):null;
            if(delivery?.blocked){route.worldbookDelivery=delivery;assertWorldbookDelivery(delivery);}
            const queuedAt=performance.now();
            route.admission={queuedAt:Date.now(),admittedAt:null};
            return admission.run({provider:effective.provider,model:effective.model,stage},scope.signal,async admissionTiming=>{
              const admitted=performance.now();Object.assign(route.admission,admissionTiming);
              if(routing&&preparedEpoch!==routing.epoch)throw error('MODEL_CATALOG_CHANGED');
              if(beforeDispatch) {
                try { await beforeDispatch(); }
                catch(e) { throw error(/^[A-Z][A-Z0-9_]{0,63}$/.test(e?.code??'')?e.code:'SOURCE_CHECK_FAILED','source'); }
                scope.signal.throwIfAborted();
              }
              try{
                if(generationGate){reservationPending=true;try{gateId=await generationGate.reserve(request);}finally{reservationPending=false;}await lateAdmission();scope.signal.throwIfAborted();}
                const reserveAt=performance.now();
                reservationPending=true;try{reservationId=await usageLedger.reserve(request,{signal:scope.signal});}finally{reservationPending=false;admissionTiming.reserveMs=performance.now()-reserveAt;}await lateAdmission();
              }catch(e){if(scope.signal.aborted)throw e;throw error(e?.code==='GENERATION_LIMIT_REACHED'?'GENERATION_LIMIT_REACHED':'MODEL_JOURNAL_RESERVE_FAILED','persistence');}
              scope.signal.throwIfAborted();
              // Preserve the workflow allowance if either durable admission fails.
              if(dispatchBudget)await dispatchBudget.take();
              scope.signal.throwIfAborted();
              if(routing&&preparedEpoch!==routing.epoch)throw error('MODEL_CATALOG_CHANGED');
              if(context.routePin)Object.assign(route,{routePinHash:context.routePin.hash,globalRevision:context.routePin.globalRevision,runRevision:context.routePin.runRevision});
              const blocks=new Map();let finish,rawReplay;
              const capture=transport.receipt?.mode==='native'?new Map():null;
              const monotonic={queued:queuedAt,admitted,dispatch:performance.now()};
              const timing=route.timing={...admissionTiming,monotonic,dispatchAt:Date.now(),firstReasoningAt:null,firstTextAt:null,firstBodyAt:null,firstToolAt:null,usageAt:null,completeAt:null};
              let numericUsage;
              if(delivery)route.worldbookDelivery=delivery;
              for await(const chunk of (prepared?prepared.stream(options):llm.stream(options))){
                scope.signal.throwIfAborted();
                monotonic.firstEvent??=performance.now();
                if(capture)collectNativeBlock(capture,chunk);
                if(chunk.type==='reasoning-delta'&&chunk.text){timing.firstReasoningAt??=Date.now();monotonic.firstReasoning??=performance.now();}
                if(chunk.type==='text-delta'&&chunk.text){
                  timing.firstTextAt??=Date.now();monotonic.firstText??=performance.now();
                  if(stage==='writer'&&chunk.text.trim()){timing.firstBodyAt??=Date.now();monotonic.firstBody??=performance.now();}
                }
                if(chunk.type==='tool-call-delta'&&chunk.argumentsDelta){timing.firstToolAt??=Date.now();monotonic.firstTool??=performance.now();}
                if(chunk.type==='text-delta'){const block=blocks.get(chunk.index)??{type:'text',text:''};if(block.type==='text')block.text+=chunk.text??'';blocks.set(chunk.index,block);}
                else if(chunk.type==='tool-call-delta'){const block=blocks.get(chunk.index)??{type:'tool-call',id:'',name:'',arguments:''};if(chunk.id)block.id=chunk.id;if(chunk.name)block.name=chunk.name;block.arguments+=chunk.argumentsDelta??'';blocks.set(chunk.index,block);}
                else if(chunk.type==='block-end'&&['text','tool-call'].includes(chunk.block?.type))blocks.set(chunk.index,chunk.block);
                else if(chunk.type==='usage'){timing.usageAt=Date.now();numericUsage=chunk.usage;route.tokenDetails=usageDetails(numericUsage);actualCostUsd=route.tokenDetails.costUsd;usage=safeUsage(chunk.usage);route.usageSource='dsh_sdk_usage';}
                else if(chunk.type==='finish'){
                  finish=chunk.reason;
                  if(capture)rawReplay=chunk.replayState;
                  const format=safeOutputReceipt(chunk.outputControl??chunk.reason?.outputControl,output.requestedMode,output.workKind,output.contract);
                  if(format)route.outputControl={...route.outputControl,...format,wireEvidence:true,modeEvidence:'sdk_finish_receipt'};
                  finishKind=finishKinds.has(finish?.kind)?finish.kind:'unknown';
                  // Select one public identity field only. Replay blocks may contain hidden metadata.
                  if(numericUsage && chunk.replayState?.response?.kind==='pi-ai')route.tokenDetails=usageDetails(numericUsage,true);
                  const responseModel=chunk.replayState?.response?.responseModel;
                  if(typeof responseModel==='string'&&responseModel.trim().length>0&&responseModel.length<=160){route.responseModel=responseModel;route.responseModelSource='sdk_response_replay_metadata';}
                }
                // Requested SDK source.model does not prove the HTTP response's model identity.
                if(typeof chunk.responseModel==='string'&&chunk.responseModel.trim().length>0&&chunk.responseModel.length<=160){route.responseModel=chunk.responseModel;route.responseModelSource='sdk_response_metadata';}
              }
              scope.signal.throwIfAborted();
              if(!finish||!['stop','tool-calls'].includes(finish.kind)){
                const providerCode=finish?.failure?.code;
                const code=finish?.kind==='max-tokens'?'MODEL_OUTPUT_TRUNCATED':finish?.kind==='aborted'?'CANCELLED':codes.has(providerCode)||/^HTTP_[1-5]\d\d$/.test(providerCode??'')?providerCode:'STREAM_INCOMPLETE';
                const failed=error(code,code==='CANCELLED'?'cancelled':'model');
                if(Number.isFinite(finish?.failure?.providerRetryAfterMs))failed.providerRetryAfterMs=finish.failure.providerRetryAfterMs;
                throw failed;
              }
              timing.completeAt=Date.now();monotonic.finish=performance.now();
              const publicBlocks=[...blocks.entries()].sort(([a],[b])=>a-b).map(([,v])=>v);
              let toolCalls;try{toolCalls=publicBlocks.filter(b=>b.type==='tool-call').map(b=>({id:String(b.id??'').split('__thought__')[0],name:b.name,arguments:typeof b.arguments==='string'?JSON.parse(b.arguments):b.arguments}));}catch{throw error('INVALID_TOOL_ARGUMENTS');}
              if(finish.kind==='tool-calls'&&!toolCalls.length)throw error('MISSING_TOOL_CALLS');
              if(toolCalls.some(t=>!t.id||!t.name||!t.arguments||typeof t.arguments!=='object'||Array.isArray(t.arguments)))throw error('INVALID_TOOL_CALL');
              if(!toolCalls.length&&!publicBlocks.some(b=>b.type==='text'&&b.text.trim()))throw error('EMPTY_RESPONSE');
              if(toolCalls.length&&(!['director','architect','character'].includes(stage)||toolCalls.some(call=>stage==='character'&&call.name!==CHARACTER_RECALL_NAME||!toolDefinitions.some(def=>def.name===call.name))))throw error('UNEXPECTED_TOOL');
              const finalText=publicBlocks.filter(b=>b.type==='text').map(b=>b.text).join('');
              if((output.outputControl&&!route.outputControl.wireEvidence)||route.outputControl.effectiveMode!==output.requestedMode)throw error('OUTPUT_CONTROL_UNSUPPORTED');
              if(toolCalls.length)route.outputControl.localStructure={status:'tool_intermediate'};
              else if(output.contract){
                try{
                  const parsed=JSON.parse(finalText);
                  const check=checkStageWorkOutputStructure(output.contract,parsed);
                  route.outputControl.localStructure={status:check.valid?'valid':'invalid',errors:check.errors};
                }catch{route.outputControl.localStructure={status:'invalid_json'};}
              }
              // Stage workflow remains the authority for application. In particular, its
              // normalizers and bounded repairs own terminal structure and optional views.
              if(capture)transport.accept({captured:capture,rawReplay,toolCalls,finalText});
              return {text:finalText,...toolCalls.length?{toolCalls}:{},usage,model:effective.provider+'/'+effective.model,route};
            }).finally(()=>{if(route.admission.admittedAt===null)route.admission.queueMs=performance.now()-queuedAt;});
          });
        }catch(e){failure=normalizeFailure(e,scope.signal);}finally{finalizing=true;scope.close();}
        if(stage==='director'&&directorWork&&failure&&(route?.directorReplay?.mode==='native'||failure.code?.startsWith('DIRECTOR_REPLAY_'))){
          replay.end(directorWork);
          if(route)route.directorReplay={...route.directorReplay,mode:route.directorReplay?.mode??'refused',failure:failure.code,recovery:'public_checkpoint_only'};
        }
        const status=failure?(failure.code==='CANCELLED'?'cancelled':'failed'):'completed';
        const receipt={requestId,attempt,reservationId:reservationId??null,stage,status,...failure?{code:failure.code}:{},...(reservationPending?{reservationPending:true}:{}),finishKind,route:route??null,usage,actualCostUsd};
        attempts.push(receipt);
        try{
          const settleAt=performance.now();
          await settleAdmissions();
          if(route?.timing)route.timing.settleMs=performance.now()-settleAt;
        }catch{failure=error('MODEL_JOURNAL_SETTLE_FAILED','persistence');}
        observe({...safeContext(context),...receipt});
        if(signal?.aborted)failure=normalizeFailure(signal.reason,signal);
        if(!failure)return {...result,attempts};
        if(route?.directorReplay?.mode==='native'||scope.signal.aborted||attempt===retries||failure.category!=='model'||!retryable(failure.code)||dispatchBudget?.remaining===0){failure.attempts=attempts;throw failure;}
      }
    }
  };
}
