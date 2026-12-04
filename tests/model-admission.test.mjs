import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {ModelAdmission} from '../adapters/model-admission.mjs';
import {configuredChapterPorts} from '../adapters/chapter-providers.mjs';
import {createNativeModelPort} from '../plugin/native-model.mjs';
const deferred = () => Promise.withResolvers();
const ok = async function* () {
  yield {type:'text-delta',index:0,text:'offline'};
  yield {type:'usage',usage:{providerCounts:{costUsd:0.003},totalTokens:4}};
  yield {type:'finish',reason:{kind:'stop'}};
};
const req = {stage:'writer',system:'synthetic',input:'one'};
const ledger = () => ({starts:[],ends:[],async reserve(r){this.starts.push(r);return r.requestId;},async settle(id,r){this.ends.push({id,...r});}});
test('queued world generation revalidates source before taking a budget or reserving usage',async()=>{
  const admission=new ModelAdmission({global:1}), held=deferred(), entered=deferred(),journal=ledger(), streams=[];
  const llm={resolveModelInfo:async()=>({defaultMaxTokens:100}),async *stream(o){streams.push(o);entered.resolve();await held.promise;yield* ok();}};
  const port=createNativeModelPort({llm,usageLedger:journal,admission,selection:{provider:'p',model:'m'},technicalRetries:1});
  const active=port.generate(req);await entered.promise;let valid=true,takes=0,before=0;
  const budget={resolveSelection:fn=>fn(),pinEffective(){},take(){takes++;}};
  const stale=port.generate({...req,stage:'forum_post',dispatchBudget:budget,beforeDispatch:()=>{before++;if(!valid)throw Object.assign(Error(),{code:'BACKGROUND_SOURCE_STALE'});}});
  await sleep(2);assert.equal(before,0);valid=false;held.resolve();
  await active;await assert.rejects(stale,{code:'BACKGROUND_SOURCE_STALE'});
  assert.equal(before,1);assert.equal(streams.length,1);assert.equal(journal.starts.length,1);assert.equal(journal.ends[0].actualCostUsd,0.003);assert.equal(takes,0);
});

test('native, HTTP rerank and embedding share one provider allocation; cancellation in queue writes no reservation',async()=>{
  const admission=new ModelAdmission({global:4,perProvider:1}), journal=ledger(), held=deferred(), entered=deferred();
  const llm={resolveModelInfo:async()=>({defaultMaxTokens:100}),async *stream(){entered.resolve();await held.promise;yield* ok();}};
  const native=createNativeModelPort({llm,usageLedger:journal,admission,selection:{provider:'openrouter',model:'first'}});
  const calls=[];const settings={runtime:async kind=>kind==='embedding'?{provider:'openrouter',model:'embedded',baseUrl:'https://offline.invalid',apiKey:'synthetic'}:
    {mode:'openrouter',provider:'',model:'ranked',baseUrl:'https://offline.invalid',apiKey:'synthetic'}};
  const ports=configuredChapterPorts({settings,nativeModel:native,usageLedger:journal,admission,fetchImpl:async url=>{
    calls.push(url);return {ok:true,json:async()=>({choices:[{message:{content:'[]'},finish_reason:'stop'}],usage:{cost:0.0001}})};
  }});
  const first=native.generate(req);await entered.promise;
  const cancel=new AbortController();
  const rerank=ports.rerankModel.generate({stage:'chapter_rerank',system:'test',input:[]});
  const embedding=ports.embed({texts:['synthetic'],signal:cancel.signal});await sleep(8);
  assert.equal(calls.length,0);assert.equal(journal.starts.length,1);cancel.abort();
  await assert.rejects(embedding);held.resolve();await Promise.all([first,rerank]);
  assert.equal(calls.length,1);assert.equal(journal.starts.length,2);assert.equal(journal.ends.length,2);
});

test('settle a test generation gate even if the usage journal fails to write',async()=>{
  const journal=ledger(),gates=ledger();journal.settle=async()=>{throw Error('disk failure');};
  const llm={resolveModelInfo:async()=>({defaultMaxTokens:100}),stream:ok};
  const port=createNativeModelPort({llm,usageLedger:journal,generationGate:gates,selection:{provider:'p',model:'m'},technicalRetries:1});
  await assert.rejects(port.generate(req),{code:'MODEL_JOURNAL_SETTLE_FAILED'});
  assert.equal(gates.starts.length,1);assert.equal(gates.ends.length,1);assert.equal(journal.starts.length,1);
});
