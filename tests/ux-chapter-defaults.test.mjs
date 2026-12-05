import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {TemporalFixtureEngine as SceanEngine} from '../fixtures/temporal-fixture-engine.mjs';
import {DurableStore} from '../adapters/store.mjs';
import {Memory} from '../core/memory.mjs';
import {SceanHost} from '../plugin/host.mjs';
import {buildSavedSnapshot} from '../sources/card-studio/cardstudio-bundle/lib/scean-integration.js';
import {clone} from '../core/contracts.mjs';
import {newRunChapterSettings,validateChapterSettings,chapterSummaryView} from '../core/chapter-summary.mjs';
import {validateNarrative} from '../core/narrative.mjs';
// UX settings center: Host-wide chapter summary defaults seed only NEW Runs.
const code=expected=>error=>error.code===expected;
const source=(alternates=['Alt {{user}}.'])=>({id:'name-card',type:'card',revision:0,sha256:'synthetic-saved-sha',card:{data:{name:'Title {{user}}',description:'Description {{user}}.',personality:'Kind to {{user}}.',scenario:'Meet {{user}}.',first_mes:'Hello {{user}}.',alternate_greetings:alternates,group_only_greetings:['Group {{user}}.'],mes_example:'Example {{user}}.',creator_notes:'Note {{user}}.',system_prompt:'Data for {{user}}.',post_history_instructions:'For {{user}}.',extensions:{unknown:{script:'{{user}}'},scean:{characters:[{id:'guide',name:'Guide',description:'Own {{user}}.',publicDescription:'Public {{user}}.',relationships:'Knows {{user}}.',private:{secret:'PRIVATE_SENTINEL {{user}}'}}]}},character_book:{entries:[]}}}});
function scripted(options={}){
  const calls=[];return {calls,describe:async()=>({capabilities:{contextWindow:128000,outputLimit:4096}}),async generate(args){
    calls.push(clone(args));await options.before?.(args);
    const {stage,input}=args;
    if(stage==='director')return options.tools&&!input.conversation.length?{text:'',toolCalls:[{id:'c1',name:'consult_character',arguments:{characterId:'guide',question:'Ask {{user}}.'}},{id:'a1',name:'adjudicate_action',arguments:{action:'Check {{user}}.',mode:'query'}}]}:{text:'Quiet scene.'};
    if(stage==='character')return {text:JSON.stringify({adviceVersion:1,characterId:'guide',observable:{attitude:'calm',intent:''},publicUtterances:[],withheld:[],internal:{notes:[]},intendedDisclosures:[]})};
    if(stage==='adjudicate')return {text:'No new event.'};
    if(stage==='post_stat')return {text:JSON.stringify({contractVersion:2,stateChanges:[],memories:[]})};
    if(stage==='prose_repair')return {text:JSON.stringify({bodyHash:input.bodyHash,edits:input.ranges.map(r=>({start:r.start,end:r.end,replacement:r.text.replace('badword','quietly')}))})};
    return {text:options.body??'{{user}} waits badword.'};
  }};
}
async function fixture(t,options={}){
  const parent=new URL('../.test-data/',import.meta.url);await mkdir(parent,{recursive:true});const root=await mkdtemp(new URL('chapter-defaults-',parent));
  const model=scripted(options),store=new DurableStore({root:join(root,'store')}),engine=new SceanEngine({postBody:false,unconfiguredWritingMode:'current',store,model,memory:new Memory()});
  let host=await new SceanHost({engine,root:join(root,'host')}).init();
  const saved=source(options.alternates),snapshot=buildSavedSnapshot(saved);
  const scope={provider:snapshot.source.provider,cardId:saved.id,authoringSessionId:'name-session',generation:'name-generation',savedRevision:0,savedSha256:saved.sha256};
  const authority={principal:'synthetic-operator',allowGlobalSettings:true,allowPrivateSaves:true,requireCardScope:true,resolveCardScope:async()=>scope};
  const call=async(action,payload={},signal)=>{const response=await host.request({action,sessionId:scope.authoringSessionId,cardScope:scope,...payload},signal,authority);if(!response.ok)throw Object.assign(Error(response.error.message),response.error);return response.value;};
  t.after(()=>host.close());
  return {root,engine,store,model,saved,snapshot,scope,authority,call,get host(){return host;},async restart(){await host.close();host=await new SceanHost({engine,root:join(root,'host')}).init();},async offer(){await host.startFromStudio({snapshot,authoringSessionId:scope.authoringSessionId,generation:scope.generation});return call('openingOffer');},choice:o=>({offerId:o.offerId,cardId:o.cardId,revision:o.revision,snapshotHash:o.snapshotHash,openingIndex:0,playerName:'合成旅人'})};
}

test('new-Run chapter defaults: system values, validation and full range',async t=>{
  const f=await fixture(t);
  const d=await f.call('chapterDefaults');
  assert.equal(d.revision,0);assert.deepEqual(d.settings,{autoEnabled:true,tokenThreshold:16000,bufferTurns:6,detail:'auto'});assert.deepEqual(d.system,d.settings);
  for(const bad of [{autoEnabled:true,tokenThreshold:3999,bufferTurns:6,detail:'auto'},{autoEnabled:true,tokenThreshold:100001,bufferTurns:6,detail:'auto'},{autoEnabled:true,tokenThreshold:16000,bufferTurns:51,detail:'auto'},{autoEnabled:'yes',tokenThreshold:16000,bufferTurns:6,detail:'auto'},{autoEnabled:true,tokenThreshold:16000,bufferTurns:6,detail:'long'},{autoEnabled:true,tokenThreshold:16000,bufferTurns:6,detail:'auto',extra:1}])
    await assert.rejects(f.call('chapterDefaultsSave',{settings:bad,expectedRevision:0,operationId:'bad-'+Math.random().toString(36).slice(2)}),code('INVALID_CHAPTER_SETTINGS'));
  const max=await f.call('chapterDefaultsSave',{settings:{autoEnabled:true,tokenThreshold:100000,bufferTurns:50,detail:'precise'},expectedRevision:0,operationId:'max-range'});
  assert.equal(max.revision,1);assert.equal(max.settings.tokenThreshold,100000);
  await assert.rejects(f.call('chapterDefaultsSave',{settings:{autoEnabled:false,tokenThreshold:4000,bufferTurns:0,detail:'concise'},expectedRevision:0,operationId:'stale'}),code('VERSION_CONFLICT'));
  // Idempotent replay of the same operation returns the same record.
  assert.equal((await f.call('chapterDefaultsSave',{settings:{autoEnabled:true,tokenThreshold:100000,bufferTurns:50,detail:'precise'},expectedRevision:0,operationId:'max-range'})).revision,1);
});

test('new-Run chapter defaults require an authorized operator',async t=>{
  const f=await fixture(t);
  const denied=await f.host.request({action:'chapterDefaultsSave',settings:{autoEnabled:true,tokenThreshold:20000,bufferTurns:6,detail:'auto'},expectedRevision:0,operationId:'no-auth'},undefined,{principal:'x',allowGlobalSettings:false});
  assert.equal(denied.ok,false);assert.equal(denied.error.code,'CHAPTER_DEFAULTS_DENIED');
});

test('saved defaults seed only Runs created afterwards; existing Runs are untouched; values survive restart and reload',async t=>{
  const f=await fixture(t);
  const before=await f.call('openingStart',f.choice(await f.offer()));
  const beforeRun=await f.store.read(before.runId);
  assert.deepEqual(chapterSummaryView(beforeRun).settings,{schemaVersion:1,version:0,operationId:null,autoEnabled:true,tokenThreshold:16000,bufferTurns:6,detail:'auto'});
  const settings={autoEnabled:true,tokenThreshold:42000,bufferTurns:9,detail:'concise'};
  await f.call('chapterDefaultsSave',{settings,expectedRevision:0,operationId:'defaults-one'});
  await f.restart();
  assert.deepEqual((await f.call('chapterDefaults')).settings,settings);
  const after=await f.call('openingStart',f.choice(await f.offer()));
  const afterRun=await f.store.read(after.runId);
  // Non-system defaults are the Run's first recorded settings operation; the
  // version-0 creation seed stays the canonical system seed.
  assert.deepEqual(chapterSummaryView(afterRun).settings,{schemaVersion:1,version:1,operationId:'new-run-defaults-1',...settings});
  assert.equal(afterRun.narrative.operations['new-run-defaults-1'].kind,'chapter_settings');
  assert.equal(validateNarrative(afterRun),true);
  assert.ok(afterRun.chapterSettlement,'auto-enabled seed keeps the settlement ledger');
  // The earlier Run still carries its own seed.
  assert.deepEqual(chapterSummaryView(await f.store.read(before.runId)).settings.tokenThreshold,16000);
  // Reloading through the Host's canonical validation succeeds for the new seed.
  const view=await f.call('chapterStatus',{runId:after.runId});assert.equal(view.settings.tokenThreshold,42000);
});

test('defaults with auto off seed an off Run without a settlement ledger',async t=>{
  const f=await fixture(t);
  await f.call('chapterDefaultsSave',{settings:{autoEnabled:false,tokenThreshold:30000,bufferTurns:2,detail:'auto'},expectedRevision:0,operationId:'off'});
  const r=await f.call('openingStart',f.choice(await f.offer()));const run=await f.store.read(r.runId);
  assert.equal(run.narrative.chapterSettings.autoEnabled,false);assert.equal(run.narrative.chapterSettings.tokenThreshold,30000);assert.equal(run.chapterSettlement,undefined);assert.equal(validateNarrative(run),true);
  // System-equal defaults need no extra operation.
  const g=await fixture(t);const plainRun=await g.store.read((await g.call('openingStart',g.choice(await g.offer()))).runId);assert.equal(plainRun.narrative.chapterSettings.version,0);assert.deepEqual(Object.keys(plainRun.narrative.operations),[]);
});

test('seed helper keeps the historical boolean contract and rejects non-boolean seeds',()=>{
  assert.deepEqual(newRunChapterSettings(),{schemaVersion:1,version:0,operationId:null,autoEnabled:true,tokenThreshold:16000,bufferTurns:6,detail:'auto'});
  assert.equal(newRunChapterSettings(false).autoEnabled,false);
  assert.throws(()=>newRunChapterSettings({autoEnabled:true,tokenThreshold:20000,bufferTurns:6,detail:'auto'}),{code:'INVALID_CHAPTER_SETTINGS'});
  assert.deepEqual(validateChapterSettings({autoEnabled:true,tokenThreshold:100000,bufferTurns:50,detail:'precise'}).tokenThreshold,100000);
});

for(const boundary of ['beforeRename','afterRename']){
 test(`new Run uses its admitted defaults after interrupted ${boundary}, later global save, and restart`,async t=>{
  const f=await fixture(t);
  const original={autoEnabled:true,tokenThreshold:42000,bufferTurns:9,detail:'concise'};
  const next={autoEnabled:true,tokenThreshold:65000,bufferTurns:5,detail:'precise'};
  await f.call('chapterDefaultsSave',{settings:original,expectedRevision:0,operationId:'first-defaults'});
  const offer=await f.offer(),choice=f.choice(offer);let injected=false,attemptedRunId;
  f.store.inject=async(where,{data}={})=>{
   if(where!==boundary||injected||data?.narrative?.chapterSettings?.operationId!=='new-run-defaults-1')return;
   injected=true;attemptedRunId=data.runId;throw Object.assign(Error('Synthetic Run publication interruption'),{code:'EIO'});
  };
  await assert.rejects(f.call('openingStart',choice));assert.equal(injected,true);
  if(boundary==='beforeRename')await assert.rejects(f.store.read(attemptedRunId),code('RUN_NOT_FOUND'));
  else assert.equal((await f.store.read(attemptedRunId)).narrative.chapterSettings.tokenThreshold,42000);
  await f.call('chapterDefaultsSave',{settings:next,expectedRevision:1,operationId:'next-defaults'});
  await f.restart();
  const opened=await f.call('openingStart',choice),again=await f.call('openingStart',choice);
  assert.equal(opened.runId,attemptedRunId);assert.equal(again.runId,opened.runId);
  const saved=await f.store.read(opened.runId);
  assert.deepEqual(chapterSummaryView(saved).settings,{schemaVersion:1,version:1,operationId:'new-run-defaults-1',...original});
  assert.deepEqual(Object.keys(saved.narrative.operations),['new-run-defaults-1']);
  assert.equal(validateNarrative(saved),true);
  const later=await f.call('openingStart',f.choice(await f.offer()));
  assert.notEqual(later.runId,opened.runId);
  assert.equal((await f.store.read(later.runId)).narrative.chapterSettings.operationId,'new-run-defaults-2');
  assert.equal((await f.store.read(later.runId)).narrative.chapterSettings.tokenThreshold,65000);
 });
}
