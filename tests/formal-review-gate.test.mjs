// Canonical Studio + actual filesystem stores + Host integration. Every card,
// Session, review conclusion and model response below is an offline fixture.
// A fixture review receipt validates plumbing, never real semantic quality.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {WorkspaceLoader} from "../sources/card-studio/cardstudio-bundle/lib/loader.js";
import {createWorkReview} from "../sources/card-studio/cardstudio-bundle/lib/work-review.js";
import {createSceanControl,resolveSceanCardContext,resolveSceanSourceSession} from "../sources/card-studio/cardstudio-bundle/lib/scean-integration.js";
import {auditSavedSnapshot} from "../authoring/compatibility-audit.mjs";
import {SceanHost} from "../plugin/host.mjs";
import {TemporalFixtureEngine as SceanEngine} from "../fixtures/temporal-fixture-engine.mjs";
import {Memory} from "../core/memory.mjs";
import {DurableStore} from "../adapters/store.mjs";
import {encodeRunBundle,validateRunBundle} from "../core/save-bundle.mjs";

async function fixture(t){
  const base=resolve(import.meta.dirname,'.test-data');await mkdir(base,{recursive:true});const root=await mkdtemp(join(base,'issue30-integration-')),workspace=join(root,'studio');await mkdir(workspace);
  const agents=new Map(['issue30-session-A','issue30-session-B','issue30-session-C'].map(id=>[id,{id,status:'idle',session:{header:{cwd:workspace}},whenIdle:async()=>{},cancel(){}}]));
  const loader=new WorkspaceLoader({root:workspace,agentLookup:id=>agents.get(id),activateAddon:async()=>({dispose(){}})});await loader.init();await loader.setArchiveState([]);
  const stages=[],model={async generate({stage}){stages.push(stage);return {text:stage==='director'?JSON.stringify({handoffVersion:1,sceneIntent:'Wait at the synthetic gate.',knownFacts:[],effectiveConstraints:[],expressedCommitmentsOrRefusals:[],characterPositions:[],unknowns:[]}):stage==='post_stat'?JSON.stringify({contractVersion:2,stateChanges:[],memories:[]}):'The keeper waits beside the quiet synthetic gate.'};}};
  const store=new DurableStore({root:join(root,'store')}),engine=new SceanEngine({postBody:false,store,model,memory:new Memory()}),host=await new SceanHost({engine,root:join(root,'host')}).init();
  const service={auditSavedSnapshot,startFromStudio:host.startFromStudio.bind(host),inspectFromStudio:host.inspectFromStudio.bind(host),attachInspection:host.attachInspection.bind(host),publishFromStudio:host.publishFromStudio.bind(host),publishedSnapshotFromStudio:host.publishedSnapshotFromStudio.bind(host),scriptStatusFromStudio:host.scriptStatusFromStudio.bind(host),startScriptFromStudio:host.startScriptFromStudio.bind(host)};
  const review=createWorkReview(loader),control=createSceanControl(loader,()=>service,review),claims=new Map();
  async function acquire(id){const agent=agents.get(id),claim=await loader.acquire(agent,'page-'+id);claims.set(id,claim);return {agent,claim};}
  const a=await acquire('issue30-session-A'),b=await acquire('issue30-session-B'),c=await acquire('issue30-session-C');
  const cardCall=async(owner,action,args={})=>{const result=await loader.call(owner.agent,loader.records.get(owner.agent.id),owner.claim,action,args);assert(result.ok,JSON.stringify(result));return result.value;};
  const authority={principal:'synthetic-human',allowGlobalSettings:true,allowPrivateSaves:true,requireCardScope:true,resolveCardScope:id=>resolveSceanCardContext(loader,id),resolveSourceSession:(id,scope)=>resolveSceanSourceSession(loader,id,scope)};
  const hostCall=async(owner,action,args={})=>{const cardScope=await authority.resolveCardScope(owner.agent.id);return host.request({action,sessionId:owner.agent.id,cardScope,...args},undefined,authority);};
  async function cover(owner,documentId,revision){
    const tool=args=>review.call(owner.agent,loader.records.get(owner.agent.id),{document_id:documentId,expected_revision:revision,...args});
    const begin=(await tool({action:'begin'})).value,identity={review_id:begin.reviewId,fingerprint:begin.evidenceFingerprint};let offset=0,pages=0;
    do{const page=(await tool({action:'read',...identity,offset})).value;assert(Buffer.byteLength(JSON.stringify(page))<8192);offset=page.nextOffset;pages++;}while(offset!==null);
    const receipt=(await tool({action:'complete',...identity,verdict:'pass',summary:'Offline fixture conclusion for integration plumbing only; no AI quality or live-play claim.',issues:[]})).value;
    assert.equal(receipt.coverage,'complete');assert.equal(receipt.modelQualityVerified,false);return {receipt,identity,pages,tool};
  }
  async function start(owner,script,operationId,index=0){
    const prepared=await hostCall(owner,'scriptStart',{scriptId:script.scriptId,scriptHash:script.scriptHash,expectedRevision:script.revision,operationId});assert(prepared.ok,JSON.stringify(prepared));
    const offer=(await hostCall(owner,'openingOffer')).value;assert.equal(offer.scriptId,script.scriptId);
    const started=await hostCall(owner,'openingStart',{offerId:offer.offerId,cardId:offer.cardId,revision:offer.revision,snapshotHash:offer.snapshotHash,openingIndex:index,playerName:'Synthetic player'});assert(started.ok,JSON.stringify(started));return started.value;
  }
  t.after(async()=>{await loader.close();await host.close();await rm(root,{recursive:true,force:true});});
  return {root,loader,host,engine,store,stages,review,control,a,b,c,cardCall,hostCall,cover,start,authority};
}

test('forum on without medium: actual Studio review refuses PASS, formal admission blocks, trial still starts; fixed revision needs new review',async t=>{
 const f=await fixture(t);
 const c=await f.cardCall(f.a,'create',{name:'Synthetic forum',description:'Synthetic keeper.',first_mes:'Start here.'});
 const r=await f.cardCall(f.a,'scean_character',{document_id:c.id,expected_revision:c.revision,character:{id:'keeper',name:'Keeper',description:'Synthetic keeper.'},sources:[{kind:'card_field',path:'/data/description'}]});
 const seeded=await f.cardCall(f.a,'character_cognition',{action:'save',document_id:c.id,expected_revision:r.revision,seeds:{version:1,characters:[{characterId:'keeper',identity:'Keeper',selfDescription:'',entries:[]}]}});
 const args={claim:f.a.claim,document_id:c.id,expected_revision:seeded.revision,request_id:'forum-missing-publish'};
 const prep=await f.control(f.a.agent,{...args,mode:'prepare'});
 assert.equal(prep.reviewBlockers[0].reason,'FORUM_MEDIUM_REQUIRED');assert.match(prep.reviewBlockers[0].message,/論壇/);assert.equal(prep.prepared,false);
 const runtime=f.loader.records.get(f.a.agent.id);
 const tool=x=>f.review.call(f.a.agent,runtime,{document_id:c.id,expected_revision:seeded.revision,...x});
 const begin=(await tool({action:'begin'})).value, id={review_id:begin.reviewId,fingerprint:begin.evidenceFingerprint};
 assert.equal(begin.checks.audit.reviewBlockers[0].reason,'FORUM_MEDIUM_REQUIRED');
 await assert.rejects(tool({action:'complete',...id,verdict:'pass',summary:'Do not accept.',issues:[]}),{code:'SCEAN_FORMAL_READINESS_BLOCKED'});
 const rejected=(await tool({action:'complete',...id,verdict:'needs_changes',summary:'No forum medium.',issues:['Configure or disable the forum.']})).value;
 assert.equal(rejected.verdict,'needs_changes');assert.equal(rejected.coverage,'not_read');
 await assert.rejects(f.control(f.a.agent,{...args,mode:'publish'}),{code:'SCEAN_FORMAL_READINESS_BLOCKED'});
 assert.equal((await f.host.scripts.list()).length,0);assert.equal(f.stages.length,0);
 const trial=await f.control(f.a.agent,{...args,request_id:'forum-missing-trial',mode:'start'});assert(trial.openingRequired,JSON.stringify(trial));
 const offer=(await f.hostCall(f.a,'openingOffer')).value;assert(!offer.scriptId);
 const started=await f.hostCall(f.a,'openingStart',{offerId:offer.offerId,cardId:offer.cardId,revision:offer.revision,snapshotHash:offer.snapshotHash,openingIndex:0,playerName:'Trial player'});assert(started.ok,JSON.stringify(started));
 const trialRun=await f.store.read(started.value.runId);assert.equal(trialRun.worldRoutine.policy.medium,null);assert.equal((await f.host.scripts.list()).length,0);
 const legacy=await f.host.publishFromStudio({snapshot:trialRun.snapshot,authoringSessionId:f.a.agent.id,generation:runtime.generation,requestId:'portable-legacy-synthetic'});
 const denied=await f.hostCall(f.a,'scriptStart',{scriptId:legacy.scriptId,scriptHash:legacy.scriptHash,expectedRevision:legacy.revision,operationId:'formal-legacy-missing'});
 assert.equal(denied.ok,false);assert.equal(denied.error.code,'FORUM_MEDIUM_REQUIRED');assert.match(denied.error.reason??denied.error.message??'',/論壇/);
 assert.equal((await f.store.listRuns()).length,1);
 const fix=await f.cardCall(f.a,'patch',{document_id:c.id,expected_revision:seeded.revision,patches:[{op:'add',path:'/data/extensions/scean/worldRoutineDefinition',value:{schemaVersion:1,calendar:false,forum:true,medium:{id:'forum',label:'論壇'}}}]});
 const newer={...args,expected_revision:fix.revision,request_id:'forum-fixed-publish'};
 const fresh=await f.control(f.a.agent,{...newer,mode:'prepare'});assert.deepEqual(fresh.reviewBlockers,[]);assert.notEqual(fresh.review.evidenceFingerprint,begin.evidenceFingerprint);
 await assert.rejects(f.control(f.a.agent,{...newer,mode:'publish'}),{code:'SCEAN_REVIEW_PENDING'});
 await f.cover(f.a,c.id,fix.revision);const script=await f.control(f.a.agent,{...newer,mode:'publish'});const run=await f.start(f.a,script,'forum-fixed-start');
 assert.equal((await f.store.read(run.runId)).worldRoutine.policy.medium.id,'forum');
 assert.equal((await f.store.read(started.value.runId)).worldRoutine.policy.medium,null);
});

test('formal gate handles disabled, absent, valid, and malformed medium without trusting labels or genre',async()=>{
 const {formalReadiness}=await import('../authoring/formal-readiness.mjs');
 const bad={schemaVersion:1,calendar:false,forum:true,medium:{id:'forum',label:' '}};
 assert.deepEqual(formalReadiness({}),[]);assert.deepEqual(formalReadiness({worldRoutineDefinition:{...bad,forum:false}}),[]);
 assert.equal(formalReadiness({worldRoutineDefinition:bad})[0].reason,'FORUM_MEDIUM_INVALID');
 assert.equal(formalReadiness({worldRoutineDefinition:{...bad,medium:null}})[0].reason,'FORUM_MEDIUM_REQUIRED');
 assert.deepEqual(formalReadiness({worldRoutineDefinition:{...bad,medium:{id:'forum',label:'論壇'}}}),[]);
});