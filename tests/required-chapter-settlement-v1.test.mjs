import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempDisposable} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SceanHost} from '../plugin/host.mjs';
import {DurableStore} from '../adapters/store.mjs';
import {TemporalFixtureEngine as SceanEngine} from '../fixtures/temporal-fixture-engine.mjs';
import {recoverSettlement,beginSettlement,settlementStatus} from '../core/chapter-settlement.mjs';

const text=x=>({text:JSON.stringify(x),model:'scripted',usage:{inputTokens:100,outputTokens:10}});
const handoff={handoffVersion:1,sceneIntent:'Work normally.',knownFacts:[],effectiveConstraints:[],expressedCommitmentsOrRefusals:[],characterPositions:[],unknowns:[]};
const summary={title:'A crossing',summary:'A crossing was recorded.',keywords:[],characters:[],locations:[],plotThreads:[],emotionalTone:null};
const body='Two people continue quietly around the docks and exchange notes. '.repeat(1300);
const snapshot={schemaVersion:1,cardId:'cognition-settlement',revision:1,card:{name:'The crossing',description:'An isolated fixture.'},worldbook:{entries:[]},preset:{},characters:[
 {id:'alice',name:'Alice',description:'A careful keeper.'},{id:'bob',name:'Bob',description:'Looks for new paths.'}
]};
async function idle(f){for(let i=0;i<800;i++){if(!f.host.chapterBackground?.size&&!f.host.chapterRunning.size)return;await new Promise(resolve=>setTimeout(resolve,5));}assert.fail('chapter work did not become idle');}
async function fixture(t,{disabled=false,mode='analysis_failed',short=false}={}){
 const temp=await mkdtempDisposable(join(tmpdir(),'formal-cognition-a-'));
 const store=new DurableStore({root:join(temp.path,'store')}),calls=[],settings={failBob:true,failSummary:false,mode};
 const model={async describe(){return{capabilities:{contextWindow:250000,outputLimit:4096}};},async generate(a){
   calls.push([a.stage,a.context.characterWorkKind,a.input.character?.id??null]);
   switch(a.stage){
   case 'chapter_analysis':
     if(settings.mode==='analysis_failed')throw Object.assign(Error('isolated analysis failure'),{code:'SYNTHETIC_TEMPORARY'});
     return text({shouldCreateChapter:false,optimalEndTurn:null,suggestedTitle:null,keywords:[],characters:[],locations:[],plotThreads:[],emotionalTone:null,significantEvents:[]});
   case 'chapter_summary':if(settings.failSummary)throw Object.assign(Error('isolated summary failure'),{code:'SYNTHETIC_SUMMARY_FAILED'});return text(summary);
   case 'director':return text(handoff);
   case 'writer':return {text:short?'People cross the docks. '.repeat(20):body};
   case 'post_stat':return text({contractVersion:2,stateChanges:[],memories:[],playerHistory:[]});
   case 'character':
     if(a.input.character?.id==='bob'&&settings.failBob)throw new DOMException('private fixture timeout','TimeoutError');
     return text({status:'complete',entries:[{kind:'experience',text:'I remember the crossing.'}],selfDescription:null});
   default:assert.fail('Unexpected role '+a.stage);
   }
 }};
 const engine=new SceanEngine({store,model,postBody:false,memory:{async retrieve(){return{records:[]};}}});
 const hostRoot=join(temp.path,'host');
 const makeHost=()=>new SceanHost({engine,root:hostRoot,chapterModelsEnabled:!disabled}).init();
 const h=await makeHost(),{runId}=await h.createRun({snapshot});
 const f={temp,store,engine,host:h,runId,calls,settings,makeHost};
 t.after(async()=>{await f.host.close();await temp.remove();});
 return f;
}
const turn=(f,i)=>f.host.turn({runId:f.runId,requestId:'turn-'+i,input:'Continue around the dock.'});
const retry=(f,id)=>f.host.chapterSettlementRetry({runId:f.runId,operationId:id});

test('actual Host: analysis failure freezes a complete turn, failed actor persists, restart reuses summary and successful actor, and gates next turn',async t=>{
 const f=await fixture(t);await turn(f,1);await idle(f);
 const r=await f.store.read(f.runId),a=r.chapterSettlement.active;
 assert.equal(r.turns.length,1);assert.equal(a.status,'failed');assert.equal(a.failure,'MODEL_TIMEOUT');
 assert.equal(a.boundary.reason,'analysis_failed_complete_turn');assert.equal(a.boundary.endTurn,1);
 assert.equal(a.summary.status,'completed');assert.equal(a.characters.alice.status,'completed');
 assert.equal(a.characters.bob.status,'failed');assert(!r.characterWorkspaces?.alice);
 const publicView=await f.host.runView({runId:f.runId});assert.equal(publicView.chapterSettlement.blocked,true);
 assert(!JSON.stringify(publicView.chapterSettlement).includes('remember the crossing'));
 await assert.rejects(turn(f,2),{code:'CHAPTER_SETTLEMENT_REQUIRED'});
 assert.equal((await turn(f,1)).commitId,r.turns[0].commitId);
 await f.host.close();f.host=await f.makeHost();
 assert.equal((await f.host.chapterSettlementStatus({runId:f.runId})).status,'failed');
 const aliceCalls=f.calls.filter(c=>c[0]==='character'&&c[2]==='alice').length;
 const bobCalls=f.calls.filter(c=>c[0]==='character'&&c[2]==='bob').length;
 f.settings.failBob=false;
 await retry(f,'retry-1');await idle(f);
 const after=await f.store.read(f.runId);
 assert.equal(after.chapterSettlement.active,null);
 assert(after.characterWorkspaces.alice);assert(after.characterWorkspaces.bob);
 assert.equal(after.turns.length,1);
 assert.equal(f.calls.filter(c=>c[0]==='chapter_analysis').length,1);
 assert.equal(f.calls.filter(c=>c[0]==='chapter_summary').length,1);
 assert.equal(f.calls.filter(c=>c[0]==='character'&&c[2]==='alice').length,aliceCalls);
 assert(f.calls.filter(c=>c[0]==='character'&&c[2]==='bob').length>bobCalls);
 assert.equal((await retry(f,'retry-1')).status,'completed');
 assert(!JSON.stringify((await f.host.chapterSettlementStatus({runId:f.runId})).characters).includes('receiptHash'));
 await turn(f,2);await idle(f);
});

test('actual Host: valid no-endpoint can force complete-turn cut, and retry of failed summary preserves that boundary',async t=>{
 const f=await fixture(t,{mode:'no_endpoint'});f.settings.failSummary=true;f.settings.failBob=false;
 await turn(f,1);await idle(f);const before=await f.store.read(f.runId);
 assert.equal(before.chapterSettlement.active.boundary.reason,'no_endpoint_complete_turn');
 assert.equal(before.chapterSettlement.active.failure,'SYNTHETIC_SUMMARY_FAILED');
 assert.equal(before.narrative.chapters.length,0);
 await assert.rejects(turn(f,2),{code:'CHAPTER_SETTLEMENT_REQUIRED'});
 f.settings.failSummary=false;await retry(f,'summary-retry');await idle(f);
 const r=await f.store.read(f.runId);
 assert.equal(r.chapterSettlement.active,null);
 assert.equal(r.narrative.chapters[0].id,before.chapterSettlement.active.boundary.chapterId);
 assert.equal(f.calls.filter(c=>c[0]==='chapter_analysis').length,1);
 assert.equal(f.calls.filter(c=>c[0]==='chapter_summary').length,2);
});

test('unavailable required chapter models keep a durable blocking job rather than dropping it',async t=>{
 const f=await fixture(t,{disabled:true});
 await turn(f,1);await idle(f);const r=await f.store.read(f.runId);
 assert.equal(r.turns.length,1);assert.equal(settlementStatus(r).failure.code,'CHAPTER_MODELS_DISABLED');
 assert.equal(r.chapterSettlement.active.target.endTurn,1);
 assert(!f.calls.some(c=>c[0]==='chapter_analysis'));
 await assert.rejects(turn(f,2),{code:'CHAPTER_SETTLEMENT_REQUIRED'});
});

test('manual chapter close and summary rebuild go through the required settlement without rerunning already maintained actors',async t=>{
 const f=await fixture(t,{short:true});f.settings.failBob=false;
 await turn(f,1);await idle(f);let r=await f.store.read(f.runId);
 assert.equal(r.chapterSettlement.active,null);assert.equal(r.narrative.chapters.length,0);
 await f.host.chapterClose({runId:f.runId,operationId:'manual-1',title:'A crossing',expectedVersion:r.version,expectedHead:r.head});
 await idle(f);r=await f.store.read(f.runId);
 assert.equal(r.chapterSettlement.active,null);assert.equal(r.narrative.chapters.length,1);assert.equal(r.narrative.chapterSummaries.length,1);
 const count=f.calls.filter(c=>c[0]==='character').length;
 assert(count>0);
 const chapterId=r.narrative.chapters[0].id;
 await f.host.chapterStart('chapterSummarize',{runId:f.runId,operationId:'manual-rebuild-1',chapterId,expectedVersion:r.version,expectedHead:r.head});
 await idle(f);r=await f.store.read(f.runId);
 assert.equal(r.chapterSettlement.active,null);assert.equal(r.narrative.chapterSummaries.length,2);
 assert.equal(f.calls.filter(c=>c[0]==='character').length,count);
 assert.equal(f.calls.filter(c=>c[0]==='chapter_analysis').length,0);
});
test('reopening a persisted running settlement marks uncertain dispatch and does not call a model before explicit retry',async t=>{
 const f=await fixture(t,{short:true});f.settings.failBob=false;
 await turn(f,1);await idle(f);const r=await f.store.read(f.runId);
 await beginSettlement(f.store,f.runId,{candidate:{startTurn:1,endTurn:1},mode:'manual',title:'Interrupted'});
 await f.store.withRunLock(f.runId,async()=>{
  const current=await f.store.read(f.runId),next=structuredClone(current),a=next.chapterSettlement.active;
  a.status='running';a.summary.status='running';a.summary.operationId='fixture-inflight';a.summary.attempts=1;
  a.summary.dispatches=[{id:'fixture-dispatch',stage:'chapter_summary',status:'running',startedAt:new Date().toISOString()}];
  next.version++;await f.store.commit(f.runId,current.version,next);
 });
 const before=f.calls.length;
 await f.host.close();f.host=await f.makeHost();await idle(f);
 const stale=await f.store.read(f.runId);
 assert.equal(stale.chapterSettlement.active.status,'interrupted');
 assert.equal(f.host.chapterAutoRetries.has(f.runId),false);
 assert.equal((await f.host.chapterSettlementStatus({runId:f.runId})).automation.willAutoRetry,false);
 assert.equal(stale.chapterSettlement.active.summary.dispatches[0].code,'CHAPTER_DISPATCH_OUTCOME_UNKNOWN');
 assert.equal(f.calls.length,before);
 await assert.rejects(turn(f,2),{code:'CHAPTER_SETTLEMENT_REQUIRED'});
 await retry(f,'recover-interrupted');await idle(f);
 assert.equal((await f.store.read(f.runId)).chapterSettlement.active,null);
});

test('rollback while blocked retires its cognitive source and does not revive staged work',async t=>{
 const f=await fixture(t);
 await turn(f,1);await idle(f);
 const before=await f.store.read(f.runId);assert.equal(before.chapterSettlement.active.status,'failed');
 const result=await f.host.historyMutation('rollback',{runId:f.runId,operationId:'retire-settlement',expectedVersion:before.version,expectedHead:before.head,confirmation:'rollback-last-committed-turn'});
 assert.equal(result.status,'committed');
 const after=await f.store.read(f.runId);
 assert.equal(after.chapterSettlement.active,null);assert.equal(after.turns.length,0);
 assert(!after.characterWorkspaces?.alice);
 f.settings.failBob=false;
 await turn(f,2);await idle(f);
 assert.equal((await f.host.chapterSettlementStatus({runId:f.runId})).status,'completed');
});
