import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import p from 'node:path';
import {DurableStore} from '../adapters/store.mjs';
import {Memory} from '../core/memory.mjs';
import {SceanEngine} from '../core/engine.mjs';
import {AgentModelRouting} from '../plugin/agent-models.mjs';
import {createNativeModelPort} from '../plugin/native-model.mjs';
import {readModelSettings,resolveWorkOutputMode} from '../core/model-routing.mjs';
const h={provider:'google-ai-studio',model:'gemini-4-hydrogen',reasoningEffort:'low'},f={provider:'opencode-go',model:'glm-5.3-flash',reasoningEffort:'provider_default'},g={provider:'opencode-go',model:'glm-5.3-flash'},v={provider:'vertex',model:'gemini-4-hydrogen',reasoningEffort:'low'},old={provider:'unqualified',model:'old-model'};
const defaults={chapter_analysis:{model:h,mode:'json_object'},chapter_summary:{model:h,mode:'json_schema'},character_remember:{model:f,mode:'json_schema'},character_compaction:{model:f,mode:'json_schema'},calendar_plan:{model:f,mode:'json_object'},forum_post:{model:h,mode:'json_object'},forum_reply:{model:h,mode:'json_object'}};
const snapshot={schemaVersion:1,cardId:'work-fixture',revision:1,card:{name:'Synthetic work defaults'},worldbook:{entries:[]},preset:{},characters:[{id:"alpha",name:"Alpha",description:"Synthetic actor"},{id:"beta",name:"Beta",description:"Synthetic fixture"}]};
const testFixture=async t=>{
 const dir=await fs.mkdtemp(p.join(os.tmpdir(),'stage-defaults-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const store=new DurableStore(dir);
 const llm={listProviders:()=>[h,g,v,old].map(x=>({id:x.provider})),listModels:async id=>[h,g,v,old].filter(x=>x.provider===id).map(x=>({id:x.model})),resolveModelInfo:async()=>({defaultMaxTokens:8192,reasoning:{efforts:[{id:'low'}]}})};
 const opts={store,llm,agentDefaultModel:{currentSelection:async()=>old}};
 const oldRouting=new AgentModelRouting(opts),make=()=>new AgentModelRouting({...opts,config:{workDefaults:defaults}});
 const engine=new SceanEngine({store,memory:new Memory(),model:{async generate(){throw Error('NO MODEL')}}});
 const run=await engine.createRun({runId:'new-fixture',snapshot});
 await oldRouting.save({scope:'@global',roles:{summary:v,character:v,writer:{provider:'unqualified',model:'old-model'}},expectedRevision:0,operationId:'save-settings-a'});
 return {oldRouting,make,opts,run,engine,store};
};
test('real new run receives all seven paired defaults; no other route changes',async t=>{
 const {oldRouting,make,run}=await testFixture(t);const oldPlan=await oldRouting.plan(run),r=make(),started=await r.plan(run);
 assert.deepEqual(started.outputModes,Object.fromEntries(Object.entries(defaults).map(([k,x])=>[k,x.mode])));
 for(const k of ['chapter_analysis','chapter_summary','forum_post','forum_reply'])assert.deepEqual(started.routes[k].requested,h);
 assert.deepEqual(started.routes.calendar_plan.requested,g);
 assert.deepEqual(started.workRoutes.character_remember.requested,g);assert.deepEqual(started.workRoutes.character_compaction.requested,g);
 for(const k of Object.keys(oldPlan.routes).filter(k=>!['chapter_analysis','chapter_summary','forum_post','forum_reply','calendar_plan'].includes(k)))assert.deepEqual(started.routes[k],oldPlan.routes[k],k);
 const status=await r.status(run.runId);assert.equal(status.effectiveOutputModes.character_compaction,'json_schema');assert.deepEqual(status.effectiveWorkRoutes.character_remember.requested,g);
});
test('existing role, stage, mode and generic run overrides win; old pins are immutable across reopen',async t=>{
 const {oldRouting,make,run,engine,store}=await testFixture(t);const frozen=await oldRouting.captureRoutes({run,requestId:'before-defaults'});
 await oldRouting.save({scope:run.runId,roles:{character:old,forum:old},outputModes:{chapter_summary:'prompt_only'},expectedRevision:0,operationId:'keep-local'});
 const r=make(),plan=await r.plan(run);
 assert.equal(plan.workRoutes,undefined);assert.deepEqual(plan.routes.character.requested,old);assert.deepEqual(plan.routes.forum_post.requested,old);
 assert.equal(resolveWorkOutputMode(plan,'character_remember'),'prompt_only');assert.equal(resolveWorkOutputMode(plan,'forum_post'),'prompt_only');assert.equal(resolveWorkOutputMode(plan,'chapter_summary'),'prompt_only');
 assert.deepEqual(await r.captureRoutes({run,requestId:'before-defaults'}),frozen);
 const pin=await r.captureRoutes({run,requestId:'after-defaults'});assert.deepEqual(await make().captureRoutes({run,requestId:'after-defaults'}),pin);
 assert.deepEqual((await readModelSettings(store,run.runId)).roles.character,old);
 for(const [params,key] of [[{modelSelection:old},'forum_post'],[{stageModelSelections:{chapter_summary:old}},'chapter_summary']]){
   const choice=await engine.createRun({runId:'test-'+key,snapshot,...params});const x=await r.plan(choice);assert.deepEqual(x.routes[key].requested,old);assert.equal(resolveWorkOutputMode(x,key),'prompt_only');
 }
});
test('native port picks memory route but consultation stays on declared role; work modes get exact prepared receipt',async t=>{
 const {make,run,opts}=await testFixture(t);const r=make(),pin=await r.captureRoutes({run,requestId:'native-trial'});let calls=[];
 const llm={...opts.llm,stream(){throw Error('UNPREPARED')},async prepareCall(config){return {config,outputControlVersion:1,planOutputControl:(x)=>({effectiveMode:x.outputControl.mode}),async *stream(options){calls.push(options);yield {type:'text-delta',text:options.outputControl?'{"status":"no_change","entries":[],"selfDescription":null}':'{}',index:0};yield {type:'finish',reason:{kind:'stop'},...options.outputControl?{outputControl:{effectiveMode:'json_schema',schemaHash:'fixed',projections:[]}}:{}};}};}};
 const port=createNativeModelPort({llm,routing:r,usageLedger:{reserve:async()=>'test-ledger',settle:async()=>{}}});
 const ask=k=>port.generate({stage:'character',system:'fixture',input:{outputContract:{entriesMax:2,entryChars:50,selfDescriptionChars:50}},context:{routePin:pin,characterWorkKind:k,requestId:k,runId:run.runId}});
 const a=await ask('remember');await ask('consultation');assert.equal(calls[0].provider,g.provider);assert.equal(calls[0].outputControl.mode,'json_schema');assert.equal(a.route.outputControl.localStructure.status,'valid');assert.equal(calls[1].provider,v.provider);assert.equal(calls[1].outputControl,undefined);
});
