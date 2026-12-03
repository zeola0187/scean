import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
import {SceanEngine} from '../core/engine.mjs';import {DurableStore} from '../adapters/store.mjs';import {clone,hash} from '../core/contracts.mjs';
import {DEFAULT_STORY_TIME} from '../core/story-clock.mjs';import {normalizePostBodyTime,parsePostBodyTransport,postBodyOutputContract,postBodySystems} from '../core/post-body-settlement.mjs';
import {encodeRunBundle,validateRunBundle} from '../core/save-bundle.mjs';import {validateTemporalRun} from '../core/state-operations.mjs';
import {writerHandoffContract,buildWriterHandoff} from '../core/writer-workflow.mjs';
import {SceanHost} from '../plugin/host.mjs';
import {decodeWriterDialogue} from '../core/dialogue.mjs';
import {postBodyEventCatalog} from '../core/state-operations.mjs';
import {SYSTEMS} from '../core/engine.mjs';
import {pathToFileURL} from 'node:url';
const snapshot=(extra={})=>({schemaVersion:1,cardId:'post-synthetic',revision:1,card:{data:{name:'Synthetic world',description:'Past established facts remain valid. A plan is not performed.'}},worldbook:{entries:[]},preset:{},characters:[{id:'a',name:'Synthetic actor',description:'A synthetic public observer with no secret history.',publicDescription:'A public test observer.'}],storyTimeDefinition:{...clone(DEFAULT_STORY_TIME),initial:{dayOrdinal:1,precision:'minute',minuteOfDay:600}},...extra});
async function fixture({post,writer='The item was handed over and the player entered the harbor.',extra={},fault}={}){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'scean-post-')),store=new DurableStore({root,fault}),calls=[];
 const model={timeoutMs:2000,async generate(a){calls.push(a.stage);if(a.stage==='director'){assert(!a.tools.some(t=>t.function.name==='resolve_turn_time'));return{text:JSON.stringify({sceneIntent:'Follow the requested action.'})};}if(a.stage==='writer')return{text:JSON.stringify({finalBody:writer,dialogue:[]})};if(a.stage==='post_stat')return await post?.(a,calls.filter(x=>x==='post_stat').length)??{text:JSON.stringify({time:{elapsedMinutes:20},stateChanges:[{scope:'world',category:'locations',key:'player_location',operation:'set',value:'harbor'}]})};throw Error('Unexpected '+a.stage);}};
 const engine=new SceanEngine({store,model,memory:{retrieve:async()=>({records:[]})}}),run=await engine.createRun({runId:'post-run',snapshot:snapshot(extra)});
 return{root,store,model,engine,run,calls,turn:(q={})=>engine.turn({runId:run.runId,input:'Hand over the item and enter the harbor.',requestId:'post-request',...q})};
}
test('post-body full turn: no Director time tool, minimal handoff, state/time atomic v13',async()=>{const f=await fixture();const result=await f.turn();assert.deepEqual(f.calls,['director','writer','post_stat']);assert.equal(result.body,'The item was handed over and the player entered the harbor.');const r=await f.store.read(f.run.runId);assert.equal(r.state.world.locations.player_location,'harbor');assert.equal(r.storyClock.position.earliest.minuteOfDay,620);assert.equal(r.turns[0].timeResolution.receiptVersion,2);validateTemporalRun(r);const bundle=encodeRunBundle(r);assert.equal(bundle.schemaVersion,13);validateRunBundle(bundle);});
test('PostStat format correction retains frozen body; no Director or Writer replay',async()=>{const f=await fixture({post:async(a,n)=>n===1?{text:'{"time":'}:{text:JSON.stringify({time:{elapsedMinutes:20},stateChanges:[]})}});const result=await f.turn();assert.deepEqual(f.calls,['director','writer','post_stat','post_stat']);assert.equal(result.body,'The item was handed over and the player entered the harbor.');const attempts=await f.store.readAttempts(f.run.runId);assert.equal(attempts[0].bodyCheckpoint.dispatchesUsed,2);});
test('same-day uncertainty can narrow without sourceRefs/basis or exact minutes',async()=>{const f=await fixture({extra:{storyTimeDefinition:clone(DEFAULT_STORY_TIME)},post:async()=>({text:JSON.stringify({time:{dayOrdinal:1,periodId:'afternoon'},stateChanges:[]})})});const r=await f.turn();assert.equal(r.storyClock.precision,'period');assert.equal(r.storyClock.position.earliest.minuteOfDay,720);});
test('known exact time cannot regress; period is clipped to a feasible range',async()=>{const f=await fixture();const base=f.run.storyClock,d=f.run.snapshot.storyTimeDefinition,source={kind:'time_resolution'};assert.throws(()=>normalizePostBodyTime(base,{dayOrdinal:1,minuteOfDay:599},d,source),{code:'POST_TIME_INVALID'});const c=normalizePostBodyTime(base,{dayOrdinal:1,periodId:'morning'},d,source);assert.equal(c.precision,'range');assert.equal(c.position.earliest.minuteOfDay,600);assert.equal(c.position.latest.minuteOfDay,719);});
test('calendar time passed is due, not automatically an occurred event',async()=>{const events=[{id:'market',label:'Synthetic market',start:{dayOrdinal:1,minuteOfDay:605},end:{dayOrdinal:1,minuteOfDay:610},requiredForScene:true}];const f=await fixture({extra:{publicEvents:events}});await f.turn();const r=await f.store.read(f.run.runId);assert.equal(r.worldActivity.occurrences.length,0);});
test('authored public plans reach Director and Writer without a pre-settled endpoint',async()=>{const events=[{id:'market',label:'Known public plan',start:{dayOrdinal:1,minuteOfDay:605},end:{dayOrdinal:1,minuteOfDay:610}}];const f=await fixture({extra:{publicEvents:events}}),original=f.model.generate.bind(f.model),seen=[];f.model.generate=async a=>{if(['director','writer'].includes(a.stage)){const temporal=(a.input.assembly??a.input.context).temporal;assert.deepEqual(temporal.publicEvents,events);assert.equal(temporal.candidateRef,undefined);seen.push(a.stage);}return original(a);};await f.turn();assert.deepEqual(seen,['director','writer']);});
test('new minimal contracts do not require provenance echoes',()=>{const c=postBodyOutputContract([{id:'a'}]);assert.deepEqual(c.schema.required,['time','stateChanges']);const assembly={temporal:{policy:'post-body-v1'},sources:{},recentDialogue:[]};const h=writerHandoffContract(assembly,[]);assert.deepEqual(h.schema.required,['sceneIntent']);const built=buildWriterHandoff(JSON.stringify({sceneIntent:'Continue naturally.'}),{assembly,tools:[],snapshotHash:'x',turn:1});assert.deepEqual(built.interpretation.knownFacts,[]);});
test('post-body optional handoff strings remain bounded typed creative text without citations',()=>{const assembly={temporal:{policy:'post-body-v1'},sources:{},recentDialogue:[]};const h=buildWriterHandoff(JSON.stringify({sceneIntent:'A public plan.',knownFacts:['Existing public fact',{text:'Another public fact'}]}),{assembly,tools:[],snapshotHash:'x',turn:1});assert.deepEqual(h.interpretation.knownFacts.map(x=>x.text),['Existing public fact','Another public fact']);assert.throws(()=>buildWriterHandoff(JSON.stringify({sceneIntent:'Plan',knownFacts:[{secret:'unrecognized field'}]}),{assembly,tools:[],snapshotHash:'x',turn:1}),{code:'WRITER_HANDOFF_INVALID'});});
test('dynamic State under an extension-allow Blueprint gets Host provenance before validation',async()=>{const f=await fixture({extra:{stateBlueprint:{schemaVersion:1,id:'dynamic-test',version:1,extensionPolicy:'allow',variables:[]}}});await f.turn();const r=await f.store.read(f.run.runId);assert.equal(r.state.world.locations.player_location,'harbor');assert(r.stateProvenance.some(p=>p.kind==='dynamic'&&p.source.id===r.head));validateRunBundle(encodeRunBundle(r));});
test('manual resume reuses exact body and never replans or rewrites',async()=>{const f=await fixture({post:async(a,n)=>{if(n===1)throw Object.assign(Error('Synthetic lost transport'),{code:'MODEL_TRANSPORT_ERROR'});return{text:JSON.stringify({time:{elapsedMinutes:20},stateChanges:[]})};}});await assert.rejects(f.turn());const first=(await f.store.readAttempts(f.run.runId))[0],firstBytes=await fs.readFile(path.join(f.store.runDir(f.run.runId),'attempts',first.attemptId+'.json'));const result=await f.turn({resumeAttemptId:first.attemptId});assert.equal(result.body,first.bodyCheckpoint.body);assert.deepEqual(f.calls,['director','writer','post_stat','post_stat']);assert.deepEqual(await fs.readFile(path.join(f.store.runDir(f.run.runId),'attempts',first.attemptId+'.json')),firstBytes);});
test('reusing an older failed checkpoint cannot replenish dispatch allowance',async()=>{const f=await fixture({post:async()=>{throw Object.assign(Error('Synthetic transport failure'),{code:'MODEL_TRANSPORT_ERROR'});}});await assert.rejects(f.turn());const first=(await f.store.readAttempts(f.run.runId))[0];await assert.rejects(f.turn({resumeAttemptId:first.attemptId}));await assert.rejects(f.turn({resumeAttemptId:first.attemptId}),{code:'SETTLEMENT_DISPATCH_LIMIT'});assert.equal(f.calls.filter(x=>x==='post_stat').length,2);assert.equal((await f.store.read(f.run.runId)).turns.length,0);});
test('prepared legal settlement resumes persistence without a model dispatch',async()=>{let armed=false;const f=await fixture({fault:async(point,{file})=>{if(armed&&point==='beforeRename'&&file.endsWith('current.json')){armed=false;throw Object.assign(Error('Synthetic disk failure'),{code:'SYNTHETIC_DISK_FAILURE'});}}});armed=true;await assert.rejects(f.turn());const first=(await f.store.readAttempts(f.run.runId))[0];assert(first.preparedPost);assert.equal((await f.store.read(f.run.runId)).turns.length,0);await f.turn({resumeAttemptId:first.attemptId});assert.deepEqual(f.calls,['director','writer','post_stat']);const r=await f.store.read(f.run.runId);assert.equal(r.turns.length,1);validateRunBundle(encodeRunBundle(r));});
test('stale body pins stop before another PostStat call',async()=>{const f=await fixture({post:async()=>{throw Object.assign(Error('Synthetic transport failure'),{code:'MODEL_TRANSPORT_ERROR'});}});await assert.rejects(f.turn());const first=(await f.store.readAttempts(f.run.runId))[0];await f.engine.updateBanList({runId:f.run.runId,expectedVersion:0,banList:['Synthetic new ban']});await assert.rejects(f.turn({resumeAttemptId:first.attemptId}),{code:'SETTLEMENT_SOURCE_STALE'});assert.equal(f.calls.filter(x=>x==='post_stat').length,1);});
test('rollback keeps explicit new capability and deterministic legacy/new chains',async()=>{const f=await fixture();await f.turn();const r=await f.store.read(f.run.runId);await f.engine.rollback({runId:r.runId,operationId:'rollback-post',expectedVersion:r.version,expectedHead:r.head,confirmation:'rollback-last-committed-turn'});const after=await f.store.read(r.runId);assert.equal(after.turns.length,0);assert.equal(after.storyClock.position.earliest.minuteOfDay,600);assert.equal(encodeRunBundle(after).schemaVersion,13);validateRunBundle(encodeRunBundle(after));});
test('Host operation ledger admits explicit resume and attributes only publishing operation',async()=>{const f=await fixture({post:async(a,n)=>{if(n===1)throw Object.assign(Error('Synthetic transport failure'),{code:'MODEL_TRANSPORT_ERROR'});return{text:JSON.stringify({time:{elapsedMinutes:20},stateChanges:[]})};}});const host=await new SceanHost({engine:f.engine,root:path.join(f.root,'host'),worldRoutineAutomatic:false}).init();try{await host.jobs.submit({kind:'turn',runId:f.run.runId,operationId:'host-first',requestId:'host-request',input:'A synthetic request.',baseVersion:0,baseHead:null});await host.jobs.active.get(f.run.runId)?.promise;const old=await host.jobs.status({runId:f.run.runId,operationId:'host-first'});assert.equal(old.status,'failed');const first=(await f.store.readAttempts(f.run.runId))[0];const body=await host.savedSettlementBody({runId:f.run.runId,attemptId:first.attemptId});assert.equal(body.body,first.bodyCheckpoint.body);await host.jobs.submit({kind:'settlementResume',runId:f.run.runId,operationId:'host-resume',requestId:'host-request',sourceAttemptId:first.attemptId,baseVersion:0,baseHead:null});await host.jobs.active.get(f.run.runId)?.promise;const next=await host.jobs.status({runId:f.run.runId,operationId:'host-resume'});assert.equal(next.status,'committed');assert.equal((await host.jobs.status({runId:f.run.runId,operationId:'host-first'})).status,'failed');assert.deepEqual(f.calls,['director','writer','post_stat','post_stat']);}finally{await host.close();}});

test('new prompts remove pre-body adjudication and retain PostStat authority',()=>{const s=postBodySystems(SYSTEMS);assert(!s.director.includes('Temporal refinement policy:'));assert(!s.director.includes('sole current candidate'));assert(!s.writer.includes('Include its exact candidateRef'));assert(s.post_stat.includes('authoritative world adjudicator'));assert(!s.post_stat.includes('Do not recalculate time'));});
test('presentation suffix cannot hide an invalid envelope; broken annotation tail retains body',()=>{assert.throws(()=>decodeWriterDialogue('{"finalBody":"Complete body","dialogue":[]} suffix',{postBody:true}),{code:'INVALID_MODEL_JSON'});assert.equal(decodeWriterDialogue('{"finalBody":"Complete body","dialogue":[',{postBody:true}).body,'Complete body');assert.throws(()=>decodeWriterDialogue('{"finalBody":"unfinished',{postBody:true}),{code:'WRITER_BODY_FORMAT'});});
test('format correction discards a changed time and commits the independently validated original',async()=>{
 const f=await fixture({post:async(a,n)=>{if(n===1)return{text:'{"time":{"elapsedMinutes":20},"stateChanges":"invalid"}'};
 assert.deepEqual(a.input.correction.preserveTime,{elapsedMinutes:20});
 assert(!a.input.outputContract.schema.required.includes('time'));
 return {text:'{"time":{"dayOrdinal":1,"periodId":"night","minuteOfDay":1130},"stateChanges":[]}'};}});
 await f.turn();const r=await f.store.read(f.run.runId);
 assert.equal(r.turns.length,1);assert.equal(r.storyClock.position.earliest.minuteOfDay,620);
 assert.deepEqual(f.calls,['director','writer','post_stat','post_stat']);
 assert.deepEqual((await f.store.readAttempts(f.run.runId))[0].postStatTimeRecovery,{source:'validated_original',modelTime:'discarded'});
 validateTemporalRun(r);validateRunBundle(encodeRunBundle(r));
});
test('format correction can omit locked time, but still rejects ungrounded quotes',async()=>{
 for(const valid of [true,false]){
  const f=await fixture({post:async(a,n)=>({text:n===1?'{"time":{"elapsedMinutes":20},"stateChanges":"invalid"}':
   JSON.stringify({stateChanges:[],...(valid?{}:{memories:[{scope:'public',text:'A record',quotes:['not in body']}]})})})});
  if(valid){await f.turn();assert.equal((await f.store.read(f.run.runId)).storyClock.position.earliest.minuteOfDay,620);}
  else{await assert.rejects(f.turn());assert.equal((await f.store.read(f.run.runId)).turns.length,0);}
  assert.equal(f.calls.filter(s=>s==='post_stat').length,2);
 }
});
test('PostStat transport fixes exactly one object punctuation defect without redispatch',async()=>{
 for(const [text,kind] of [
  ['{"time":{"elapsedMinutes":20} "stateChanges":[]}','missing_member_comma'],
  ['{"time":{"elapsedMinutes":20}, stateChanges:[]}','unquoted_member_name'],
  ["{\"time\":{\"elapsedMinutes\":20}, 'stateChanges':[]}",'unquoted_member_name']
 ]){
  const f=await fixture({post:async()=>({text})});await f.turn();
  assert.deepEqual(f.calls,['director','writer','post_stat']);
  const attempt=(await f.store.readAttempts(f.run.runId))[0];
  assert.deepEqual(attempt.postStatTransportRecovery,[{pass:0,kind}]);
  assert.equal(attempt.stages.find(s=>s.stage==='post_stat').result.text,text);
 }
});
test('extra object close in a complete State array is repaired without losing the value',async()=>{
 const raw='{"time":{"elapsedMinutes":20},"stateChanges":[{"scope":"world","category":"locations","key":"player_location","operation":"set","value":"harbor"}}]}';
 const f=await fixture({post:async()=>({text:raw})});await f.turn();
 assert.equal((await f.store.read(f.run.runId)).state.world.locations.player_location,'harbor');
 assert.deepEqual(f.calls,['director','writer','post_stat']);
 assert.deepEqual((await f.store.readAttempts(f.run.runId))[0].postStatTransportRecovery,[{pass:0,kind:'duplicate_member_close'}]);
});
test('two repeated closes are removed but a third is not repaired',()=>{
 const raw=count=>'{"time":{"elapsedMinutes":20},"stateChanges":['+Array.from({length:count},(_,i)=>'{"value":'+i+'}}').join(',')+']}';
 assert.deepEqual(parsePostBodyTransport(raw(2)).proposal.stateChanges,[{value:0},{value:1}]);
 assert.throws(()=>parsePostBodyTransport(raw(3)),{code:'INVALID_MODEL_JSON'});
});
test('PostStat transport does not guess missing data, strip extra text, or accept duplicate-key fixes',()=>{
 for(const raw of [
  '{"time":',
  '{"time":{"elapsedMinutes":20} "stateChanges":[]',
  '{"time":{"elapsedMinutes":20} stateChanges:[]}',
  '{"time":{"elapsedMinutes":20},"stateChanges":[1 2]}',
  '{"time":{"elapsedMinutes":20},"stateChanges":[]} suffix',
  '{"time":{"elapsedMinutes":20},"stateChanges":[] "stateChanges":[]}',
  '{"time":{"elapsedMinutes":20},"stateChanges":[] "time":{"elapsedMinutes":0}}'
 ])assert.throws(()=>parsePostBodyTransport(raw),{code:'INVALID_MODEL_JSON'});
});
test('transport-repaired invalid time must still clear the original validator',async()=>{
 const f=await fixture({post:async()=>({text:'{"time":{"dayOrdinal":1,"minuteOfDay":599} "stateChanges":[]}'})});
 await assert.rejects(f.turn(),{code:'POST_TIME_INVALID'});
 const r=await f.store.read(f.run.runId);assert.equal(r.turns.length,0);assert.equal(r.storyClock.position.earliest.minuteOfDay,600);
 assert.equal(f.calls.filter(s=>s==='post_stat').length,2);
});
test('repeated format error stops after one correction without publication',async()=>{const f=await fixture({post:async()=>({text:'{"time":'})});await assert.rejects(f.turn(),{code:'INVALID_MODEL_JSON'});assert.equal(f.calls.filter(s=>s==='post_stat').length,2);assert.deepEqual((await f.store.read(f.run.runId)).state,f.run.state);});
test('PostStat cannot overwrite reserved Clock through generic State',async()=>{const f=await fixture({post:async()=>({text:JSON.stringify({time:{elapsedMinutes:1},stateChanges:[{scope:'world',category:'time',key:'current',operation:'set',value:'fake'}]})})});await assert.rejects(f.turn());assert.equal((await f.store.read(f.run.runId)).turns.length,0);});
test('private NPC changes are a permission stop, not a repair opportunity',async()=>{const f=await fixture({post:async()=>({text:JSON.stringify({time:{elapsedMinutes:1},stateChanges:[{scope:'character',characterId:'a',visibility:'private',category:'facts',key:'secret',operation:'set',value:'injected'}]})})});await assert.rejects(f.turn());assert.equal(f.calls.filter(s=>s==='post_stat').length,1);assert.equal((await f.store.read(f.run.runId)).turns.length,0);});
test('Blueprint numeric limits remain engineering guards on inferred State',async()=>{const bp={schemaVersion:1,id:'synthetic-bound',version:1,extensionPolicy:'allow',variables:[{key:'fuel',displayName:'Fuel',scope:'world',category:'resources',type:'number',visibility:'public',min:0,max:100}]};const f=await fixture({extra:{stateBlueprint:bp},post:async()=>({text:JSON.stringify({time:{elapsedMinutes:1},stateChanges:[{scope:'world',category:'resources',key:'fuel',operation:'set',value:101}]})})});await assert.rejects(f.turn());assert.equal((await f.store.read(f.run.runId)).turns.length,0);});
test('custom calendar elapsed time crosses midnight deterministically',async()=>{const d={...clone(DEFAULT_STORY_TIME),hoursPerDay:10,minutesPerHour:40,periods:{early:{start:0,end:199},late:{start:200,end:399}},initial:{dayOrdinal:1,precision:'minute',minuteOfDay:390}};const f=await fixture({extra:{storyTimeDefinition:d}});await f.turn();const r=await f.store.read(f.run.runId);assert.deepEqual(r.storyClock.position.earliest,{dayOrdinal:2,minuteOfDay:10});assert.deepEqual(r.worldActivity.dailyObligations.map(o=>o.day),[1,2]);validateTemporalRun(r);validateRunBundle(encodeRunBundle(r));});
test('coarse duration preserves uncertainty rather than converting unknown now to midnight',async()=>{const f=await fixture({extra:{storyTimeDefinition:clone(DEFAULT_STORY_TIME)}});await f.turn();const c=(await f.store.read(f.run.runId)).storyClock;assert.equal(c.precision,'range');assert.deepEqual(c.position.earliest,{dayOrdinal:1,minuteOfDay:20});assert.deepEqual(c.position.latest,{dayOrdinal:2,minuteOfDay:19});});
test('event adjudication records uncertainty and terminal history cannot be rewritten',async()=>{const e={id:'market',label:'Public plan',start:{dayOrdinal:1,minuteOfDay:605},end:{dayOrdinal:1,minuteOfDay:610}};const f=await fixture({extra:{publicEvents:[e]},post:async(a,n)=>({text:JSON.stringify({time:{elapsedMinutes:20},stateChanges:[],eventChanges:[{eventId:'market',status:n===1?'completed':'cancelled'}]})})});await f.turn();const before=await f.store.read(f.run.runId);assert.equal(postBodyEventCatalog(before)[0].status,'completed');assert.equal(before.worldActivity.occurrences[0].recordVersion,2);await assert.rejects(f.turn({requestId:'event-conflict'}),{code:'PUBLIC_EVENT_HISTORY_CONFLICT'});assert.equal((await f.store.read(f.run.runId)).turns.length,1);validateRunBundle(encodeRunBundle(before));});
test('unknown event IDs are rejected without making an extra private lookup',async()=>{const f=await fixture({post:async()=>({text:JSON.stringify({time:{elapsedMinutes:1},stateChanges:[],eventChanges:[{eventId:'unannounced-private-plan',status:'completed'}]})})});await assert.rejects(f.turn(),{code:'PUBLIC_EVENT_SOURCE_INVALID'});assert.equal(f.calls.filter(s=>s==='post_stat').length,1);});
test('as-of nonoccurrence can later occur without rewriting its earlier observation',async()=>{const f=await fixture({extra:{publicEvents:[{id:'market',label:'Public plan',start:{dayOrdinal:1,minuteOfDay:605},end:{dayOrdinal:1,minuteOfDay:610}}]},post:async(a,n)=>({text:JSON.stringify({time:{elapsedMinutes:5},stateChanges:[],eventChanges:[{eventId:'market',status:n===1?'not_occurred':'completed'}]})})});await f.turn();const first=(await f.store.read(f.run.runId)).worldActivity.occurrences[0];await f.turn({requestId:'event-later'});const r=await f.store.read(f.run.runId);assert.deepEqual(r.worldActivity.occurrences[0],first);assert.equal(r.worldActivity.occurrences[1].decision,'completed');validateRunBundle(encodeRunBundle(r));});
test('forged persisted body or settlement proposal fails before another dispatch',async()=>{const f=await fixture({post:async()=>{throw Object.assign(Error('Synthetic transport'),{code:'MODEL_TRANSPORT_ERROR'});}});await assert.rejects(f.turn());const a=(await f.store.readAttempts(f.run.runId))[0];a.bodyCheckpoint.body+='tampered';await f.store.writeAttempt(f.run.runId,a);await assert.rejects(f.turn({resumeAttemptId:a.attemptId}),{code:'SETTLEMENT_SOURCE_STALE'});assert.equal(f.calls.filter(s=>s==='post_stat').length,1);});
test('restart resumes exact saved body and shares the durable dispatch budget',async()=>{const f=await fixture({post:async(a,n)=>{if(n===1)throw Object.assign(Error('Synthetic transport'),{code:'MODEL_TRANSPORT_ERROR'});return{text:JSON.stringify({time:{elapsedMinutes:1},stateChanges:[]})};}});await assert.rejects(f.turn());const old=(await f.store.readAttempts(f.run.runId))[0];const engine=new SceanEngine({store:new DurableStore({root:f.root}),model:f.model,memory:f.engine.memory});await engine.turn({runId:f.run.runId,input:old.input,requestId:old.requestId,resumeAttemptId:old.attemptId});assert.deepEqual(f.calls,['director','writer','post_stat','post_stat']);});
test('unknown commit acknowledgement reconciles canonical receipt without replay',async()=>{let armed=false;const f=await fixture({fault:async(point,{file})=>{if(armed&&point==='afterRename'&&file.endsWith('current.json')){armed=false;throw Object.assign(Error('Synthetic ack loss'),{code:'EIO'});}}});armed=true;const first=await f.turn();const second=await f.turn();assert.equal(first.commitId,second.commitId);assert.deepEqual(f.calls,['director','writer','post_stat']);assert.equal((await f.store.read(f.run.runId)).turns.length,1);});
test('cancelled PostStat result never publishes; frozen body remains available',async()=>{const controller=new AbortController();const f=await fixture({post:async()=>{controller.abort();return{text:JSON.stringify({time:{elapsedMinutes:1},stateChanges:[]})};}});await assert.rejects(f.turn({signal:controller.signal}),{code:'CANCELLED'});assert.equal((await f.store.read(f.run.runId)).turns.length,0);assert((await f.store.readAttempts(f.run.runId))[0].bodyCheckpoint.body);});
test('regenerate uses the same new settlement policy and retains retirement capability',async()=>{const f=await fixture();await f.turn();const before=await f.store.read(f.run.runId);await f.engine.regenerate({runId:f.run.runId,requestId:'regenerate-post',operationId:'regenerate-op',expectedVersion:before.version,expectedHead:before.head,confirmation:'regenerate-last-committed-turn'});const r=await f.store.read(f.run.runId);assert.equal(r.turns.length,1);assert.equal(r.retired.length,1);assert.equal(r.turns[0].timeResolution.receiptVersion,2);validateTemporalRun(r);validateRunBundle(encodeRunBundle(r));});
test('existing Draft and Prose route also freezes its final prose before new settlement',async()=>{const f=await fixture();f.engine.unconfiguredWritingMode='current';const original=f.model.generate.bind(f.model);f.model.generate=async a=>{if(a.stage==='draft'){f.calls.push('draft');return{text:'Synthetic draft planning.'};}if(a.stage==='prose'){f.calls.push('prose');return{text:'Complete final prose from the existing two-stage writing path.'};}return original(a);};const result=await f.turn();assert.deepEqual(f.calls,['director','draft','prose','post_stat']);assert.equal(result.body,'Complete final prose from the existing two-stage writing path.');validateRunBundle(encodeRunBundle(await f.store.read(f.run.runId)));});
test('actual timecal4 reader refuses new schema13, including after all new turns are rolled back',async()=>{const root=process.env.TIMECAL4_BASELINE_ROOT;assert(root,'Verified timecal4 reader is required');const old=await import(pathToFileURL(path.join(root,'core/save-bundle.mjs')).href);const f=await fixture();await f.turn();let r=await f.store.read(f.run.runId);assert.throws(()=>old.validateRunBundle(encodeRunBundle(r)),{code:'SAVE_FORMAT_VERSION'});await f.engine.rollback({runId:r.runId,operationId:'old-reader-undo',expectedVersion:r.version,expectedHead:r.head,confirmation:'rollback-last-committed-turn'});r=await f.store.read(f.run.runId);assert.throws(()=>old.validateRunBundle(encodeRunBundle(r)),{code:'SAVE_FORMAT_VERSION'});});
test('optional Character remains owner-scoped advice and cannot become PostStat input',async()=>{const f=await fixture({extra:{characters:[{id:'a',name:'Synthetic actor',description:'Public observer.',private:{visibility:'private',ownerId:'a',text:'PRIVATE_OWNER_CANARY'}}]},post:async a=>{assert(!JSON.stringify(a.input).includes('PRIVATE_OWNER_CANARY'));assert(!JSON.stringify(a.input).includes('UNREALIZED_CHARACTER_PROPOSAL'));return{text:JSON.stringify({time:{elapsedMinutes:1},stateChanges:[]})};}});const original=f.model.generate.bind(f.model);let director=0;f.model.generate=async a=>{if(a.stage==='director'&&director++===0){f.calls.push('director');return{text:'',toolCalls:[{id:'advice-once',name:'consult_character',arguments:{characterId:'a',question:'Offer a possible public response.'}}]};}if(a.stage==='character'){f.calls.push('character');assert(JSON.stringify(a.input).includes('PRIVATE_OWNER_CANARY'));return{text:JSON.stringify({adviceVersion:1,characterId:'a',observable:{attitude:'calm',intent:'UNREALIZED_CHARACTER_PROPOSAL'},publicUtterances:[],withheld:[],internal:{notes:[]},intendedDisclosures:[]})};}return original(a);};await f.turn();assert.equal(f.calls.filter(s=>s==='character').length,1);assert.equal((await f.store.read(f.run.runId)).state.world.facts?.UNREALIZED_CHARACTER_PROPOSAL,undefined);});
test('saved-body RPC requires human read authority and matching checkpoint ownership',async()=>{const f=await fixture({post:async()=>{throw Object.assign(Error('Synthetic transport'),{code:'MODEL_TRANSPORT_ERROR'});}});await assert.rejects(f.turn());const a=(await f.store.readAttempts(f.run.runId))[0],host=await new SceanHost({engine:f.engine,root:path.join(f.root,'host'),worldRoutineAutomatic:false}).init();try{const request={action:'settlementBody',runId:f.run.runId,attemptId:a.attemptId};assert.equal((await host.request(request)).error.code,'PLAYER_READER_DENIED');const authority={principal:'operator',allowGlobalSettings:true},view=await host.request(request,undefined,authority);assert(view.ok);assert.equal(view.value.body,a.bodyCheckpoint.body);assert(!JSON.stringify(view.value).includes('prompt'));a.bodyCheckpoint.pins.runId='other-run';await f.store.writeAttempt(f.run.runId,a);assert.equal((await host.request(request,undefined,authority)).error.code,'SETTLEMENT_SOURCE_STALE');}finally{await host.close();}});
test('settlement resume notification uses canonical publishing owner and versioned sidecar across restart',async()=>{const f=await fixture({post:async(a,n)=>{if(n===1)throw Object.assign(Error('Synthetic transport'),{code:'MODEL_TRANSPORT_ERROR'});return{text:JSON.stringify({time:{elapsedMinutes:1},stateChanges:[]})};}}),root=path.join(f.root,'host');let host=await new SceanHost({engine:f.engine,root,worldRoutineAutomatic:false}).init();const rpc=async(action,payload)=>{const r=await host.request({action,...payload});if(!r.ok)throw Object.assign(Error(r.error.message),r.error);return r.value;};try{const q={kind:'turn',runId:f.run.runId,operationId:'notify-first',requestId:'notify-request',input:'Synthetic request',baseVersion:0,baseHead:null},destination={destinationId:'synthetic-destination',sessionId:'isolated'};await rpc('notificationWatch',{...q,...destination});await rpc('operationSubmit',q);await host.jobs.active.get(f.run.runId)?.promise;const a=(await f.store.readAttempts(f.run.runId))[0],resume={...q,kind:'settlementResume',operationId:'notify-resume',sourceAttemptId:a.attemptId};await rpc('notificationWatch',{...resume,...destination});await rpc('operationSubmit',resume);await host.jobs.active.get(f.run.runId)?.promise;let status=await rpc('notificationStatus',destination);assert.equal(status.watches.filter(w=>w.status==='ready').length,1);assert.equal(status.watches.find(w=>w.status==='ready').kind,'settlementResume');const disk=JSON.parse(await fs.readFile(path.join(root,'notifications.json'),'utf8'));assert.equal(disk.schemaVersion,2);assert(!JSON.stringify(disk).includes('Synthetic request'));await host.close();host=await new SceanHost({engine:f.engine,root,worldRoutineAutomatic:false}).init();status=await rpc('notificationStatus',destination);assert.equal(status.watches.find(w=>w.status==='ready').kind,'settlementResume');assert.deepEqual(f.calls,['director','writer','post_stat','post_stat']);}finally{await host.close();}});
test('post-body malformed Director JSON is repaired once without tools before Writer',async()=>{
 const f=await fixture(),original=f.model.generate.bind(f.model),seen=[];
 f.model.generate=async a=>{
  if(a.stage!=='director')return original(a);
  f.calls.push(a.stage);seen.push(a);
  return {text:seen.length===1?'{"sceneIntent":"broken",':JSON.stringify({sceneIntent:'Honor the requested natural scene.'})};
 };
 const r=await f.turn();
 assert.equal(r.status,'committed');assert.deepEqual(f.calls,['director','director','writer','post_stat']);
 assert(seen[0].tools.length);assert.equal(seen[1].tools,undefined);
 assert.equal(seen[1].input.handoffContract.repair.reason,'invalid_json');
 assert.equal((await f.store.readAttempts(f.run.runId))[0].handoffJsonRepair.status,'completed');
});
test('post-body malformed Director failure does not retry twice or allow tools on repair',async()=>{
 const f=await fixture();f.model.generate=async a=>{f.calls.push(a.stage);return {text:'{"sceneIntent":'};};
 await assert.rejects(f.turn(),{code:'WRITER_HANDOFF_INVALID'});assert.deepEqual(f.calls,['director','director']);
 assert.equal((await f.store.read(f.run.runId)).turns.length,0);
});

test('PostStat rejects dual-precision endpoint and once requests exactly one precision',async()=>{
 const f=await fixture({post:async(a,n)=>{
  if(n===1)return {text:JSON.stringify({time:{dayOrdinal:1,periodId:'afternoon',minuteOfDay:800},stateChanges:[]})};
  assert.match(a.input.correction.instruction,/at most ONE of periodId or minuteOfDay/);
  return {text:JSON.stringify({time:{dayOrdinal:1,periodId:'afternoon'},stateChanges:[]})};
 }});
 assert.equal((await f.turn()).status,'committed');assert.deepEqual(f.calls,['director','writer','post_stat','post_stat']);
});

test('Writer transports completed bare draft once without rewriting it',async()=>{
 const f=await fixture(),original=f.model.generate.bind(f.model);const body='A completed bare draft for this public test.';
 f.model.generate=async a=>{
  if(a.stage!=='writer')return original(a);
  f.calls.push(a.stage);
  if(!a.input.outputContract.transportRecovery)return {text:body};
  assert.equal(a.input.outputContract.transportRecovery.priorDraft,body);
  return {text:JSON.stringify({finalBody:body,dialogue:[]})};
 };
 const result=await f.turn();assert.equal(result.body,body);assert.deepEqual(f.calls,['director','writer','writer','post_stat']);
});
test('Writer envelope recovery rejects a rewritten bare draft before settlement',async()=>{
 const f=await fixture(),original=f.model.generate.bind(f.model);
 f.model.generate=async a=>{
  if(a.stage!=='writer')return original(a);
  f.calls.push(a.stage);
  return {text:a.input.outputContract.transportRecovery?JSON.stringify({finalBody:'rewritten',dialogue:[]}):'A bare draft.'};
 };
 await assert.rejects(f.turn(),{code:'WRITER_BODY_FORMAT'});
 assert.deepEqual(f.calls,['director','writer','writer']);assert.equal((await f.store.read(f.run.runId)).turns.length,0);
});

test('PostStat receives specific invalid quote recovery without changing frozen story',async()=>{
 const grounded={text:'The player delivered the item.',epistemic:{kind:'experience'},credibility:'confirmed',participants:{speakers:[],actors:['player'],decisionMakers:[]}};
 const f=await fixture({post:async(a,n)=>{
  const valid={time:{elapsedMinutes:20},stateChanges:[],playerHistory:[grounded]};
  if(n===1)return {text:JSON.stringify({...valid,playerHistory:[{...grounded,quotes:[{speakerId:'player',text:'This was never in the actual text.'}]}]})};
  assert.match(a.input.correction.instruction,/Remove the optional quotes arrays/);
  return {text:JSON.stringify(valid)};
 }});
 const result=await f.turn();assert.equal(result.status,'committed');assert.deepEqual(f.calls,['director','writer','post_stat','post_stat']);
});


test('PostStat commits an untrimmed task status over 200 without a retry and can reload it', async()=>{
 const status='Keep these details: '+ 'x'.repeat(220);
 const f=await fixture({extra:{stateBlueprint:{schemaVersion:1,id:'synthetic-tasks',version:1,extensionPolicy:'allow',variables:[]}},post:async a=>{
  assert(a.input.outputContract.rules.some(rule=>rule.includes('aim for 200 characters or fewer')));
  return {text:JSON.stringify({time:{elapsedMinutes:1},stateChanges:[{scope:'world',category:'tasks',key:'followup',operation:'set',value:{status,assignees:['a'],progress:25}}]})};
 }});
 await f.turn();
 assert.deepEqual(f.calls,['director','writer','post_stat']);
 const r=await f.store.read(f.run.runId);
 assert.equal(r.state.world.tasks.followup.status,status);
 assert.equal(r.turns.length,1);
 validateRunBundle(encodeRunBundle(r));
});

test('new Director version metadata is observable without changing raw reply, Writer evidence or dispatch count',async()=>{
 const f=await fixture();const generate=f.model.generate.bind(f.model);
 f.model.generate=async a=>{const reply=await generate(a);if(a.stage==='director')reply.text=JSON.stringify({...JSON.parse(reply.text),schemaVersion:1});return reply;};
 const result=await f.turn(),attempt=(await f.store.readAttempts(f.run.runId))[0],stage=attempt.stages.find(s=>s.stage==='director');
 assert.equal(stage.outputNormalization,'redundant_post_body_schema_version_1');assert.equal(JSON.parse(stage.result.text).schemaVersion,1);
 assert.deepEqual(f.calls,['director','writer','post_stat']);assert.equal(result.commitId,(await f.store.read(f.run.runId)).turns[0].commitId);
});
