import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempDisposable,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DurableStore} from '../adapters/store.mjs';
import {hash} from '../core/contracts.mjs';
import {SceanEngine} from '../core/engine.mjs';
import {saveModelSettings} from '../core/model-routing.mjs';
import {DEFAULT_STORY_TIME} from '../core/story-clock.mjs';

const title='Ferry ordinance';
const normallySelected='A visitor registers the parcel with the harbor clerk.';
const neverSelected='The mountain tunnel is patrolled before dawn.';
const tail='Exception: the last departure accepts a stamped paper ticket.';
const fullRule='On arrival, record the route in the tide ledger. '.repeat(120)+tail;
const body='旅人收好蓋了章的紙票，在渡口等候。';
const proposal=mark=>({time:{elapsedMinutes:2},stateChanges:[{
  scope:'world',category:'facts',key:'receipt_mark',operation:'set',value:mark
}]});
const reply=value=>({text:JSON.stringify(value)});
const snapshot={
  schemaVersion:1,cardId:'synthetic-quay',revision:1,card:{data:{name:'Synthetic quay'}},
  worldbook:{entries:[{id:'ferry',name:title,keys:[title],content:fullRule},{id:'harbor',name:'Harbor rule',constant:true,content:normallySelected},{id:'mountain',name:'Mountain rule',keys:['mountain'],content:neverSelected}]},
  preset:{},characters:[{id:'clerk',name:'Clerk',description:'Keeps the ferry ledger.'}],
  storyTimeDefinition:DEFAULT_STORY_TIME
};

for(const mode of ['legacy','optimized','shadow']) {
  test('native Director lookup through committed '+mode+' settlement preserves the normal rule and forwards the full referenced rule once',async t=>{
    const scratch=await mkdtempDisposable(join(tmpdir(),'scean-settlement-modes-'));
    t.after(()=>scratch.remove());
    const store=new DurableStore({root:scratch.path});
    const recorded=[];
    let releaseShadow;
    const gate=new Promise(resolve=>{releaseShadow=resolve;});
    t.after(releaseShadow);
    let reference;
    const model={async generate(request) {
      const {stage,input}=request;
      if(stage==='director') {
        if(!input.conversation.length) return {text:'',toolCalls:[{id:'ferry-book',name:'lookup_worldbook',arguments:{action:'search',query:title,readTop:true}}]};
        reference=JSON.parse(input.conversation.at(-1).result.text);
        assert.equal(reference.status,'reference');
        assert(!reference.content.includes(tail));assert.equal(reference.truncated,true);assert.equal(reference.nextOffset,4000);
        return reply({sceneIntent:'Let the traveler decide whether to board.',worldbookSourceRefs:['tool:ferry-book']});
      }
      if(stage==='writer') {
        const seen=input.directorHandoff.evidence.find(e=>e.kind==='worldbook_reference');
        assert.equal(seen.reference.ref,reference.ref);
        assert.equal(seen.reference.content,fullRule);assert.equal(seen.reference.contentHash,hash(fullRule));assert.equal(seen.reference.excerpt,undefined);
        assert(JSON.stringify(input).includes(tail));assert(input.context.sources.worldbook.entries.some(row=>row.content===normallySelected));assert(!JSON.stringify(input).includes(neverSelected));
        return reply({finalBody:body,dialogue:[]});
      }
      assert.equal(stage,'post_stat');
      const isShadow=request.context.requestId.endsWith('-shadow');
      recorded.push({isShadow,input:structuredClone(input)});
      if(isShadow) await gate;
      return reply(proposal(isShadow?'shadow-proposal':'official-result'));
    }};
    const engine=new SceanEngine({store,model,directorWorldbookLookup:true,memory:{async retrieve(){return {records:[]};}}});
    const runId='settlement-'+mode;
    await engine.createRun({runId,snapshot});
    await saveModelSettings(store,{scope:runId,roles:{},expectedRevision:0,operationId:'select-mode',settlementMode:mode});
    await engine.turn({runId,requestId:'read-ordinance',input:'我拿著紙票在碼頭等候。'});

    const committed=await store.read(runId);
    assert.equal(committed.turns.length,1);
    assert.equal(committed.turns[0].body,body);
    assert.equal(committed.state.world.facts.receipt_mark,'official-result');
    if(mode==='shadow') {
      const pending=engine.shadowSettlement.pending;
      assert(pending,'A separate shadow dispatch must actually be pending');
      releaseShadow();
      await pending;
      assert.deepEqual(await store.read(runId),committed);
    }

    const [attempt]=await store.readAttempts(runId);
    assert.equal(attempt.settlementMode,mode);
    const lookup=attempt.assemblyDiagnostics.worldbookLookup;
    assert.equal(lookup.searches,1);assert.equal(lookup.references,1);assert.equal(lookup.truncatedPages,1);
    assert(!JSON.stringify(lookup).includes(title));
    const pinned=attempt.bodyCheckpoint.applicableWorldRules;
    assert.equal(pinned.length,1);
    assert.equal(pinned[0].ref,reference.ref);
    assert.equal(pinned[0].content,fullRule);
    assert.equal(pinned[0].contentHash,hash(fullRule));
    assert.deepEqual(recorded.map(r=>r.isShadow),mode==='shadow'?[false,true]:[false]);
    for(const packet of recorded) {
      assert.equal(packet.input.finalBody,body);
      assert.deepEqual(packet.input.applicableWorldRules,pinned);
      assert(packet.input.worldRules.worldbook.entries.some(row=>row.content===normallySelected));
      assert(!packet.input.applicableWorldRules.some(row=>row.content===normallySelected));
      assert(!JSON.stringify(packet.input).includes(neverSelected));
      assert.equal(JSON.stringify(packet.input).split(tail).length,2);
      assert.equal(Object.hasOwn(packet.input,'evidencePolicy'),mode==='optimized'||packet.isShadow);
    }
    if(mode==='shadow') {
      const audit=JSON.parse(await readFile(join(store.root,'shadow-settlement',runId,attempt.attemptId+'.json'),'utf8'));
      assert.equal(audit.status,'validated_candidate');
      assert.equal(audit.sameProposal,false);
      assert.equal(audit.candidate.stateChanges[0].value,'shadow-proposal');
      assert.equal(audit.bodyHash,hash(body));
    }
  });
}
