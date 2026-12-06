
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {SceanEngine} from '../core/engine.mjs';
import {DurableStore} from '../adapters/store.mjs';
import {DEFAULT_STORY_TIME} from '../core/story-clock.mjs';
import {stageFailure} from '../core/turn-resume.mjs';
import {encodeRunBundle,validateRunBundle} from '../core/save-bundle.mjs';
import {clone,hash} from '../core/contracts.mjs';

const text=await readFile(new URL('../runtime-skills/narrative-beats.v1.txt',import.meta.url),'utf8');
const sha='0c608cd23980578abf54e32f158aadf5bcc3a44daf2139705fde5ab160f18ef2';
const snapshot={schemaVersion:1,cardId:'post-synthetic',revision:1,card:{data:{name:'Synthetic world',description:'A public shipping warehouse.'}},worldbook:{entries:[]},preset:{instructions:'Use a calm voice.'},characters:[{id:'a',name:'Synthetic actor',description:'Public test observer.'}],storyTimeDefinition:{...clone(DEFAULT_STORY_TIME),initial:{dayOrdinal:1,precision:'minute',minuteOfDay:600}}};
const prose='The player hands over the item and waits in the harbor.';
const stat={text:JSON.stringify({time:{elapsedMinutes:20},stateChanges:[]})};
const envelope=(finalBody=prose)=>({text:JSON.stringify({finalBody,dialogue:[]})});
const transportError=()=>Object.assign(Error('Synthetic failure'),{code:'MODEL_TRANSPORT_ERROR'});
const respond=a=>a.stage==='director'?{text:a.input.handoffContract?JSON.stringify({sceneIntent:'Continue the requested action.'}):'Continue the requested action.'}:a.stage==='post_stat'?stat:a.stage==='writer'?envelope():a.stage==='draft'||a.stage==='prose'?{text:prose}:assert.fail(a.stage);
const config=(rev,selection='off')=>({runId:'method-run',selection,expectedRevision:rev,operationId:'method-'+(rev+1),...(selection==='library'?{methodId:'builtin-narrative-beats',methodVersion:1,methodHash:sha}:{})});
async function fixture(t,{fn=respond,Engine=SceanEngine,mode='single_writer',describe}={}){
 const root=await mkdtemp(join(tmpdir(),'scean-method-runtime-'));t.after(()=>rm(root,{recursive:true,force:true,maxRetries:4}));
 const store=new DurableStore({root}),calls=[];
 const model={timeoutMs:2000,...(describe?{describe}:{}),async generate(a){calls.push({stage:a.stage,system:a.system,input:clone(a.input)});return fn(a);}};
 const makeEngine=()=>new Engine({store,model,memory:{retrieve:async()=>({records:[]})},unconfiguredWritingMode:mode});
 const engine=makeEngine();
 await engine.createRun({runId:'method-run',snapshot});
 const turn=(extra={},target=engine)=>target.turn({runId:'method-run',input:'Hand over the item and enter the harbor.',requestId:'req-1',...extra});
 return {store,calls,engine,makeEngine,turn,set:(r,s)=>engine.updateWritingMethod(config(r,s))};
}
const wire=o=>Buffer.from(JSON.stringify(o),'utf8');
test('frozen method asset is byte-exact; enabled adds only suffix; Off byte-matches prior runtime when supplied',async t=>{
 assert.equal(Buffer.byteLength(text),1061);assert.equal([...text].length,357);
 assert.equal(createHash('sha256').update(text,'utf8').digest('hex'),sha);
 const off=await fixture(t),on=await fixture(t);
 await on.set(0,'library');
 await off.turn();const result=await on.turn();
 assert.deepEqual(off.calls.map(c=>c.stage),['director','writer','post_stat']);
 assert.deepEqual(on.calls.map(c=>c.stage),off.calls.map(c=>c.stage));
 assert.deepEqual(wire(on.calls[0]),wire(off.calls[0]));
 assert.deepEqual(wire(on.calls[2]),wire(off.calls[2]));
 assert.equal(on.calls[1].system,off.calls[1].system+text);
 assert.deepEqual(wire(on.calls[1].input),wire(off.calls[1].input));
 const at=(await on.store.readAttempts('method-run'))[0];
 assert.equal(at.stages.find(s=>s.stage==='writer').prompt.system,on.calls[1].system);
 assert.equal(at.writingMethod.method.text,text);
 assert.equal(result.trace.writingMethod.method.sha256,sha);
 assert.equal(result.trace.writingMethod.method.text,undefined);
 if(process.env.SCEAN_PUBLIC_BASELINE){
  const {SceanEngine:Engine}=await import(pathToFileURL(join(process.env.SCEAN_PUBLIC_BASELINE,'core/engine.mjs')));
  const old=await fixture(t,{Engine});await old.turn();
  assert.deepEqual(wire(old.calls),wire(off.calls));
  const prior=(await old.store.readAttempts('method-run'))[0], current=(await off.store.readAttempts('method-run'))[0];
  assert.equal(prior.stageCheckpoint.basis,current.stageCheckpoint.basis);
  assert.deepEqual(prior.bodyCheckpoint.pins,current.bodyCheckpoint.pins);
 }
});
test('checkpoint resume keeps exact method, also keeps Off on pre-feature-style attempt',async t=>{
 for(const enabled of [true,false]){
  let rejected=true;
  const f=await fixture(t,{fn:a=>{if(a.stage==='writer'&&rejected)throw transportError();return respond(a);}});
  if(enabled)await f.set(0,'library');
  await assert.rejects(f.turn(),{code:'MODEL_TRANSPORT_ERROR'});
  const first=(await f.store.readAttempts('method-run'))[0];
  assert.equal(stageFailure(first).canStageResume,true);
  await f.set(enabled?1:0,enabled?'off':'library');
  rejected=false;
  const r=await f.turn({stageAttemptId:first.attemptId,stageRecoveryAction:'retry'},f.makeEngine());
  assert.equal(r.body,prose);
  assert.equal(f.calls.filter(c=>c.stage==='director').length,1);
  const ws=f.calls.filter(c=>c.stage==='writer');
  assert(ws.length>=2);
  assert(ws.every(x=>x.system===ws[0].system));
  assert.equal(ws[0].system.endsWith(text),enabled);
 }
});
test('settlement resumes frozen body after method changed, does not call Writer again',async t=>{
 let fail=true;
 const f=await fixture(t,{fn:a=>{if(a.stage==='post_stat'&&fail)throw transportError();return respond(a);}});
 await f.set(0,'library');
 await assert.rejects(f.turn(),{code:'MODEL_TRANSPORT_ERROR'});
 const attempt=(await f.store.readAttempts('method-run'))[0];assert(attempt.bodyCheckpoint.pins.writingMethodHash);
 await f.set(1,'off');fail=false;
 const r=await f.turn({resumeAttemptId:attempt.attemptId},f.makeEngine());
 assert.equal(r.body,prose);
 assert.deepEqual(f.calls.map(c=>c.stage),['director','writer','post_stat','post_stat']);
 assert.equal(r.trace.writingMethod.method.sha256,sha);
});
test('only literal priorDraft rewrap is exempt; actual regeneration after broken envelope retains pin',async t=>{
 for(const exact of [true,false]){
  const f=await fixture(t,{fn:a=>a.stage==='writer'&&!a.input.outputContract.transportRecovery?{text:exact?prose:'{"finalBody":'}:respond(a)});
  await f.set(0,'library');await f.turn();
  const [initial,retry]=f.calls.filter(a=>a.stage==='writer');
  assert(initial.system.endsWith(text));assert.equal(retry.system.endsWith(text),!exact);
  assert.equal(retry.input.outputContract.transportRecovery.priorDraft,exact?prose:undefined);
 }
});
test('selected method is preserved but not dispatched by either old flow',async t=>{
 for(const mode of ['current','materials']){
  const f=await fixture(t,{mode:'current'});
  if(mode!=='current')await f.engine.updateWritingMode({runId:'method-run',mode,expectedRevision:0,operationId:'flow-change'});
  await f.set(0,'library');await f.turn();
  assert.deepEqual(f.calls.map(c=>c.stage),['director','draft','prose','post_stat']);
  assert(f.calls.every(c=>!c.system.includes(text)));
  assert.equal((await f.engine.writingMethod('method-run')).method.sha256,sha);
 }
});
test('versioned export roundtrips the full setting, no method library required; strict checks remain',async t=>{
 const f=await fixture(t);await f.set(0,'library');await f.turn();
 const run=await f.store.read('method-run'),config=await f.engine.writingMethod(run.runId);
 const packed=encodeRunBundle({...run,writingMethod:config});
 assert.equal(packed.schemaVersion,16);
 const decoded=validateRunBundle(packed);
 assert.equal(decoded.writingMethod.method.text,text);
 assert.equal(decoded.receipts['req-1'].result.trace.writingMethod.method.sha256,sha);
 const dir=await mkdtemp(join(tmpdir(),'scean-method-reimport-'));t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}));
 const store=new DurableStore({root:dir});await store.create(decoded);
 const engine=new SceanEngine({store,model:{async generate(){assert.fail('Unexpected model dispatch');}},memory:{retrieve:async()=>({records:[]})}});
 assert.deepEqual(await engine.writingMethod(run.runId),config);
 const bad=clone(packed);bad.run.writingMethod.method.text+=' ';bad.manifest.sha256=hash(bad.run);
 assert.throws(()=>validateRunBundle(bad));
 assert.throws(()=>validateRunBundle({...packed,schemaVersion:13}),{code:'SAVE_CAPABILITY_VERSION'});
 const absent=await fixture(t);await absent.turn();
 assert.equal(encodeRunBundle(await absent.store.read('method-run')).schemaVersion,13);
});
test('explicit regeneration takes current method and rollback leaves the selection unchanged',async t=>{
 const f=await fixture(t);await f.set(0,'library');await f.turn();
 const before=await f.store.read('method-run');await f.set(1,'off');
 await f.engine.regenerate({runId:'method-run',requestId:'regenerated',operationId:'regenerate-1',expectedVersion:before.version,expectedHead:before.head,confirmation:'regenerate-last-committed-turn'});
 assert.equal(f.calls.filter(c=>c.stage==='writer').at(-1).system.endsWith(text),false);
 await f.set(2,'library');
 const after=await f.store.read('method-run');
 await f.engine.rollback({runId:'method-run',operationId:'rollback-1',expectedVersion:after.version,expectedHead:after.head,confirmation:'rollback-last-committed-turn'});
 assert.equal((await f.engine.writingMethod('method-run')).method.sha256,sha);
});
