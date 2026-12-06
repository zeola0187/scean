import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rm,access} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';

// Synthetic fixture only. Optional exact pre-change checkout:
// SCEAN_WIRE_BASELINE=<directory containing packages/scean>
const installed=fileURLToPath(new URL('../packages/scean/',import.meta.url));
const baseline=process.env.SCEAN_WIRE_BASELINE;
const originalHash='0c608cd23980578abf54e32f158aadf5bcc3a44daf2139705fde5ab160f18ef2';
const stageText='The parcel remains on its assigned shelf.';
const secret='OWNER_STATE_PRIVATE_WIRE_FIXTURE';
const route={provider:'deepseek-official',model:'deepseek-flash'};
const snapshot={schemaVersion:1,cardId:'synthetic-wire',revision:1,card:{data:{name:'Fixture room',description:'A shelf in an ordinary room.'}},worldbook:{entries:[]},preset:{instructions:'Quiet, clear prose.'},characters:[{id:'clerk',name:'Clerk',description:'A public observer.'}]};
const sha=x=>createHash('sha256').update(x).digest('hex');
async function source(root,file){return import(pathToFileURL(join(root,file)));}
function answer(user){
 const data=JSON.parse(user);
 if(data.handoffContract)return ['director',JSON.stringify({sceneIntent:'Continue the established scene; change no facts.'})];
 if(data.directorHandoff)return ['writer',JSON.stringify({finalBody:stageText,dialogue:[]})];
 if(data.finalBody)return ['post_stat',JSON.stringify({time:{elapsedMinutes:1},stateChanges:[]})];
 throw Error('Unexpected synthetic request shape '+Object.keys(data));
}
async function execute(type,root,setting,cache,t){
 const {SceanEngine}=await source(root,'core/engine.mjs');
 const {DurableStore}=await source(root,'adapters/store.mjs');
 const dir=await mkdtemp(join(tmpdir(),'scean-WritingMethodWire-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const store=new DurableStore({root:dir}),requests=[],reserves=[];
 const usageLedger={async reserve(row){reserves.push(row);return String(reserves.length);},async settle(){}};
 let model;
 if(type.startsWith('native')){
  const {createNativeModelPort}=await source(root,'plugin/native-model.mjs');
  const llm={
   async resolveModelInfo(){return {defaultMaxTokens:8192,context:{contextWindow:250000}};},
   async *stream(options){
    assert.equal(options.messages.length,1);
    const [stage,result]=answer(options.messages[0].content[0].text);
    requests.push({stage,system:options.system,user:options.messages[0].content[0].text});
    yield {type:'block-end',index:0,block:{type:'text',text:result}};
    yield {type:'finish',reason:{kind:'stop'}};
   }
  };
  if(type==='native-prepared')llm.prepareCall=async config=>({config:{...config,maxTokens:8192},context:{contextWindow:250000},stream:llm.stream});
  model=createNativeModelPort({llm,selection:route,usageLedger,...(cache?{promptCachePrefixRoute:route}:{})});
 }else{
  const {DeepSeekModel}=await source(root,'adapters/model.mjs');
  model=new DeepSeekModel({usageLedger,baseUrl:'https://api.deepseek.com',apiKey:'OFFLINE_TEST_KEY',fetchImpl:async(_url,options)=>{
   const wire=JSON.parse(options.body);
   assert.deepEqual(wire.messages.map(x=>x.role),['system','user']);
   const [stage,result]=answer(wire.messages[1].content);
   requests.push({stage,system:wire.messages[0].content,user:wire.messages[1].content});
   return Response.json({choices:[{finish_reason:'stop',message:{content:result}}]});
  }});
 }
 const engine=new SceanEngine({store,model,memory:{async retrieve(){return{records:[]};}}});
 const r=await engine.createRun({runId:'fixture-run',snapshot,initialState:{world:{},characters:{clerk:{private:{secret},public:{}}}}});
 if(setting!==null){
  const {listWritingMethods}=await source(root,'core/writing-method.mjs');
  const row=setting==='library'?(await listWritingMethods(store)).methods.find(x=>x.id==='builtin-narrative-beats'):null;
  await engine.updateWritingMethod({runId:r.runId,selection:setting,expectedRevision:0,operationId:'fixture-method',...(row?{methodId:row.id,methodVersion:row.version,methodHash:row.sha256}:{})});
 }
 const result=await engine.turn({runId:r.runId,requestId:'fixture-request',input:'Look at the parcel on the shelf.'});
 assert.equal(result.body,stageText);
 const [attempt]=await store.readAttempts(r.runId);
 assert.equal(reserves.length,3);
 assert.deepEqual(requests.map(x=>x.stage),['director','writer','post_stat']);
 assert(!requests[1].user.includes(secret));
 const event=attempt.stages.find(x=>x.stage==='writer');
 assert.equal(event.prompt.system,requests[1].system);
 return {requests,event,attempt,reserves};
}
test('built-in v1 file is exact bytes, not a manually transcribed prompt',async()=>{
 const b=await readFile(join(installed,'runtime-skills/narrative-beats.v1.txt'));
 assert.equal(b.length,1061);
 assert.equal([...b.toString('utf8')].length,357);
 assert.equal(sha(b),originalHash);
 assert(b.subarray(0,2).equals(Buffer.from('\n\n')));
 assert.notEqual(b.at(-1),10);
});
for(const [type,cache] of [['http',false],['native',false],['native',true],['native-prepared',true]]){
 test(type+' cache='+cache+' explicit Off parity and exact system-only C through real port',async t=>{
  const pristine=await execute(type,installed,null,cache,t);
  const off=await execute(type,installed,'off',cache,t);
  const selected=await execute(type,installed,'library',cache,t);
  assert.deepEqual(off.requests,pristine.requests);
  assert.equal(selected.requests[1].user,pristine.requests[1].user);
  assert.deepEqual(selected.requests.filter(x=>x.stage!=='writer'),pristine.requests.filter(x=>x.stage!=='writer'));
  const original=pristine.requests[1].system, amended=selected.requests[1].system;
  assert(amended.startsWith(original));
  assert.equal(sha(amended.slice(original.length)),originalHash);
  assert.equal(Buffer.byteLength(amended)-Buffer.byteLength(original),1061);
  const extra=selected.reserves.find(r=>r.meta.stage==='writer').meta.inputBytes-pristine.reserves.find(r=>r.meta.stage==='writer').meta.inputBytes;
  assert(extra>=1061,'Capacity/admission byte estimate must include C');
  if(type.startsWith('native')&&cache){
   assert.equal(selected.event.result.route.promptLayout?.userTextSha256,sha(selected.requests[1].user));
   assert.equal(pristine.event.result.route.promptLayout?.userTextSha256,selected.event.result.route.promptLayout.userTextSha256);
  }
 });
 test(type+' cache='+cache+' absent Off dispatch matches exact deployed baseline',{skip:!baseline},async t=>{
  await access(baseline);
  const original=await execute(type,join(baseline,'packages','scean'),null,cache,t);
  const now=await execute(type,installed,null,cache,t);
  assert.deepEqual(now.requests,original.requests);
 });
}
