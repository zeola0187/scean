import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileFunction} from 'node:vm';

const source = await readFile(new URL('../isolated/web/stage-next.html', import.meta.url),'utf8');
function section(begin,end) {
  const a=source.indexOf(begin), b=source.indexOf(end,a);
  assert(a>=0 && b>a);
  return source.slice(a,b);
}
const controller = section('const PHASES = [','return {PHASES,phaseIndex,createOperations}');
const refresh = section('let reloadSerial =','const ops = createOperations({store,call,reload');
const setup = compileFunction(`let selectionEpoch=1;
${controller}
${refresh}
const operations=createOperations({store,call,reload,onRunUnavailable});
return {operations, select(){selectionEpoch++;operations.stop();}};`,
  ['store','call','onRunUnavailable','uuid','document','requestAnimationFrame','sleep']);

function fixture(options={}) {
  const calls=[], frames=[], published=[];
  let ordinal=0, reads=0, submission=null, unavailable=false;
  const initial={runId:'r1',version:1,head:'first',lifecycleRevision:0,snapshot:{hash:'snap'},lastTurn:{commitId:'first',input:'old'}};
  let state={runId:'r1',run:initial,turns:[initial.lastTurn],draft:'',op:null};
  const store={get:()=>state,set(patch){
    state=typeof patch==='function'?patch(state):{...state,...patch};
    published.push({runId:state.runId,head:state.run?.head,tail:state.turns.at(-1)?.commitId,phase:state.op?.phase});
  }};
  const view=()=>{
    const head=submission.kind==='rollback'?null:'next';
    return {...initial,version:2,head,lastTurn:head?{commitId:head,requestId:submission.requestId}:null,chapterSettlement:{blocked:!!options.blocked},...options.view};
  };
  const history=run=>({runId:run.runId,head:run.head,turns:run.lastTurn?[run.lastTurn]:[]});
  async function call(action,request) {
    calls.push({action,request});
    if(action==='runView')return submission?view():{...initial,...options.preflight};
    if(action==='draftSave')return {};
    if(action==='operationSubmit'){submission=request;return {operationId:request.operationId};}
    if(action==='operationStatus'){
      if(!request.operationId && options.adopt)return options.adopt;
      return {runId:initial.runId,operationId:submission.operationId,requestId:submission.requestId??null,status:'committed',canonical:{version:2,head:submission.kind==='rollback'?null:'next'},...options.receipt};
    }
    if(action==='historyPage'){
      reads++;
      if(reads<=Number(options.failReads??0))throw Object.assign(Error('history timeout'),{code:'CONNECTION_UNKNOWN'});
      return options.history?options.history(reads,history(view())):history(view());
    }
    if(action==='playerPins')return options.pins??{pins:[]};
    if(action==='playerRecap')return options.recap??{runId:'r1',head:view().head,snapshotHash:'snap',chapters:[]};
    throw Error('Unexpected RPC '+action);
  }
  const document={querySelector(selector){return selector==='#composer-input'?{disabled:!!state.op}:{};}};
  const {operations,select}=setup(store,call,()=>{unavailable=true;},()=>String(++ordinal),document,fn=>frames.push(fn),async()=>{});
  return {
    operations,store,calls,published,get reads(){return reads;},get unavailable(){return unavailable;},
    newSelection(){select();store.set({runId:'another',run:{...initial,runId:'another'},op:null,turns:[],pins:null,recapIndex:null});},
    paint(){for(const frame of frames.splice(0))frame();},
    count(action){return calls.filter(c=>c.action===action).length;},
  };
}
test('a single transient read error recovers automatically and the operation has one dispatch',async()=>{
  const f=fixture({failReads:1});
  await f.operations.send('act');
  assert.equal(f.store.get().op,null);assert.equal(f.store.get().turns.at(-1).commitId,'next');
  assert.equal(f.count('operationSubmit'),1);assert.equal(f.count('operationStatus'),1);
  assert.equal(f.count('progress'),0);assert.equal(f.reads,2);
});
test('persistent terminal failure exposes only read recovery, then reuses no model work',async()=>{
  const f=fixture({failReads:2});
  await f.operations.send('act');
  assert.equal(f.store.get().op.phase,'committed_read');assert.equal(f.store.get().op.checking,false);
  await f.operations.retry();await f.operations.send('more');f.operations.dismiss();
  assert.equal(f.store.get().op.phase,'committed_read');
  await f.operations.recheck();
  assert.equal(f.reads,3);assert.equal(f.count('operationSubmit'),1);assert.equal(f.store.get().op,null);
});
test('slow optional pins and recap do not block a committed head and cannot populate another selection',async()=>{
  const pins=Promise.withResolvers(),recap=Promise.withResolvers();
  const f=fixture({pins:pins.promise,recap:recap.promise});
  await f.operations.send('act');assert.equal(f.store.get().op,null);assert.equal(f.store.get().run.head,'next');
  f.newSelection();pins.resolve({pins:[{id:'private-old-selection'}]});recap.resolve({runId:'r1',head:'next',snapshotHash:'snap'});
  await new Promise(setImmediate);assert.equal(f.store.get().pins,null);assert.equal(f.store.get().recapIndex,null);
});
test('delayed authoritative history cannot overwrite another selection',async()=>{
  const start=Promise.withResolvers(),delay=Promise.withResolvers();
  const f=fixture({async history(_,page){start.resolve();await delay.promise;return page;}});
  const operation=f.operations.send('act');await start.promise;f.newSelection();delay.resolve();await operation;
  assert.equal(f.store.get().runId,'another');assert.deepEqual(f.store.get().turns,[]);assert.equal(f.count('playerPins'),0);
});
test('pending required chapter permits drafting, withholds next submit and send-ready metric',async()=>{
  const f=fixture({blocked:true});await f.operations.send('act');f.paint();
  assert.equal(f.store.get().op,null);assert.equal(typeof f.store.get().lastTurnPerformance.draftReadyAt,'number');
  assert.equal(f.store.get().lastTurnPerformance.safeInputAt,null);
  await f.operations.send('next draft');assert.equal(f.count('operationSubmit'),1);
});
test('chapter becoming required between typing and submit preserves the draft without submitting',async()=>{
  const f=fixture({preflight:{chapterSettlement:{blocked:true}}});
  await f.operations.send('action typed before chapter');
  assert.equal(f.count('operationSubmit'),0);assert.equal(f.store.get().draft,'action typed before chapter');
  assert.equal(f.store.get().op,null);assert.equal(f.store.get().run.chapterSettlement.blocked,true);
});
test('different-run page, mismatched head, and a pair older than the receipt are rejected',async()=>{
  for(const opts of [{history:(_,page)=>({...page,runId:'another'})},{history:(_,page)=>({...page,head:'other'})},{view:{version:1}}]){
    const f=fixture(opts);await f.operations.send('act');assert.equal(f.store.get().op.phase,'committed_read');
    assert.equal(f.store.get().run.head,'first');assert.equal(f.count('playerRecap'),0);assert.equal(f.reads,2);
  }
});
test('rollback and regenerate read back only the current branch; a superseding commit stays current',async()=>{
  for(const kind of ['rollback','regenerate']){
    const f=fixture({failReads:2});
    if(kind==='rollback')await f.operations.rollback();else await f.operations.regenerate('guidance','first');
    assert.equal(f.store.get().op.phase,'committed_read');assert.deepEqual(f.store.get().turns,[]);
    await f.operations.recheck();assert.equal(f.store.get().op,null);
    assert.equal(f.store.get().run.head,kind==='rollback'?null:'next');assert.equal(f.count('operationSubmit'),1);
  }
  const f=fixture({view:{version:3,head:'replacement',lastTurn:{commitId:'replacement',requestId:'newer'}}});
  await f.operations.send('act');assert.equal(f.store.get().run.head,'replacement');
  assert.equal(f.store.get().highlight,null);assert.equal(f.store.get().turns.at(-1).commitId,'replacement');
});
test('a recycled run or mismatched receipt cannot acknowledge or publish this operation',async()=>{
  const recycled=fixture({view:{lifecycleRevision:1}});await recycled.operations.send('act');assert.equal(recycled.unavailable,true);
  assert.equal(recycled.store.get().run.head,'first');
  for(const key of ['operationId','requestId','runId']){
    const f=fixture({receipt:{[key]:'wrong'}});await f.operations.send('act');
    assert.equal(f.store.get().op.phase,'unknown');assert.equal(f.reads,0);
  }
});
test('a late adoption after returning to the same run cannot reinstate its old operation',async()=>{
  const waiting=Promise.withResolvers(),f=fixture({adopt:waiting.promise});
  const late=f.operations.adopt('r1');
  f.newSelection();f.store.set({runId:'r1',run:{...f.store.get().run,runId:'r1'}});
  waiting.resolve({runId:'r1',operationId:'old-op',requestId:'old-request',kind:'turn',status:'running'});
  await late;assert.equal(f.store.get().op,null);assert.equal(f.count('operationStatus'),1);
});
test('request committed by a later owner does not rewrite the outcome of this particular attempt',async()=>{
  const f=fixture({receipt:{status:'failed',failure:{code:'FAILED_BEFORE_RETRY'},requestOutcome:{status:'committed',operationId:'later-op'}}});
  await f.operations.send('first attempt');
  assert.equal(f.store.get().op.phase,'failed');assert.equal(f.store.get().op.failure.code,'FAILED_BEFORE_RETRY');
});
