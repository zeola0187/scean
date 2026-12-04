import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeModelPort} from '../plugin/native-model.mjs';
const provider='opencode-go',model='glm-5.3-flash';
const selection={provider,model};
const schema={type:'object',required:['finalBody','dialogue'],additionalProperties:false,properties:{finalBody:{type:'string'},dialogue:{type:'array',items:{type:'string'}}}};
function harness({supported=true,missingReceipt=false,tool=false}={}){
 const calls=[],plans=[],reservations=[];
 const usageLedger={reserve:async request=>{reservations.push(request);return 'ledger';},settle:async()=>{}};
 const llm={resolveModelInfo:async()=>({defaultMaxTokens:1000}),stream(){throw Error('UNPREPARED');},async prepareCall(config){
  const prepared={config,context:{contextWindow:100000},async *stream(opts){
    calls.push(opts);
    const receipt=opts.outputControl?{requestedMode:opts.outputControl.mode,effectiveMode:opts.outputControl.mode,projections:[],schemaHash:'synthetic',protocol:'openai-completions',endpoint:'https://opencode.ai/inference/go/openai/v1'}:undefined;
    if(tool){yield {type:'block-end',index:0,block:{type:'tool-call',id:'t1',name:'inspect',arguments:'{}'}};}
    else yield {type:'text-delta',index:0,text:'{"finalBody":"The clerk waited."}'};
    yield {type:'finish',reason:{kind:tool?'tool-calls':'stop'},...(!missingReceipt&&receipt?{outputControl:receipt}:{})};
  }};
  if(supported)Object.assign(prepared,{outputControlVersion:1,planOutputControl(options){plans.push(options);return {requestedMode:options.outputControl.mode,effectiveMode:options.outputControl.mode,projections:[]};}});
  return prepared;
 }};
 return {port:createNativeModelPort({llm,usageLedger,selection}),calls,plans,reservations};
}
const job=(mode,requestId='request-1')=>({stage:'writer',system:'unchanged',input:{outputContract:{schema}},context:{runId:'r-1',requestId,...(mode?{outputModes:{writer:mode}}:{})}});
test('stock existing prompt mode sends no format parameter to old DSH',async()=>{const h=harness({supported:false});const r=await h.port.generate(job());assert.equal(h.calls[0].outputControl,undefined);assert.equal(r.route.outputControl.effectiveMode,'prompt_only');assert.equal(h.plans.length,0);});
test('JSON and schema map without changing prompt; Writer optional views stay nonblocking',async()=>{const h=harness();const a=await h.port.generate(job('json_object'));const b=await h.port.generate(job('json_schema'));assert.equal(h.calls[0].messages[0].content[0].text,h.calls[1].messages[0].content[0].text);assert.equal(h.calls[0].outputControl.mode,'json_object');assert.equal(h.calls[1].outputControl.mode,'json_schema');assert.deepEqual(h.calls[1].outputControl.schema.schema.required,['finalBody']);assert.equal(a.route.outputControl.effectiveMode,'json_object');assert.equal(b.route.outputControl.coverage,'full');assert.equal(b.route.outputControl.localStructure.status,'valid');});
test('old SDK rejects explicit format before reservation, and missing wire evidence cannot commit',async()=>{const h=harness({supported:false});await assert.rejects(h.port.generate(job('json_schema')),e=>e.code==='OUTPUT_CONTROL_UNSUPPORTED');assert.equal(h.calls.length,0);assert.equal(h.reservations.length,0);const h2=harness({missingReceipt:true});await assert.rejects(h2.port.generate(job('json_schema')),e=>e.code==='OUTPUT_CONTROL_UNSUPPORTED');});
test('tool-only intermediate is accepted; same Go logical job has stable session, different job changes it',async()=>{const h=harness({tool:true});const ask=id=>({stage:'director',system:'tool',input:{handoffContract:{schema}},tools:[{name:'inspect',parameters:{type:'object'}}],context:{runId:'r-1',requestId:id,outputModes:{director:'json_schema'}}});const a=await h.port.generate(ask('first'));await h.port.generate(ask('first'));await h.port.generate(ask('second'));assert.equal(a.text,'');assert.equal(a.toolCalls.length,1);assert.equal(a.route.outputControl.localStructure.status,'tool_intermediate');assert.equal(h.calls[0].sessionId,h.calls[1].sessionId);assert.notEqual(h.calls[0].sessionId,h.calls[2].sessionId);});
