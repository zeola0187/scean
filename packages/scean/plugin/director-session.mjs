import {createHash} from 'node:crypto';
const j=JSON.stringify;
const hash=x=>createHash('sha256').update(j(x)).digest('hex');
const clone=structuredClone;
const text=x=>({role:'user',content:[{type:'text',text:x}]});
const failure=(code)=>Object.assign(new Error(code),{code,safeMessage:'Director replay is unavailable for this work. Resume only from its public checkpoint if available.',category:'source'});
const eq=(a,b)=>hash(a)===hash(b);
const split=input=>{const {conversation=[],...frame}=input;return {conversation,frame};};
// Provider identity, not a model-name heuristic. Unsupported routes retain JSON.
const capabilities=new Map([
 ['deepseek/deepseek-flash',{kind:'tool-replay',api:'openai-completions'}],
]);
export function directorContinuationCapability({provider,model,reasoningEffort}={}){
 // The verified Thinking route uses reasoning. Do not assume a different
 // profile with thinking explicitly disabled behaves like the validated one.
 if(reasoningEffort==='off'||reasoningEffort==='none')return null;
 return capabilities.get(provider+'/'+model)??null;
}
const toolId=x=>String(x??'').split('__thought__')[0];
const identical=(xs,ys)=>xs.length===ys.length&&xs.every((a,i)=>a===ys[i]);
/** No private state is returned to Engine, option receipts or storage. */
export function directorSessions(mode='json'){
 if(!['json','native'].includes(mode))throw new TypeError('directorContinuation must be json or native');
 const sessions=new WeakMap();
 const ended=new WeakSet();
 return {
  end(key){if(key){sessions.delete(key);ended.add(key);}},
  dispatch({key,context,stage,input,system,tools,effective,text:canonicalText}){
   const blank={messages:[text(canonicalText)],receipt:null,accept:()=>{}};
   if(stage!=='director'||!key||mode==='json')return blank;
   if(!tools.length){
    sessions.delete(key);ended.add(key);
    return {...blank,receipt:{mode:'json',reason:'repair_no_tools'}};
   }
   if(ended.has(key))throw failure('DIRECTOR_REPLAY_CLOSED');
   const capability=directorContinuationCapability(effective);
   let work=sessions.get(key);
   if(!capability){
    if(work)throw failure('DIRECTOR_REPLAY_AUTHORITY_CHANGED');
    return {...blank,receipt:{mode:'json',reason:'route_not_verified'}};
   }
   if(!input||typeof input!=='object')throw failure('DIRECTOR_REPLAY_HISTORY');
   const {conversation,frame}=split(input);
   if(!Array.isArray(conversation))throw failure('DIRECTOR_REPLAY_HISTORY');
   const identity=hash([context.runId,context.attemptId,context.operationId,context.requestId,context.routePin?.hash,effective.provider,effective.model,effective.reasoningEffort,effective.maxTokens,system,tools]);
   if(!work){
    // Resumed after process/reload or re-created budget: original hidden replay is
    // intentionally unavailable. Use JSON for the whole resumed Director work.
    work={identity,mode:conversation.length||context.directorPublicResume?'json':'native',initial:canonicalText,base:clone(frame),frame:clone(frame),history:[],prefix:[],pending:null};
    sessions.set(key,work);
   }
   if(work.identity!==identity)throw failure('DIRECTOR_REPLAY_AUTHORITY_CHANGED');
   if(work.mode==='json')return {...blank,receipt:{mode:'json',reason:'public_checkpoint_only'}};
   // Any authorized assembly drift, including removals, requires a fresh work.
   // Never keep a stale worldbook/history/authorization in a reusable prefix.
   if(!eq(work.base.assembly,frame.assembly))throw failure('DIRECTOR_REPLAY_ASSEMBLY_CHANGED');
   // No extra Host instruction in first call: initial A/B messages are identical.
   const initial=text(work.initial);
   let pendingToCommit=null, extra=[];
   if(work.pending){
    if(!eq(conversation.slice(0,work.prefix.length),work.prefix))throw failure('DIRECTOR_REPLAY_PREFIX_CHANGED');
    extra=conversation.slice(work.prefix.length);
    const [assistant,...results]=extra;
    if(!assistant||assistant.role!=='assistant'||results.some(x=>x.role!=='tool'))throw failure('DIRECTOR_REPLAY_HISTORY');
    if(!eq(assistant.toolCalls,work.pending.calls)||assistant.text!==work.pending.visible)throw failure('DIRECTOR_REPLAY_TOOL_MISMATCH');
    if(results.length!==work.pending.calls.length||new Set(results.map(x=>x.toolCallId)).size!==results.length)throw failure('DIRECTOR_REPLAY_TOOL_MISMATCH');
    const by=new Map(results.map(x=>[x.toolCallId,x]));
    pendingToCommit=[work.pending.message,...work.pending.calls.map(c=>{
     const x=by.get(c.id);
     if(!x||x.name!==c.name)throw failure('DIRECTOR_REPLAY_TOOL_MISMATCH');
     return {role:'tool',toolCallId:c.id,isError:/^{"(?:ok":false|code":"TOOL_)/.test(x.result?.text??''),content:[{type:'text',text:j(x.result)}]};
    })];
    // DSH's own work projection is authoritative for Host updates. Additional
    // same-authority notes are explicit, not a second full scene or tool history.
    const keys=new Set([...Object.keys(work.frame),...Object.keys(frame)]);
    const change={};
    for(const k of keys)if(!Object.hasOwn(frame,k)||!Object.hasOwn(work.frame,k)||!eq(frame[k],work.frame[k]))change[k]=Object.hasOwn(frame,k)?{value:frame[k]}:{removed:true};
    if(Object.keys(change).length)pendingToCommit.push(text(j({hostUpdate:'Only these current Host packet fields change. They replace the named previous fields; tool proposals are not committed world events.',change})));
   }else if(conversation.length!==0||work.history.length)throw failure('DIRECTOR_REPLAY_HISTORY');
   const messages=[initial,...work.history,...(pendingToCommit??[])];
   const receipt={mode:'native',round:work.history.filter(x=>x.role==='assistant').length+(pendingToCommit?2:1),
    wireMessages:messages.length,addedBytes:Buffer.byteLength(j(messages))-Buffer.byteLength(j(blank.messages)),
    replayBytes:messages.filter(x=>x.role==='assistant').flatMap(x=>x.content).filter(x=>x.type==='reasoning').reduce((n,b)=>n+Buffer.byteLength(b.text??''),0)};
   return {messages,receipt,accept({captured,rawReplay,toolCalls,finalText}){
    if(ended.has(key)||sessions.get(key)!==work)throw failure('DIRECTOR_REPLAY_CLOSED');
    if(!toolCalls.length){sessions.delete(key);ended.add(key);return;}
    const response=rawReplay?.response,bs=rawReplay?.blocks;
    if(response?.kind!=='pi-ai'||response.version!==2||response.api!==capability.api||response.provider!==effective.provider||response.model!==effective.model||response.stopReason!=='toolUse'||!Array.isArray(bs)||!bs.length||captured.size!==bs.length)throw failure('DIRECTOR_REPLAY_METADATA_MISSING');
    const content=bs.map((m,i)=>{
     const c=captured.get(i);if(!c||c.type!==m.type)throw failure('DIRECTOR_REPLAY_METADATA_MISSING');
     if(c.type==='tool-call'&&typeof c.arguments!=='string')return {...c,arguments:j(c.arguments)};
     return clone(c);
    });
    if(!content.some(c=>c.type==='reasoning'&&c.text)||!identical(content.filter(c=>c.type==='tool-call').map(c=>toolId(c.id)),toolCalls.map(c=>c.id)))throw failure('DIRECTOR_REPLAY_METADATA_MISSING');
    if(pendingToCommit){work.history.push(...pendingToCommit);work.prefix.push(...clone(extra));}
    work.frame=clone(frame);
    work.pending={calls:clone(toolCalls),visible:finalText,message:{role:'assistant',source:{provider:response.provider,model:response.model,replayState:clone(rawReplay)},content}};
   }};
  }
 };
}
/** Capture only when an authorized native work is active; the caller never stores these bytes elsewhere. */
export function collectNativeBlock(map,chunk){
 const i=chunk.index;if(!Number.isInteger(i)||i<0)return;
 if(chunk.type==='block-end'&&['reasoning','text','tool-call'].includes(chunk.block?.type)){
  map.set(i,clone(chunk.block));return;
 }
 if(chunk.type==='text-delta'||chunk.type==='reasoning-delta'){
  const type=chunk.type==='text-delta'?'text':'reasoning';
  const b=map.get(i)??{type,text:''};b.text+=chunk.text??'';map.set(i,b);return;
 }
 if(chunk.type==='tool-call-delta'){
  const b=map.get(i)??{type:'tool-call',id:'',name:'',arguments:''};
  b.id=chunk.id??b.id;b.name=chunk.name??b.name;b.arguments+=chunk.argumentsDelta??'';map.set(i,b);
 }
}
