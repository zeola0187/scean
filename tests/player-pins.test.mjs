import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempDisposable} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SceanHost} from '../plugin/host.mjs';
import {DurableStore} from '../adapters/store.mjs';
import {TemporalFixtureEngine as SceanEngine} from '../fixtures/temporal-fixture-engine.mjs';
import {MAX_PINS} from '../plugin/player-pins.mjs';

// 釘選: the player's choice. A thread pin follows later player-visible notes on the
// same world entry; it never reads world state, never reaches a model, and goes
// away with a rolled-back source.
const text=x=>({text:JSON.stringify(x),model:'scripted',usage:{inputTokens:100,outputTokens:10}});
const handoff={handoffVersion:1,sceneIntent:'Work normally.',knownFacts:[],effectiveConstraints:[],expressedCommitmentsOrRefusals:[],characterPositions:[],unknowns:[]};
const snapshot={schemaVersion:1,cardId:'pins',revision:1,card:{name:'Harbor',description:'Synthetic.'},worldbook:{entries:[]},preset:{},characters:[{id:'mei',name:'小梅',description:'Innkeeper.'}]};
async function fixture(t,posts){
 const temp=await mkdtempDisposable(join(tmpdir(),'pins-'));
 const store=new DurableStore({root:join(temp.path,'store')}),seen=[];let n=0;
 const model={async describe(){return{capabilities:{contextWindow:250000,outputLimit:4096}};},async generate(a){
  seen.push(JSON.stringify(a.input));
  switch(a.stage){case 'director':return text(handoff);case 'writer':return {text:'小梅點點頭，說會幫你問。'};
   case 'post_stat':return text(posts[Math.min(n++,posts.length-1)]);case 'character':return text({status:'complete',entries:[],selfDescription:null});default:assert.fail(a.stage);}}};
 const engine=new SceanEngine({store,model,postBody:false,memory:{async retrieve(){return{records:[]};}}});
 const host=await new SceanHost({engine,root:join(temp.path,'host')}).init();
 const {runId}=await host.createRun({snapshot});
 t.after(async()=>{await host.close();await temp.remove();});
 return {store,host,runId,seen};
}
const req=async(f,action,extra={})=>{const r=await f.host.request({action,runId:f.runId,...extra},undefined,{principal:'p',allowGlobalSettings:true});if(!r.ok)throw Object.assign(new Error(r.error?.code),{code:r.error?.code});return r.value;};
const post=(value,text,extra={})=>({contractVersion:2,stateChanges:[{scope:'world',category:'tasks',key:'mei_promise',operation:'set',value}],memories:[],...extra,playerView:[{kind:'promise',text,ref:{category:'tasks',key:'mei_promise'}},{kind:'knowledge',text:'酒館今晚很冷清。'}]});

test('a thread pin follows later notes about the same entry, a snapshot pin stays fixed, and models never see pins',async t=>{
 const f=await fixture(t,[post('ask','小梅答應這兩天幫你問順吉號。'),post('asked','小梅說她問過了，順吉號的船長不肯多談。')]);
 const r1=await f.host.turn({runId:f.runId,requestId:'t1',input:'拜託小梅幫我問。'});
 const thread=await req(f,'playerPinAdd',{commitId:r1.commitId,index:0});assert.equal(thread.pin.kind,'thread');
 const snap=await req(f,'playerPinAdd',{commitId:r1.commitId,index:1});assert.equal(snap.pin.kind,'snapshot');
 assert.equal((await req(f,'playerPinAdd',{commitId:r1.commitId,index:0})).created,false);
 await f.host.turn({runId:f.runId,requestId:'t2',input:'催小梅。'});
 const view=await req(f,'playerPins');
 const p=view.pins.find(x=>x.kind==='thread');
 assert.equal(p.text,'小梅說她問過了，順吉號的船長不肯多談。');assert.equal(p.updates,1);assert.equal(p.history.length,2);
 assert.equal(view.pins.find(x=>x.kind==='snapshot').text,'酒館今晚很冷清。');
 assert(!f.seen.some(s=>s.includes('pin-')),'pins never reach a model');
 const run=await f.store.read(f.runId);assert(!JSON.stringify(run).includes('pin-'),'pins are not story state');
});

test('a world change the player did not perceive does not move or remove the pin',async t=>{
 const silent={contractVersion:2,stateChanges:[{scope:'world',category:'tasks',key:'mei_promise',operation:'remove'}],memories:[]};
 const f=await fixture(t,[post('ask','小梅答應這兩天幫你問順吉號。'),silent]);
 const r1=await f.host.turn({runId:f.runId,requestId:'t1',input:'拜託小梅幫我問。'});
 await req(f,'playerPinAdd',{commitId:r1.commitId,index:0});
 await f.host.turn({runId:f.runId,requestId:'t2',input:'去碼頭。'});
 const v=await req(f,'playerPins');
 assert.equal(v.pins.length,1);assert.equal(v.pins[0].text,'小梅答應這兩天幫你問順吉號。');assert.equal(v.pins[0].ended,false);
});

test('rolling back the pinned section removes the pin and reports it once; the limit is explicit',async t=>{
 const f=await fixture(t,[post('ask','小梅答應這兩天幫你問順吉號。')]);
 const r1=await f.host.turn({runId:f.runId,requestId:'t1',input:'拜託小梅幫我問。'});
 const {pin}=await req(f,'playerPinAdd',{commitId:r1.commitId,index:0});
 const before=await f.store.read(f.runId);
 await f.host.historyMutation('rollback',{runId:f.runId,operationId:'rb',expectedVersion:before.version,expectedHead:before.head,confirmation:'rollback-last-committed-turn'});
 const v=await req(f,'playerPins');assert.equal(v.pins.length,0);assert.deepEqual(v.dropped.map(d=>d.id),[pin.id]);
 assert.equal((await req(f,'playerPinRemove',{pinId:pin.id})).removed,true);
 assert.equal(MAX_PINS,20);
 await assert.rejects(req(f,'playerPinAdd',{commitId:'nope',index:0}),{code:'PIN_SOURCE_NOT_FOUND'});
});

test('a retired pin does not shadow a newly visible incarnation of the same thread',async t=>{
 const f=await fixture(t,[post('before','First visible promise.'),post('after','New visible promise.')]);
 const turn=async id=>f.host.turn({runId:f.runId,requestId:id,input:'Ask.'});
 const a=await turn('first'); const old=await req(f,'playerPinAdd',{commitId:a.commitId,index:0});
 const before=await f.store.read(f.runId);
 await f.host.historyMutation('rollback',{runId:f.runId,operationId:'rb',expectedVersion:before.version,expectedHead:before.head,confirmation:'rollback-last-committed-turn'});
 const b=await turn('second'); const fresh=await req(f,'playerPinAdd',{commitId:b.commitId,index:0});
 assert.equal(fresh.created,true);assert.notEqual(fresh.pin.id,old.pin.id);
 const current=await req(f,'playerPins');assert.deepEqual(current.pins.map(p=>p.id),[fresh.pin.id]);
 assert.deepEqual(current.pins[0].history.map(row=>row.text),['New visible promise.']);
});
