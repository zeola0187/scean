import test from 'node:test';

import assert from 'node:assert/strict';
import { createNativeModelPort } from '../plugin/native-model.mjs';
import { outputLimits } from '../adapters/model.mjs';
const model={provider:'opencode-go',model:'glm-5.3-flash'};
test('compass limit is isolated while fallback still inherits ideas',()=>{
  assert.equal(outputLimits({stageMaxTokens:{ideas:4096}})('plot_compass'),4096);
  assert.equal(outputLimits({stageMaxTokens:{ideas:4096,plot_compass:16000}})('ideas'),4096);
  assert.equal(outputLimits({stageMaxTokens:{ideas:4096,plot_compass:16000}})('plot_compass'),16000);
  assert.throws(()=>outputLimits({stageMaxTokens:{typo:16000}}));
});
test('fresh and prepared dispatch use the same compass budget without switching model or mode',async()=>{
 const prepares=[], sent=[];
 const llm={stream(){throw Error("UNPREPARED")},resolveModelInfo:async()=>({defaultMaxTokens:8192}),async prepareCall(config){prepares.push(config.maxTokens);return {config,context:{contextWindow:1000000},async *stream(options){sent.push(options);yield {type:'text-delta',text:'{}',index:0};yield {type:'finish',reason:{kind:'stop'}};}};}};
 const routing={epoch:0,validate:async()=>{},currentRoute:async()=>({requested:model}),resolve:async()=>({requested:model})};
 const port=createNativeModelPort({llm,usageLedger:{reserve:async()=> "ledger",settle:async()=>{}},routing,selection:model,stageMaxTokens:{ideas:4096,plot_compass:16000}});
 const ctx={requestId:'compass-a',outputWorkKind:'plot_compass'};
 assert.equal((await port.describe({stage:'ideas',context:ctx})).capabilities.outputLimit,16000);
 await port.generate({stage:'ideas',system:'unchanged',input:{},context:ctx});
 await port.generate({stage:'ideas',system:'unchanged',input:{},context:{requestId:'compass-b',outputWorkKind:'plot_compass'}});
 await port.generate({stage:'ideas',system:'unchanged',input:{},context:{requestId:'ordinary-a'}});
 assert.deepEqual(prepares,[16000,16000,4096]); assert.deepEqual(sent.map(x=>x.maxTokens),[16000,16000,4096]);
 assert.ok(sent.every(x=>x.provider===model.provider&&x.model===model.model&&x.outputControl===undefined));
});
