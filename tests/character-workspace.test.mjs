import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {hash} from '../core/contracts.mjs';
import {characterWorkspaceFor,recallCharacterWorkspace,requiredCharacterWork,maintainChapterCognition,applyChapterWorkspaceResults,
 pruneCharacterWorkspaces,validateCharacterWorkspaces,assertWorkspaceHistoryRetained,latestRememberedTurn} from '../core/character-workspace.mjs';
import {DurableStore} from '../adapters/store.mjs';
import {encodeRunBundle,validateRunBundle} from '../core/save-bundle.mjs';
import {SceanEngine} from '../core/engine.mjs';

const actors=[{id:'alice',name:'Alice',description:'Careful archivist'},{id:'bernard',name:'Bernard',description:'Keeps his opinions private'}];
const seed={version:1,characters:[{characterId:'alice',identity:'An archivist',entries:[{kind:'belief',text:'銅尺與藍標。'}],selfDescription:'I sort records.'},
 {characterId:'bernard',identity:'An observer',entries:[{kind:'secret',text:'Bernard-only canary'}],selfDescription:'I read in peace.'}]};
const chapterFor=(run,startTurn,endTurn,id='chapter-fixture')=>{
 const turns=run.turns.slice(startTurn-1,endTurn);
 const commitIds=turns.map(x=>x.commitId),sourceHashes=turns.map(t=>hash({commitId:t.commitId,input:t.input,body:t.body}));
 return {chapter:{id,startTurn,endTurn,commitIds,sourceHashes,sourceHash:hash({commitIds,sourceHashes})},turns};
};
const fixture=(body='The committed body is private synthetic material.')=>({runId:'run-demo',snapshot:{characters:actors,characterCognitionSeeds:seed},turns:[
 {turn:1,commitId:'commit1',commitVersion:1,input:'Now.',body,stateBefore:{},stateAfter:{},sceneSnapshot:[{actorId:'alice',position:'by the desk'}]}]});
const response=x=>({text:JSON.stringify(x),model:'synthetic-model',route:{effective:{provider:'fixture',model:'synthetic-model',reasoningEffort:'low'}}});
const accepted=(text='A recollection.')=>response({status:'complete',entries:[{kind:'experience',text}],selfDescription:'I remember the library.'});
const unchanged=()=>response({status:'no_change',entries:[],selfDescription:null});
test('owner-only seed projection and Recall reject actor-selected identity and never read another actor ID',()=>{
 const run=fixture(), own=characterWorkspaceFor(run,'alice'),other=characterWorkspaceFor(run,'bernard');
 assert.equal(own.selfDescription,'I sort records.');
 assert.equal(own.initial[0].text,'銅尺與藍標。');
 assert.equal(recallCharacterWorkspace(run,'alice',{query:'銅尺'}).items.length,1);
 assert.equal(recallCharacterWorkspace(run,'alice',{query:'Bernard-only'}).items.length,0);
 assert.equal(recallCharacterWorkspace(run,'alice',{entryId:other.initial[0].id}).status,'not_found');
 assert.equal(recallCharacterWorkspace(run,'alice',{characterId:'bernard'}).status,'invalid_request');
 assert.throws(()=>characterWorkspaceFor(run,'player'),{code:'CHARACTER_WORKSPACE_OWNER'});
 assert.deepEqual(characterWorkspaceFor(run,'alice',{maxInitialChars:0}).coverage,{initialTotal:1,initialIncluded:0,activeTotal:0,activeIncluded:0});
});
test('closed chapter source integrity, prepare without publication and deterministic source note/receipt',async()=>{
 const run=fixture(),args=chapterFor(run,1,1);
 assert.deepEqual(requiredCharacterWork({run,...args}),['alice','bernard']);
 assert.deepEqual(requiredCharacterWork({run,...args,verifiedUnaffected:['bernard']}),['alice']);
 const steps=[];const model={async generate(q){assert.equal(q.stage,'character');assert(!JSON.stringify(q.input).includes('Bernard-only'));return accepted();}};
 const pending=await maintainChapterCognition({run,characterId:'alice',...args,model,dispatchHook:async(meta,invoke)=>{steps.push(meta);return invoke();}});
 assert.equal(run.characterWorkspaces,undefined);assert.equal(steps.length,1);assert.equal(steps[0].jobKind,'remember');
 const row={characterId:'alice',...pending};
 applyChapterWorkspaceResults(run,[row]);validateCharacterWorkspaces(run);
 const saved=hash(run.characterWorkspaces);
 applyChapterWorkspaceResults(run,[row]);assert.equal(hash(run.characterWorkspaces),saved);
 assert.deepEqual(requiredCharacterWork({run,...args}),['bernard']);
 assert.equal(latestRememberedTurn(run,'alice'),1);assert.equal(characterWorkspaceFor(run,'alice').activeMemories[0].text,'A recollection.');
 await assert.rejects(maintainChapterCognition({run,characterId:'bernard',...args,turns:[{...run.turns[0],body:'fabricated'}],model}),{code:'CHARACTER_CHAPTER_SOURCE'});
});
test('no-change is a completed Remember receipt, not malformed or silent output',async()=>{
 const run=fixture(),args=chapterFor(run,1,1);
 for(const malformed of ['{}','{"status":"complete","entries":[],"selfDescription":null}','{"status":"no_change","entries":[{"kind":"secret","text":"x"}],"selfDescription":null}']){
  await assert.rejects(maintainChapterCognition({run,characterId:'alice',...args,model:{async generate(){return {text:malformed};}}}),{code:'CHARACTER_REMEMBER_RESULT_INVALID'});
 }
 const product=await maintainChapterCognition({run,characterId:'alice',...args,model:{async generate(){return unchanged();}}});
 assert.equal(product.receipt.outcome,'no_change');applyChapterWorkspaceResults(run,[{characterId:'alice',...product}]);assert.equal(latestRememberedTurn(run,'alice'),1);
});
test('Remember discards matching echoed locator; a model cannot choose or add its own provenance',async()=>{
 const run=fixture(),args=chapterFor(run,1,1),source={chapterId:args.chapter.id,firstTurn:1,lastTurn:1};
 const model=locator=>({async generate(){return response({status:'complete',entries:[{kind:'experience',text:'Only the Host sets the source.',source:locator}],selfDescription:null});}});
 const result=await maintainChapterCognition({run,characterId:'alice',...args,model:model(source)});
 assert.equal(result.workspace.revisions[0].entries[0].source,undefined);
 await assert.rejects(maintainChapterCognition({run,characterId:'alice',...args,model:model({...source,lastTurn:2})}),{code:'CHARACTER_REMEMBER_RESULT_INVALID'});
});
test('a complete memory batch may preserve self by omitting the optional replacement',async()=>{
 const run=fixture(),args=chapterFor(run,1,1),model={async generate(){return response({status:'complete',entries:[{kind:'experience',text:'The tide turned.'}]});}};
 const x=await maintainChapterCognition({run,characterId:'alice',...args,model});
 applyChapterWorkspaceResults(run,[{characterId:'alice',...x}]);validateCharacterWorkspaces(run);
 assert.equal(characterWorkspaceFor(run,'alice').selfDescription,'I sort records.');
 await assert.rejects(maintainChapterCognition({run:fixture(),characterId:'alice',...args,model:{async generate(){return response({status:'no_change',entries:[]});}}}),{code:'CHARACTER_REMEMBER_RESULT_INVALID'});
});
test('capacity batching covers exact untruncated story including surrogate pairs; undispatchable inputs fail closed',async()=>{
 const text='𠮷與🪁是故事裡的資料。'.repeat(500),run=fixture(text),args=chapterFor(run,1,1),captured=[];
 let calls=0;
 const model={async generate({input}){calls++;captured.push(...input.segments);return unchanged();}};
 await maintainChapterCognition({run,characterId:'alice',...args,model,limits:{batchTokens:3500,maxSelfChars:100}});
 assert(calls>1);
 assert.equal(captured.map(x=>x.body).join(''),text);
 assert(captured.every(x=>x.body.isWellFormed()));
 assert.deepEqual(captured.map(x=>x.offset),captured.map((x,i)=>captured.slice(0,i).reduce((n,row)=>n+Array.from(row.body).length,0)));
 await assert.rejects(maintainChapterCognition({run,characterId:'alice',...args,model:{async generate(){assert.fail('must not dispatch');}},limits:{batchTokens:100}}),{code:'CHARACTER_CHAPTER_BASE_CAPACITY'});
});
test('compaction is selected IDs with reversible archive; invalid model choices do not publish',async()=>{
 const run=fixture(),args=chapterFor(run,1,1),limits={highActiveChars:55,lowActiveChars:25};
 const model={async generate({context,input}){
  if(context.characterWorkKind==='remember')return response({status:'complete',entries:[{kind:'experience',text:'We met under a clock.'},{kind:'belief',text:'I misread a companion in a longer encounter, not a world fact.'}],selfDescription:null});
  assert.equal(input.candidates.length,2);return response({activeIds:[input.candidates[0].id]});
 }};
 const p=await maintainChapterCognition({run,...args,characterId:'alice',model,limits});
 assert.equal(p.compactionStatus,'completed');applyChapterWorkspaceResults(run,[{characterId:'alice',...p}]);
 assert.equal(characterWorkspaceFor(run,'alice').activeMemories.length,1);
 assert.equal(recallCharacterWorkspace(run,'alice',{query:'misread'}).items.length,1);
 const bad=fixture();
 await assert.rejects(maintainChapterCognition({run:bad,...args,characterId:'alice',limits,
  model:{async generate(q){if(q.context.characterWorkKind==='compaction')return response({activeIds:['forged']});return model.generate(q);}}}),{code:'CHARACTER_COMPACTION_RESULT_INVALID'});
 assert.equal(bad.characterWorkspaces,undefined);
});
test('a valid over-budget selection receives one bounded same-model correction, not automatic deletion',async()=>{
 const run=fixture(),args=chapterFor(run,1,1),dispatches=[];
 const model={async generate({input,context}){
  if(context.characterWorkKind==='remember') return response({status:'complete',entries:[{kind:'experience',text:'alpha'.repeat(8)},{kind:'belief',text:'beta'.repeat(9)}],selfDescription:null});
  const [a,b]=input.candidates;
  if(!input.correction)return response({activeIds:[a.id,b.id]});
  assert.deepEqual(input.correction,{reason:'selection_over_budget',previousActiveIds:[a.id,b.id],selectedChars:76,mustRemoveAtLeast:36});
  return response({activeIds:[a.id]});
 }};
 const x=await maintainChapterCognition({run,characterId:'alice',...args,model,limits:{highActiveChars:60,lowActiveChars:40},dispatchHook:async(meta,run)=>{dispatches.push([meta.jobKind,meta.part]);return run();}});
 assert.deepEqual(dispatches,[['remember',1],['compaction',1],['compaction',2]]);
 assert.equal(x.workspace.revisions[0].entries.length,2);assert.equal(x.workspace.revisions[0].activeIds.length,1);
 applyChapterWorkspaceResults(run,[{characterId:'alice',...x}]);validateCharacterWorkspaces(run);
});
test('canonical source retirement rewinds working personality, preserves archive and prevents stale/foreign replay',async()=>{
 const run=fixture(),args=chapterFor(run,1,1),model={async generate(){return accepted();}};
 const r=await maintainChapterCognition({run,characterId:'alice',...args,model});
 applyChapterWorkspaceResults(run,[{characterId:'alice',...r}]);
 const after=structuredClone(run);after.turns.pop();after.retired=[{turn:1,commitId:'commit1'}];
 pruneCharacterWorkspaces(after);
 assertWorkspaceHistoryRetained(run,after);
 validateCharacterWorkspaces(after);assert.equal(after.characterWorkspaces.alice.revisions.length,1);
 assert.equal(characterWorkspaceFor(after,'alice').selfDescription,'I sort records.');
 assert.equal(recallCharacterWorkspace(after,'alice',{query:'recollection'}).items.length,0);
 assert.throws(()=>applyChapterWorkspaceResults(after,[{characterId:'alice',...r}]),{code:'CHARACTER_WORKSPACE_RESULT'});
 assert.throws(()=>applyChapterWorkspaceResults({...run,runId:'different-run',characterWorkspaces:undefined},[{characterId:'alice',...r}]),{code:'CHARACTER_WORKSPACE_RESULT'});
 assert.throws(()=>assertWorkspaceHistoryRetained(run,{...run,characterWorkspaces:{}}),{code:'CHARACTER_WORKSPACE_HISTORY_LOST'});
});
test('durable Run and portable v15 retain active and archived material and reopen exact owner view',async()=>{
 const root=await mkdtemp(join(tmpdir(),'cws-store-')),store=new DurableStore({root});
 const model={async generate({stage}){return {text:JSON.stringify({director:{sceneIntent:'Close the door.'},writer:{finalBody:'Alice put the book down.',dialogue:[]},post_stat:{time:{elapsedMinutes:5},stateChanges:[]}}[stage])};}};
 const engine=new SceanEngine({store,model,memory:{retrieve:async()=>({records:[]})}});
 const initial=await engine.createRun({runId:'fixture-cws',snapshot:{schemaVersion:1,cardId:'fixture-card',revision:1,card:{name:'Fixture'},characters:actors,preset:{},worldbook:{entries:[]},characterCognitionSeeds:seed}});
 await engine.turn({runId:initial.runId,input:'Close the door.',requestId:'req-one'});
 const before=await store.read(initial.runId),args=chapterFor(before,1,1);
 const r=await maintainChapterCognition({run:before,characterId:'alice',...args,model:{async generate(){return accepted();}}});
 const next=structuredClone(before);applyChapterWorkspaceResults(next,[{characterId:'alice',...r}]);next.version++;
 await store.withRunLock(initial.runId,()=>store.commit(initial.runId,before.version,next));
 const actual=await new DurableStore({root}).read(initial.runId);
 const portable=encodeRunBundle(actual);assert.equal(portable.schemaVersion,15);
 assert.deepEqual(characterWorkspaceFor(validateRunBundle(portable),'alice'),characterWorkspaceFor(actual,'alice'));
 const bad=structuredClone(portable);delete bad.run.characterWorkspaces;bad.manifest.sha256=hash(bad.run);
 assert.throws(()=>validateRunBundle(bad),{code:'SAVE_DOMAINS'});
 const bad2=structuredClone(portable);bad2.run.characterWorkspaces.alice.revisions[0].selfDescription='tampered';bad2.manifest.sha256=hash(bad2.run);
 assert.throws(()=>validateRunBundle(bad2),{code:'CHARACTER_WORKSPACE_HASH'});
});
