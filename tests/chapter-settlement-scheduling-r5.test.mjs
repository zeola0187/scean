import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempDisposable} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SceanHost} from '../plugin/host.mjs';
import {DurableStore} from '../adapters/store.mjs';
import {TemporalFixtureEngine as SceanEngine} from '../fixtures/temporal-fixture-engine.mjs';
import {normalizeChapterModelOutput,validateChapterPayload} from '../core/chapter-summary.mjs';

// R5: required chapter settlement must not stall silently when the Run or the
// Host is momentarily busy, and transient failures get bounded automatic retries.
const text=x=>({text:JSON.stringify(x),model:'scripted',usage:{inputTokens:100,outputTokens:10}});
const handoff={handoffVersion:1,sceneIntent:'Work normally.',knownFacts:[],effectiveConstraints:[],expressedCommitmentsOrRefusals:[],characterPositions:[],unknowns:[]};
const body='Two people continue quietly around the docks and exchange notes. '.repeat(1300);
const snapshot={schemaVersion:1,cardId:'r5-settlement',revision:1,card:{name:'The crossing',description:'An isolated fixture.'},worldbook:{entries:[]},preset:{},characters:[
 {id:'alice',name:'Alice',description:'A careful keeper.'},{id:'bob',name:'Bob',description:'Looks for new paths.'}]};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,ms=6000){const end=Date.now()+ms;while(Date.now()<end){if(await fn())return;await wait(10);}assert.fail('timed out: '+label);}
async function fixture(t,settings={}){
 const temp=await mkdtempDisposable(join(tmpdir(),'r5-settle-'));
 const store=new DurableStore({root:join(temp.path,'store')}),calls=[];
 const s={failBob:false,summaryOutput:null,...settings};
 const model={async describe(){return{capabilities:{contextWindow:250000,outputLimit:4096}};},async generate(a){
   calls.push(a.stage);
   switch(a.stage){
   case 'chapter_analysis':return text({shouldCreateChapter:false,optimalEndTurn:null,suggestedTitle:null,keywords:[],characters:[],locations:[],plotThreads:[],emotionalTone:null,significantEvents:[]});
   case 'chapter_summary':return text(s.summaryOutput??{title:'A crossing',summary:'A crossing was recorded.',keywords:[],characters:[],locations:[],plotThreads:[],emotionalTone:null});
   case 'director':return text(handoff);
   case 'writer':return {text:body};
   case 'post_stat':return text({contractVersion:2,stateChanges:[],memories:[],playerHistory:[]});
   case 'character':
     if(a.input.character?.id==='bob'&&s.failBob)throw new DOMException('private fixture timeout','TimeoutError');
     return text({status:'complete',entries:[{kind:'experience',text:'I remember the crossing.'}],selfDescription:null});
   default:assert.fail('Unexpected role '+a.stage);
   }
 }};
 const engine=new SceanEngine({store,model,postBody:false,memory:{async retrieve(){return{records:[]};}}});
 const host=await new SceanHost({engine,root:join(temp.path,'host'),chapterModelsEnabled:true}).init();
 host.chapterDeferDelayMs=15;host.chapterAutoRetryDelayMs=15;
 const {runId}=await host.createRun({snapshot});
 t.after(async()=>{await host.close();await temp.remove();});
 return {store,host,runId,calls,s};
}

test('normalization removes only exact duplicates, blank items, whitespace and undeclared keys, and reports each',()=>{
 const keys=['title','summary','keywords','characters','locations','plotThreads','emotionalTone'];
 const {value,notes}=normalizeChapterModelOutput({title:' 天台 ',summary:'s',keywords:['風','風',' 雨',''],characters:['A','a'],locations:[],plotThreads:[],emotionalTone:null,chapterNumber:3},keys);
 assert.deepEqual(value.keywords,['風','雨']);assert.deepEqual(value.characters,['A','a']);assert.equal(value.title,'天台');
 assert.deepEqual(notes,{droppedKeys:['chapterNumber'],dedupedFields:['keywords'],trimmed:true});
 // Persisted/strict validation is unchanged: normalization happens only on fresh model output.
 assert.throws(()=>validateChapterPayload({title:'T',summary:'s',keywords:['a','a'],characters:[],locations:[],plotThreads:[],emotionalTone:null}));
 // Normalization never rescues semantically invalid output.
 assert.throws(()=>validateChapterPayload({title:'T',summary:'',keywords:[],characters:[],locations:[],plotThreads:[],emotionalTone:null}));
 assert.throws(()=>validateChapterPayload({title:'T',summary:'x'.repeat(200000),keywords:[],characters:[],locations:[],plotThreads:[],emotionalTone:null}));
 assert.throws(()=>validateChapterPayload({title:'T',summary:'s',keywords:'a',characters:[],locations:[],plotThreads:[],emotionalTone:null}));
});

test('a model summary with duplicate keywords and an extra key settles, and the trace records what was normalized',async t=>{
 const f=await fixture(t,{summaryOutput:{title:'A crossing',summary:'A crossing was recorded.',keywords:['dock','dock'],characters:[],locations:[],plotThreads:[],emotionalTone:null,confidence:0.9}});
 await f.host.turn({runId:f.runId,requestId:'turn-1',input:'Continue.'});
 await until(async()=>!(await f.store.read(f.runId)).chapterSettlement.active&&!f.host.chapterRunning.size,'settled');
 const r=await f.store.read(f.runId),op=Object.values(r.narrative.operations).find(o=>o.kind==='chapter_auto');
 const stage=op.stages.find(s=>s.stage==='chapter_summary');
 assert.deepEqual(stage.normalization,{droppedKeys:['confidence'],dedupedFields:['keywords'],trimmed:false});
 assert.deepEqual(r.narrative.chapterSummaries.at(-1).keywords??stage.result.keywords,['dock']);
});

test('settlement that cannot start at Host capacity is queued and dispatched later without a reader retry',async t=>{
 const f=await fixture(t);const real=f.host.launchRequiredChapterSettlement.bind(f.host);let refusals=3;f.host.chapterDeferMax=1;
 f.host.launchRequiredChapterSettlement=(...a)=>refusals-->0?null:real(...a);
 await f.host.turn({runId:f.runId,requestId:'turn-1',input:'Continue.'});
 await until(async()=>(await f.host.chapterSettlementStatus({runId:f.runId})).automation?.queued||refusals<0,'queued');
 await until(async()=>!(await f.store.read(f.runId)).chapterSettlement.active&&!f.host.chapterRunning.size,'dispatched and settled');
 assert.equal(f.host.chapterSchedule.get(f.runId).reason,'deferred_dispatched');
 assert.equal(f.calls.filter(c=>c==='chapter_summary').length,1);
 await f.host.turn({runId:f.runId,requestId:'turn-2',input:'Continue.'});
});

test('pending settlement deferred while another Run mutation is active is dispatched once the Run is free, without taking the Run lock early',async t=>{
 const f=await fixture(t);const real=f.host.launchRequiredChapterSettlement.bind(f.host);let refuse=true;
 f.host.launchRequiredChapterSettlement=(...a)=>refuse?null:real(...a);
 await f.host.turn({runId:f.runId,requestId:'turn-1',input:'Continue.'});
 await until(()=>f.host.chapterDeferred.has(f.runId),'deferred');
 f.host.auxRunning.set(f.runId,{controller:new AbortController()});refuse=false;
 await wait(80);
 assert.equal((await f.store.read(f.runId)).chapterSettlement.active.status,'pending');
 assert(f.host.chapterDeferred.has(f.runId),'stays queued while busy');
 f.host.auxRunning.delete(f.runId);
 await until(async()=>!(await f.store.read(f.runId)).chapterSettlement.active&&!f.host.chapterRunning.size,'settled after the Run is free');
});

test('a busy Run with no pending settlement schedules nothing (no background lock contention)',async t=>{
 const f=await fixture(t);
 f.host.auxRunning.set(f.runId,{controller:new AbortController()});
 f.host.scheduleChapterAfterTurn(f.runId,null);
 await until(()=>f.host.chapterSchedule.get(f.runId)?.reason==='busy','marked busy');
 await wait(50);assert.equal(f.host.chapterDeferred.has(f.runId),false);
 f.host.auxRunning.delete(f.runId);
});

test('a transient actor failure is retried automatically a bounded number of times, then waits for the reader',async t=>{
 const f=await fixture(t,{failBob:true});
 await f.host.turn({runId:f.runId,requestId:'turn-1',input:'Continue.'});
 await until(async()=>{const a=(await f.store.read(f.runId)).chapterSettlement.active;return a?.status==='failed'&&a.retryIds.filter(id=>id.startsWith('auto-')).length===2&&!f.host.chapterRunning.size;},'two automatic retries',8000);
 await wait(80);
 const status=await f.host.chapterSettlementStatus({runId:f.runId});
 assert.equal(status.status,'failed');assert.equal(status.retryable,true);
 assert.equal(status.automation.willAutoRetry,false);assert.equal(status.automation.autoRetriesUsed,2);
 const active=(await f.store.read(f.runId)).chapterSettlement.active;
 assert.equal(active.retryIds.filter(id=>id.startsWith('auto-')).length,2);
 await assert.rejects(f.host.turn({runId:f.runId,requestId:'turn-2',input:'Continue.'}),{code:'CHAPTER_SETTLEMENT_REQUIRED'});
 f.s.failBob=false;
 await f.host.chapterSettlementRetry({runId:f.runId,operationId:'reader-retry'});
 await until(async()=>!(await f.store.read(f.runId)).chapterSettlement.active&&!f.host.chapterRunning.size,'reader retry settles');
});

test('a transient failure that clears is settled by the automatic retry alone',async t=>{
 const f=await fixture(t,{failBob:true});
 await f.host.turn({runId:f.runId,requestId:'turn-1',input:'Continue.'});
 await until(async()=>(await f.store.read(f.runId)).chapterSettlement.active?.status==='failed','first failure');
 f.s.failBob=false;
 await until(async()=>!(await f.store.read(f.runId)).chapterSettlement.active&&!f.host.chapterRunning.size,'auto retry settles');
 await f.host.turn({runId:f.runId,requestId:'turn-2',input:'Continue.'});
});

test('a settlement that became due while the turn was still finishing is created and run later without a reader action',async t=>{
 const f=await fixture(t);const real=f.host.scheduleChapterAfterTurn.bind(f.host);
 f.host.scheduleChapterAfterTurn=()=>{};
 await f.host.turn({runId:f.runId,requestId:'turn-1',input:'Continue.'});
 f.host.scheduleChapterAfterTurn=real;
 const before=await f.store.read(f.runId);
 assert.equal(before.chapterSettlement.active.status,'pending');
 await f.host.deferIfSettlementPending(f.runId);
 assert.equal(f.host.chapterDeferred.has(f.runId),true);
 await until(async()=>{const r=await f.store.read(f.runId);return r.chapterSettlement.last&&!r.chapterSettlement.active&&!f.host.chapterRunning.size;},'created and settled');
});

test('status polling re-queues a pending settlement that nothing is scheduling (watchdog)',async t=>{
 const f=await fixture(t);const real=f.host.launchRequiredChapterSettlement.bind(f.host),realSchedule=f.host.scheduleChapterAfterTurn.bind(f.host);
 f.host.scheduleChapterAfterTurn=()=>{};
 await f.host.turn({runId:f.runId,requestId:'turn-1',input:'Continue.'});
 f.host.scheduleChapterAfterTurn=realSchedule;
 assert.equal((await f.store.read(f.runId)).chapterSettlement.active.status,'pending');
 assert.equal(f.host.chapterDeferred.has(f.runId),false);
 const status=await f.host.chapterSettlementStatus({runId:f.runId});
 assert.equal(status.automation.queued,true);assert.equal(status.automation.lastSchedule,'watchdog_requeued');
 await until(async()=>!(await f.store.read(f.runId)).chapterSettlement.active&&!f.host.chapterRunning.size,'watchdog settled it');
 void real;
});

test('after a version race the persisted chapter is dispatched without a status poll or another turn',async t=>{
 const f=await fixture(t),schedule=f.host.scheduleChapterAfterTurn.bind(f.host);
 f.host.scheduleChapterAfterTurn=()=>{};await f.host.turn({runId:f.runId,requestId:'turn-1',input:'Continue.'});
 const ensure=f.host.ensureRequiredChapterSettlement.bind(f.host);let collide=true;
 f.host.ensureRequiredChapterSettlement=(...args)=>collide?(collide=false,Promise.reject(Object.assign(new Error('concurrent update'),{code:'VERSION_CONFLICT'}))):ensure(...args);
 schedule(f.runId,null);
 await until(async()=>(await f.store.read(f.runId)).chapterSettlement.last?.status==='completed','automatic reschedule after conflict');
 assert.equal(f.calls.filter(c=>c==='chapter_summary').length,1);
});

test('refused automatic retry does not spend paid retry slots or strand a failed settlement',async t=>{
 const f=await fixture(t,{failBob:true}),launch=f.host.launchRequiredChapterSettlement.bind(f.host);let refused=0;
 f.host.launchRequiredChapterSettlement=(id,o)=>{
  if(o?.retryId&&refused++<3){f.s.failBob=false;return null;}
  return launch(id,o);
 };
 await f.host.turn({runId:f.runId,requestId:'turn-1',input:'Continue.'});
 await until(async()=>(await f.store.read(f.runId)).chapterSettlement.last?.status==='completed','capacity returned');
 const last=(await f.store.read(f.runId)).chapterSettlement.last;
 assert.equal(last.retryIds.length,1);assert.equal(f.calls.filter(c=>c==='chapter_summary').length,1);
});

test('normalization cannot hide a wrong-typed list member or a substantive undeclared field',()=>{
 const base={title:'T',summary:'S',keywords:['3',3],locations:[],characters:[],plotThreads:[],emotionalTone:null};
 assert.throws(()=>validateChapterPayload(normalizeChapterModelOutput(base,Object.keys(base)).value));
 assert.throws(()=>normalizeChapterModelOutput({...base,extraWorldRule:'factual content'},Object.keys(base)));
});