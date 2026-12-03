import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {SceanEngine} from '../core/engine.mjs';
import {Memory} from '../core/memory.mjs';
import {DurableStore} from '../adapters/store.mjs';
import {createNativeModelPort} from '../plugin/native-model.mjs';
import {CHARACTER_RECALL_NAME,parseCharacterRecallArgs,evaluateBoundedRecall} from '../core/character-recall.mjs';
import {budgetStage} from '../core/context-budget.mjs';
import {characterAdviceOutputContract} from '../core/character-advice.mjs';
import {publicInspection} from '../core/inspection.mjs';
import {beginSettlement} from '../core/chapter-settlement.mjs';
import {stageFailure} from '../core/turn-resume.mjs';

const reply=(id)=>JSON.stringify({...characterAdviceOutputContract(id).example,publicUtterances:['The guide suggests waiting.'],withheld:['RAW_WITHHELD'],internal:{notes:['RAW_INTERNAL']},intendedDisclosures:[]});
const snapshot={schemaVersion:1,cardId:'cognition-fixture',revision:1,card:{name:'Two fictional fish'},preset:{},characters:['alpha','beta'].map(id=>({id,name:id,description:'Original '+id})),
 worldbook:{entries:[
  {id:'common',content:'PUBLIC_WORLD_TEXT',name:'Open',constant:true,keys:[]},
  {id:'hidden-public',content:'ACTOR_EXCLUDED',name:'For Director only',constant:true,keys:[],extensions:{scean:{characterRead:'excluded'}}},
  {id:'secrets',content:'PRIVATE_BOOK_TEXT',name:'Closed',visibility:'private',constant:true,keys:[]},
 ]},
 characterCognitionSeeds:{version:1,characters:['alpha','beta'].map(id=>({characterId:id,identity:id.toUpperCase()+'_IDENTITY_SECRET',selfDescription:id.toUpperCase()+'_SELF_DESCRIPTION',entries:[{kind:'secret',text:(id==='alpha'?'ALPHA_NEEDLE':'BETA_EXCLUSIVE_ANCHOR')+' privately important.'}]}))}};

function pack(text){return {text};}
function tool(id,name,args){return {text:'',toolCalls:[{id,name,arguments:JSON.stringify(args)}]};}
async function fixture(t,{character,needsConsult=true,seeds=true,chapterAutoEnabled=false}={}){
 const root=await fs.mkdtemp(join(tmpdir(),'stage-cognition-engine-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 let current;const seen=[],leases=[],settlements=[],traces=[];
 function answer(stage,input,n){
   if(stage==='director')return needsConsult&&!input.conversation.length?tool('consult-actor','consult_character',{characterId:'alpha',question:'How does your previous decision matter now?'}):pack(JSON.stringify({sceneIntent:'Record a consent to wait where the public consult supports it.'}));
   if(stage==='character')return character?.(input,n)??pack(reply(input.character.id));
   if(stage==='writer')return pack(JSON.stringify({finalBody:'The guide suggests waiting, and resumes counting supplies.',dialogue:[]}));
   if(stage==='post_stat')return pack(JSON.stringify({time:{elapsedMinutes:1},stateChanges:[]}));
   throw Error('Unexpected role '+stage);
 }
 const llm={
   async resolveModelInfo(){return {context:{contextWindow:128_000},defaultMaxTokens:4096};},
   async *stream(options){
    const stage=current, input=JSON.parse(options.messages[0].content[0].text);
    seen.push({stage,input,system:options.system,tools:options.tools?.map(t=>t.name??t.function?.name)});
    const n=seen.filter(x=>x.stage===stage).length,q=answer(stage,input,n);
    if(q.error)throw Object.assign(Error('synthetic transport error'),{code:q.error});
    if(q.text!==undefined)yield {type:'block-end',index:0,block:{type:'text',text:q.text}};
    for(const [i,one]of (q.toolCalls??[]).entries())yield {type:'block-end',index:i+1,block:{type:'tool-call',...one}};
    yield {type:'usage',usage:{inputTokens:10,outputTokens:5,totalTokens:15}};
    yield {type:'finish',reason:{kind:q.toolCalls?.length?'tool-calls':'stop'}};
   }
 };
 const model=createNativeModelPort({llm,selection:{provider:'fixture',model:'character-preserving'},timeoutMs:20000,onTrace:r=>traces.push(r),
  usageLedger:{async reserve(r){current=r.meta.stage;const id='reservation-'+leases.length;leases.push({...r,id});return id;},async settle(id,r){settlements.push({...r,id});}}});
 const engine=new SceanEngine({store:new DurableStore({root}),model,memory:new Memory(),directorWorldbookLookup:true,allowIndependentStatRequestOnSameModel:true});
 const seed=structuredClone(snapshot);if(!seeds)delete seed.characterCognitionSeeds;
 const run=await engine.createRun({snapshot:seed,runId:'fiction-cognition-local',chapterAutoEnabled});
 return {engine,run,seen,leases,settlements,traces,turn:(id='test-action',options={})=>engine.turn({runId:run.runId,requestId:id,input:'I ask the guide if we should wait here.',...options})};
}
const has=(input,needle)=>JSON.stringify(input).includes(needle);

test('consultation makes native read-only recalls, preserves public advice and format repair, and never writes workspace',async t=>{
 const f=await fixture(t,{character(input,n){
  if(n===1)return tool('cross-id','recall_character_memory',{query:'BETA_EXCLUSIVE_ANCHOR',characterId:'beta'});
  if(n===2)return tool('own','recall_character_memory',{query:'ALPHA_NEEDLE'});
  if(n===3)return tool('query-other','recall_character_memory',{query:'BETA_EXCLUSIVE_ANCHOR'});
  if(n===4)return pack(reply('alpha')+']');
  return pack(reply('alpha'));
 }});
 const result=await f.turn(),actor=f.seen.filter(x=>x.stage==='character');
 assert.equal(actor.length,5);assert.deepEqual(actor.map(x=>x.tools??[]),[[CHARACTER_RECALL_NAME],[CHARACTER_RECALL_NAME],[CHARACTER_RECALL_NAME],[],[]]);
 assert(has(actor[0],'ALPHA_IDENTITY_SECRET'));assert(has(actor[0],'ALPHA_SELF_DESCRIPTION'));
 assert(has(actor[0],'PUBLIC_WORLD_TEXT'));assert(!has(actor[0],'ACTOR_EXCLUDED'));
 assert(actor.every(x=>!has(x,'BETA_IDENTITY_SECRET')&&!has(x,'BETA_SELF_DESCRIPTION')&&!has(x,'PRIVATE_BOOK_TEXT')));
 assert.equal(actor[1].input.recallConversation[0].items[0].status,'invalid_request');
 assert(has(actor[2].input.recallConversation[1].items[0].result,'ALPHA_NEEDLE'));
 assert.equal(actor[3].input.recallConversation[2].items[0].result.items.length,0);
 assert.equal(actor[4].input.correction.error.code,'CHARACTER_ADVICE_JSON');
 assert.deepEqual(actor[3].input.recallConversation,actor[4].input.recallConversation);
 assert(f.seen.filter(x=>x.stage!=='character').every(x=>!has(x,'ALPHA_IDENTITY_SECRET')&&!has(x,'RAW_WITHHELD')&&!has(x,'RAW_INTERNAL')&&!has(x,'ALPHA_NEEDLE')));
 assert(f.traces.filter(x=>x.stage==='character').every(x=>x.characterWorkKind==='consultation'));
 assert.equal(f.leases.length,f.settlements.length);
 assert.equal(result.trace.tools[0].consultation.recallCalls,3);
 assert.equal(result.trace.tools[0].consultation.formatCorrections,1);
 const after=await f.engine.store.read(f.run.runId);
 assert.deepEqual(after.characterWorkspaces,f.run.characterWorkspaces);
 const visible=publicInspection(await f.engine.inspect(f.run.runId));
 assert(!has(visible,'ALPHA_IDENTITY_SECRET'));assert(!has(visible,'ALPHA_NEEDLE'));
});

test('ordinary turn has no forced consult; configured old packet stays without Recall but uses recipient ACL',async t=>{
 const ordinary=await fixture(t,{needsConsult:false});await ordinary.turn();assert(!ordinary.seen.some(x=>x.stage==='character'));
 const old=await fixture(t,{seeds:false});await old.turn();const [actor]=old.seen.filter(x=>x.stage==='character');
 assert(actor);assert.equal(actor.tools,undefined);assert.equal(actor.input.characterWorkspace,undefined);
 assert(has(actor,'PUBLIC_WORLD_TEXT'));assert(!has(actor,'ACTOR_EXCLUDED'));
});

test('an active V1 chapter blocks new turns before SDK admission but keeps canonical receipt replay',async t=>{
 const f=await fixture(t,{needsConsult:false,chapterAutoEnabled:true});
 assert.deepEqual(f.run.chapterSettlement,{schemaVersion:1,active:null,last:null});
 const first=await f.turn(),leased=f.leases.length;
 await beginSettlement(f.engine.store,f.run.runId,{candidate:{startTurn:1,endTurn:1}});
 await assert.rejects(f.turn('blocked-next-action'),{code:'CHAPTER_SETTLEMENT_REQUIRED'});
 assert.equal(f.leases.length,leased);
 assert.equal((await f.turn()).commitId,first.commitId);
 assert.equal(f.leases.length,leased);
});

test('native continuation reuses the saved private tool decision across a failed consultation dispatch',async t=>{
 const f=await fixture(t,{character(input,n){
  if(n===1)return tool('first-private','recall_character_memory',{query:'ALPHA_NEEDLE'});
  if(n===2)return {error:'SERVER'};
  assert(has(input.recallConversation,'ALPHA_NEEDLE'));return pack(reply('alpha'));
 }});
 await assert.rejects(f.turn(),{code:'SERVER'});
 assert.equal((await f.engine.store.read(f.run.runId)).turns.length,0);
 const [failed]=await f.engine.store.readAttempts(f.run.runId);
 assert.equal(stageFailure(failed).canStageResume,true);
 const result=await f.turn('test-action',{stageAttemptId:failed.attemptId});
 assert(result.commitId);assert.equal(f.seen.filter(x=>x.stage==='character').length,3);
 assert.equal((await f.engine.store.read(f.run.runId)).turns.length,1);
});

test('Character native tool wire admits only the explicitly registered Recall tool',async()=>{
 const llm={async resolveModelInfo(){return {defaultMaxTokens:4096};},async *stream(){
   yield {type:'block-end',index:0,block:{type:'tool-call',id:'bad',name:'write_character_memory',arguments:'{}'}};
   yield {type:'finish',reason:{kind:'tool-calls'}};
 }};
 const model=createNativeModelPort({llm,selection:{provider:'fixture',model:'m'},usageLedger:{reserve:async()=>1,settle:async()=>{}}});
 await assert.rejects(model.generate({stage:'character',system:'x',input:{character:{id:'alpha'}},tools:[{type:'function',function:{name:'write_character_memory',parameters:{type:'object',properties:{}}}}]}),{code:'UNEXPECTED_TOOL'});
});

test('Recall input and result bounds are conservative and failures stay owner-local',()=>{
 assert.equal(parseCharacterRecallArgs({query:'q',entryId:'other'}),null);
 assert.equal(parseCharacterRecallArgs({query:'q',offset:0}),null);
 assert.equal(parseCharacterRecallArgs({query:'q',limit:999}),null);
 assert.equal(evaluateBoundedRecall({name:CHARACTER_RECALL_NAME,arguments:{query:'q'}},()=>{throw Error('raw private path');}).result.status,'unavailable');
 assert.equal(evaluateBoundedRecall({name:CHARACTER_RECALL_NAME,arguments:{query:'q'}},()=>({status:'ok',items:[{text:'字'.repeat(3200)}]}),4000).result.status,'capacity_limit');
});

test('budget never lets new owner fields into another model lane and rejects pathological owner packet explicitly',()=>{
 const privateObject={characterCognitionSeeds:['SECRET_SEED'],characterWorkspace:['SECRET_WS'],recallConversation:['SECRET_RECALL']};
 const result=budgetStage('director',{system:'x',input:{assembly:{sources:{card:{data:privateObject},worldbook:{entries:[]}}}}});
 assert(!has(result.prompt,'SECRET'));
 assert.throws(()=>budgetStage('character',{system:'x',input:{character:{id:'alpha'},characterWorkspace:{identity:'x'},worldbook:{entries:[{content:'大'.repeat(25_000)}]}}}),{code:'CHARACTER_CONTEXT_BUDGET'});
});
