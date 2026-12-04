import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {SceanHost} from '../plugin/host.mjs';
import {SceanEngine} from '../core/engine.mjs';
import {Memory} from '../core/memory.mjs';
import {DurableStore} from '../adapters/store.mjs';
import {resolveSyntheticCreate} from '../fixtures/synthetic-catalog.mjs';

async function fixture(fn){
  const dir=await fs.mkdtempDisposable(path.join(os.tmpdir(),'scean-observe-'));
  const store=new DurableStore({root:path.join(dir.path,'store')});
  const model={generate(){assert.fail('a chapter status read dispatched a model');}};
  const host=await new SceanHost({engine:new SceanEngine({store,model,memory:new Memory()}),root:path.join(dir.path,'host'),worldRoutineAutomatic:false}).init();
  const create=resolveSyntheticCreate({cardId:'synthetic-observatory',revisionId:'r1',openingId:'deck'});
  const scope={provider:'@local/dsh-card-studio-scean-test',cardId:create.snapshot.cardId,authoringSessionId:'session',generation:1};
  create.snapshot.source={provider:scope.provider,card:{id:scope.cardId,revision:create.snapshot.revision}};
  try{
    const {runId}=await host.createRun(create);
    const auth={requireCardScope:true,resolveCardScope:async()=>scope,principal:'reader'};
    const request=(observe,authority=auth,signal)=>host.request({action:'chapterSettlementStatus',runId,cardScope:scope,...(observe?{observeOwner:true}:{})},signal,authority);
    const deferred=Promise.withResolvers();
    const owner={requiredSettlement:true,controller:new AbortController(),promise:deferred.promise};
    host.chapterRunning.set(runId,owner);
    try{await fn({host,request,runId,scope,auth,deferred,owner});}
    finally{host.chapterRunning.delete(runId);deferred.resolve();}
  }finally{await host.close();await dir.remove();}
}
async function waitUntil(predicate){
  for(let i=0;i<1000;i++){if(predicate())return;await delay(2);}
  assert.fail('observation window was not created');
}
test('same-run readers share one window; normal reads and unrelated chapter jobs remain immediate',async()=>{
  await fixture(async({request,deferred,owner})=>{
    const noFlag=await request(false);assert(noFlag.ok);assert.equal(owner.readerWindow,undefined);
    owner.requiredSettlement=false;
    assert((await request(true)).ok);assert.equal(owner.readerWindow,undefined);
    owner.requiredSettlement=true;
    let completed=0;
    const first=request(true).then(r=>{completed++;return r;});
    await waitUntil(()=>owner.readerWindow);
    const shared=owner.readerWindow;
    const others=Array.from({length:6},()=>request(true).then(r=>{completed++;return r;}));
    assert((await request(false)).ok);assert.equal(completed,0);assert.equal(owner.readerWindow,shared);
    deferred.resolve();
    const responses=await Promise.all([first,...others]);assert.equal(responses.length,7);
    assert(responses.every(r=>r.ok&&r.value.status==='idle'));assert.equal(owner.readerWindowClosed,true);
  });
});
test('revoked card context cannot receive stale chapter state after completion',async()=>{
  await fixture(async({request,deferred,owner,scope,auth})=>{
    let selected=scope;
    const observe=request(true,{...auth,resolveCardScope:async()=>selected});
    await waitUntil(()=>owner.readerWindow);
    selected={...scope,cardId:'new-card',generation:2};
    deferred.resolve();const r=await observe;assert.equal(r.ok,false);assert.equal(r.error.code,'CARD_CONTEXT_CHANGED');assert.equal(r.value,undefined);
  });
});
test('cancelled reader promptly leaves while another reader and the actual chapter keep running',async()=>{
  await fixture(async({request,deferred,owner,auth})=>{
    const cancel=new AbortController(),first=request(true,auth,cancel.signal);
    await waitUntil(()=>owner.readerWindow);const second=request(true);
    cancel.abort();const r=await first;assert.equal(r.error.code,'CANCELLED');
    assert.equal(owner.controller.signal.aborted,false);assert.equal(owner.readerWindowClosed,undefined);
    deferred.resolve();assert((await second).ok);
  });
});
test('long chapter times out once and all later queries remain ordinary status reads',async()=>{
  await fixture(async({request,owner})=>{
    // The production observation timer is unref'ed. Keep this isolated test alive.
    const keepAlive=setTimeout(()=>{},7000);
    try{
      const r=await request(true);assert(r.ok);assert.equal(owner.readerWindowClosed,true);
      const finished=owner.readerWindow;assert((await request(true)).ok);assert.equal(owner.readerWindow,finished);
      assert.equal(owner.controller.signal.aborted,false);
    }finally{clearTimeout(keepAlive);}
  });
});
test('late chapter projection cannot unblock another selection or another run view',async()=>{
  const page=await fs.readFile(new URL('../isolated/web/stage-next.html',import.meta.url),'utf8');
  const section=page.slice(page.indexOf('  async refreshChapterSettlement('),page.indexOf('  recycleRun(row)'));
  for(const variation of ['closed','switched','same-run-newer']){
    const reply=Promise.withResolvers(),calls=[];
    let s={runId:'one',run:{runId:'one',chapterSettlement:{required:true,blocked:true,status:'running'}}},writes=0;
    const store={get:()=>s,set(){writes++;}};
    const {refresh,leave}=new Function('store','call',`let selectionEpoch=1;const actions={${section}};return {refresh:actions.refreshChapterSettlement,leave:()=>selectionEpoch++};`)(store,(action,payload)=>{calls.push({action,payload});return reply.promise;});
    const pending=refresh(true);assert.equal(calls[0].payload.observeOwner,true);
    if(variation==='same-run-newer')s={...s,run:{...s.run}};
    else {leave();s=variation==='closed'?{runId:null,run:null}:{runId:'two',run:{runId:'two'}};}
    reply.resolve({required:true,blocked:false,status:'completed'});await pending;assert.equal(writes,0);
  }
});
