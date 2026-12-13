import {ModelAdmission, retryAfterMs} from './model-admission.mjs';
import { randomUUID, createHash } from 'node:crypto';

// Provider maximum is a validation ceiling, not a request default or a price limit.
export const MODEL_OUTPUT_LIMIT = 384000;
export const DEFAULT_STAGE_MAX_TOKENS = Object.freeze({ calendar_plan:4096,forum_post:2048,forum_reply:2048,diary:3072,architect:4096,director:4096, character:4096, adjudicate:4096, draft:4096, prose:8192, writer:8192, writer_repair:4096, post_stat:4096, summary:4096, chapter_analysis:4096, chapter_summary:4096, chapter_rerank:4096, ideas:1536 });
export const VERIFIED_PRICING = Object.freeze({ verifiedAt:'2026-10-15', source:'https://api-docs.deepseek.com/quick_start/pricing/', model:'deepseek-flash', servedModel:'DeepSeek-V4.1-Flash', maxOutput:MODEL_OUTPUT_LIMIT, billing:'provider-reported-only; unknown remains null' });
export function outputLimits({maxTokens,stageMaxTokens={},providerOutputLimit}={}) {
  if(!stageMaxTokens||typeof stageMaxTokens!=='object'||Array.isArray(stageMaxTokens))throw safeError('INVALID_MAX_TOKENS');
  for(const [stage,value] of Object.entries(stageMaxTokens))if((stage!=='plot_compass'&&!Object.hasOwn(DEFAULT_STAGE_MAX_TOKENS,stage))||!Number.isSafeInteger(value)||value<1||providerOutputLimit!==undefined&&value>providerOutputLimit)throw safeError('INVALID_MAX_TOKENS');
  if(maxTokens!==undefined&&(!Number.isSafeInteger(maxTokens)||maxTokens<1||providerOutputLimit!==undefined&&maxTokens>providerOutputLimit))throw safeError('INVALID_MAX_TOKENS');
  return stage=>stage==='plot_compass'?(stageMaxTokens.plot_compass??stageMaxTokens.ideas??maxTokens??DEFAULT_STAGE_MAX_TOKENS.ideas):(stageMaxTokens[stage]??maxTokens??DEFAULT_STAGE_MAX_TOKENS[stage]??4096);
}
export function safeError(code,message=code){return Object.assign(new Error(message),{code,safeMessage:message});}
/** Host-only, per-consultation dispatch allowance shared by transport and format
 * recovery. Reservations are conservative and checkpointed before any dispatch.
 * Never serialize this object into a model packet or a public diagnostic. */
function boundedDispatchBudget({signal,timeoutMs=180000,onReserve=async()=>{},limit=2,suspendable=false}={},maximum=2){
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>600000)throw safeError('INVALID_CALL_TIMEOUT');
  if(!Number.isInteger(limit)||limit<1||limit>maximum)throw safeError('INVALID_DISPATCH_LIMIT');
  const controller=new AbortController();let used=0,closed=false,route,effective;
  const cancel=()=>controller.abort(signal?.reason?.code==='MODEL_TIMEOUT'?safeError('MODEL_TIMEOUT','Parent planning deadline exceeded.'):safeError('CANCELLED','Consultation cancelled.'));
  signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
  let timer, deadline, timeLeft=timeoutMs;
  const timeout=()=>controller.abort(safeError('MODEL_TIMEOUT','Consultation deadline exceeded.'));
  const arm=()=>{deadline=performance.now()+timeLeft;timer=setTimeout(timeout,Math.ceil(timeLeft));};
  arm();
  let rejectAbort;const aborted=new Promise((_,reject)=>{rejectAbort=reject;});aborted.catch(()=>{});
  const onAbort=()=>rejectAbort(controller.signal.reason);controller.signal.addEventListener('abort',onAbort,{once:true});if(controller.signal.aborted)onAbort();
  const check=()=>{if(controller.signal.aborted)throw controller.signal.reason;if(closed)throw safeError('CANCELLED');};
  return {
    signal:controller.signal,limit,get used(){return used;},get remaining(){return closed||controller.signal.aborted?0:limit-used;},check,
    suspend({fresh=false}={}){
      check();if(!suspendable||deadline===undefined)throw safeError('INVALID_BUDGET_SUSPEND');
      timeLeft=deadline-performance.now();if(timeLeft<=0){timeout();check();}
      clearTimeout(timer);deadline=undefined;
      let resumed=false;return ()=>{if(resumed)return;resumed=true;if(!closed&&!controller.signal.aborted){if(fresh)timeLeft=timeoutMs;arm();}};
    },
    async resolveSelection(resolve){check();route??=Promise.resolve().then(resolve);return structuredClone(await route);},
    get effectiveSelection(){return effective?structuredClone(effective):null;},
    pinEffective(value){check();effective??=structuredClone(value);return structuredClone(effective);},
    async take(){check();if(used>=limit)throw safeError('CONSULTATION_DISPATCH_LIMIT','Consultation dispatch allowance exhausted.');const index=++used;try{await onReserve(index);}catch{throw Object.assign(safeError('CONSULTATION_CHECKPOINT_FAILED','Consultation checkpoint failed; request was not dispatched.'),{category:'persistence'});}check();return index;},
    run(operation){check();return Promise.race([Promise.resolve().then(()=>{check();return operation();}),aborted]);},
    close(){if(closed)return;closed=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);controller.abort(safeError('CANCELLED'));controller.signal.removeEventListener('abort',onAbort);},
  };
}
export const createDispatchBudget=options=>boundedDispatchBudget(options,3);
export const createSettlementDispatchBudget=options=>boundedDispatchBudget(options,3);
// Three optional read-only recalls plus one final answer and one format repair.
// Physical retries draw from this same limit, not from a fresh budget per model request.
export const createCharacterDispatchBudget=options=>boundedDispatchBudget({...options,limit:options?.limit??5},6);
export const createArchitectDispatchBudget=options=>boundedDispatchBudget({...options,limit:6},6);
// Five Director rounds, at most two physical SDK dispatches per round. One
// A Director round can refresh its clock without resetting dispatch count or pinned route.
export const createDirectorDispatchBudget=options=>boundedDispatchBudget({...options,limit:10,suspendable:true},10);
export function safeFailure(error,signal){
  if(signal?.aborted||error?.name==='AbortError')return safeError('CANCELLED','Request was cancelled; this turn was not committed.');
  if(error?.name==='TimeoutError')return safeError('MODEL_TIMEOUT','Model request timed out; this turn was not committed.');
  // Only errors created inside this adapter carry safeMessage. Never persist raw provider messages.
  if(error?.safeMessage)return error;
  return safeError('MODEL_TRANSPORT_ERROR','Model transport failed; provider details were withheld.');
}
export function reportedCost(usage){return Number.isFinite(usage?.cost)&&usage.cost>=0?usage.cost:null;}
export function safeUsage(usage){return usage?Object.fromEntries(['prompt_tokens','completion_tokens','total_tokens','inputTokens','outputTokens','totalTokens','cacheReadTokens','cacheWriteTokens','cacheReadInputTokens','cacheWriteInputTokens'].filter(k=>Number.isFinite(usage[k])&&usage[k]>=0).map(k=>[k,usage[k]])):null;}
export function safeContext(context={}){return {...Object.fromEntries(['runId','attemptId','requestId','operationId'].filter(k=>typeof context[k]==='string').map(k=>[k,context[k].slice(0,160)])),...(['consultation','remember','compaction'].includes(context.characterWorkKind)?{characterWorkKind:context.characterWorkKind}:{})};}
const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function validateBase(base){const url=new URL(base);if(url.protocol!=='https:'||url.username||url.password||url.hostname!=='api.deepseek.com')throw safeError('UNAUTHORIZED_DEEPSEEK_ENDPOINT');return url.toString().replace(/\/$/,'');}
export function parseCompletion(data){
  const choice=data.choices?.[0];
  if(!choice||!['stop','tool_calls'].includes(choice.finish_reason))throw safeError(choice?.finish_reason==='length'?'MODEL_OUTPUT_TRUNCATED':'MODEL_INCOMPLETE','Model did not return complete output; this turn was not committed.');
  const m=choice.message??{};
  const toolCalls=(m.tool_calls??[]).map(t=>{
    if(!t.id||t.type!=='function'||!t.function?.name)throw safeError('INVALID_TOOL_CALL');
    let args;try{args=JSON.parse(t.function.arguments);}catch{throw safeError('INVALID_TOOL_ARGUMENTS');}
    if(!args||typeof args!=='object'||Array.isArray(args))throw safeError('INVALID_TOOL_ARGUMENTS');
    return {id:t.id,name:t.function.name,arguments:args};
  });
  if(choice.finish_reason==='tool_calls'&&!toolCalls.length)throw safeError('MISSING_TOOL_CALLS');
  if(!toolCalls.length&&(typeof m.content!=='string'||!m.content.trim()))throw safeError('EMPTY_MODEL_CONTENT');
  return {text:typeof m.content==='string'?m.content:'',toolCalls,usage:safeUsage(data.usage),model:data.model??null,finishReason:choice.finish_reason};
}
export class DeepSeekModel {
  constructor({budget,usageLedger=budget,fetchImpl=fetch,baseUrl=process.env.DEEPSEEK_BASE_URL||'https://api.deepseek.com',apiKey=process.env.DEEPSEEK_API_KEY,model='deepseek-flash',caseId='interactive',maxTokens,stageMaxTokens,timeoutMs=180000,onTrace=async()=>{}}={}){
    if(!usageLedger||!apiKey)throw safeError('MODEL_CONFIGURATION_MISSING');
    if(!['deepseek-v4-flash','deepseek-flash'].includes(model))throw safeError('UNAUTHORIZED_MODEL');
    this.limit=outputLimits({maxTokens,stageMaxTokens,providerOutputLimit:MODEL_OUTPUT_LIMIT});this.ledger=usageLedger;this.fetch=fetchImpl;this.baseUrl=validateBase(baseUrl);this.apiKey=apiKey;this.model=model;this.caseId=caseId;this.timeoutMs=timeoutMs;this.onTrace=onTrace;this.managesDispatchBudget=true;
  }
  async describe({stage='director'}={}){return {capabilities:{contextWindow:null,outputLimit:this.limit(stage)},capacitySource:'unreported_no_platform_quota'};}
  async generate({stage,system,input,tools,signal,context={},dispatchBudget}){
    if(signal?.aborted)throw safeError('ABORTED_BEFORE_REQUEST');
    const maxTokens=this.limit(stage);
    const selected=dispatchBudget?await dispatchBudget.resolveSelection(()=>({requested:{model:this.model}})):null;
    const body={model:selected?.requested.model??this.model,messages:[{role:'system',content:system},{role:'user',content:typeof input==='string'?input:JSON.stringify(input)}],max_tokens:maxTokens,temperature:0.7,stream:false,thinking:{type:'disabled'}};
    if(tools?.length){body.tools=tools;body.tool_choice='auto';}
    const inputBytes=Buffer.byteLength(JSON.stringify(body),'utf8');
    const dispatch=dispatchBudget?await dispatchBudget.take():null;
    const id=await this.ledger.reserve({kind:'generation',caseId:this.caseId,requestId:randomUUID(),meta:{provider:'deepseek-official',model:body.model,stage,inputBytes,maxTokens,...dispatch?{consultationDispatch:dispatch}:{},...safeContext(context)}});
    let response,data,parsed,failure;
    try{
      dispatchBudget?.check();response=await this.fetch(this.baseUrl+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${this.apiKey}`},body:JSON.stringify(body),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(this.timeoutMs)]):AbortSignal.timeout(this.timeoutMs)});
      if(!response.ok)throw safeError('PROVIDER_HTTP_'+response.status,'Provider returned HTTP '+response.status+'; this turn was not committed.');
      data=await response.json();parsed=parseCompletion(data);return parsed;
    }catch(error){failure=dispatchBudget?.signal.aborted?dispatchBudget.signal.reason:safeFailure(error,signal);throw failure;}
    finally{
      const usage=safeUsage(data?.usage),actualCostUsd=reportedCost(data?.usage);
      await this.ledger.settle(id,{actualCostUsd,usage,status:failure?'failed':'completed'});
      await this.onTrace({reservationId:id,caseId:this.caseId,...safeContext(context),stage,provider:'deepseek-official',requestedModel:this.model,returnedModel:data?.model??null,httpStatus:response?.status??null,status:failure?'failed':'completed',failureCode:failure?.code??null,requestHash:sha(body),inputBytes,maxTokens,usage,billedCostUsd:actualCostUsd,finishReason:parsed?.finishReason??null,toolCalls:parsed?.toolCalls??[],text:parsed?.text??null});
    }
  }
}
export function createOpenRouterEmbedding({budget,usageLedger=budget,admission=new ModelAdmission(),apiKey=process.env['OpenRouter API Key'],fetchImpl=fetch,caseId='embedding',onTrace=async()=>{}}={}){
  if(!usageLedger||!apiKey)throw safeError('EMBEDDING_CONFIGURATION_MISSING');
  return async(texts,{signal,kind='document',context={}}={})=>{
    if(signal?.aborted)throw safeError('ABORTED_BEFORE_REQUEST');
    if(!Array.isArray(texts)||!texts.length||texts.length>16||texts.some(t=>typeof t!=='string'))throw safeError('INVALID_EMBEDDING_BATCH');
    const input=kind==='query'?texts.map(t=>'Instruct: Given the current roleplay scene, retrieve relevant past events, current states, places, objects and habits.\nQuery: '+t):texts;
    const body={model:'qwen/qwen3-embedding-8b',input,encoding_format:'float',provider:{only:['nebius'],allow_fallbacks:false}};
    const scope=signal?AbortSignal.any([signal,AbortSignal.timeout(60000)]):AbortSignal.timeout(60000);
    return admission.run({provider:'openrouter',model:body.model,stage:'embedding'},scope,async()=>{
      const id=await usageLedger.reserve({kind:'embedding',caseId,requestId:randomUUID(),meta:{provider:'openrouter/nebius',model:body.model,inputBytes:Buffer.byteLength(JSON.stringify(body),'utf8'),...safeContext(context)}},{signal:scope});
      let response,data,status='failed',failure;
      try{
        scope.throwIfAborted();
        response=await fetchImpl('https://openrouter.ai/api/v1/embeddings',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${apiKey}`},body:JSON.stringify(body),signal:scope});
        if(!response.ok)throw Object.assign(safeError('EMBEDDING_HTTP_'+response.status),{providerRetryAfterMs:retryAfterMs(response.headers?.get?.('retry-after'))});
        data=await response.json();const rows=[...(data.data??[])].sort((a,b)=>a.index-b.index);
        if(rows.length!==texts.length||rows.some((r,i)=>r.index!==i||!Array.isArray(r.embedding)||!r.embedding.length||r.embedding.some(x=>!Number.isFinite(x)))||rows.some(r=>r.embedding.length!==rows[0].embedding.length))throw safeError('INVALID_EMBEDDING_RESPONSE');
        status='completed';return rows.map(r=>r.embedding);
      }catch(error){failure=safeFailure(error,scope);if(signal?.aborted)status='cancelled';throw failure;}
      finally{
        const usage=safeUsage(data?.usage),actualCostUsd=reportedCost(data?.usage);
        await usageLedger.settle(id,{actualCostUsd,usage,status});
        await onTrace({reservationId:id,caseId,...safeContext(context),kind:'embedding',model:body.model,provider:'nebius',httpStatus:response?.status??null,status,failureCode:failure?.code??null,count:texts.length,usage,billedCostUsd:actualCostUsd,requestHash:sha(body)});
      }
    });
  };
}
