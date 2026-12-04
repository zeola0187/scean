import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempDisposable} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {stageWorkOutputContract,checkStageWorkOutputStructure} from '../core/work-output-contract.mjs';
import {normalizeChapterModelOutput,validateChapterPayload} from '../core/chapter-summary.mjs';
import {writerDialogueContract,decodeWriterDialogue} from '../core/dialogue.mjs';
import {postBodyOutputContract,normalizePostBodyProposal} from '../core/post-body-settlement.mjs';
import {characterAdviceOutputContract} from '../core/character-advice.mjs';
import {splitPlayerView} from '../core/player-view.mjs';
import {SceanEngine} from '../core/engine.mjs';
import {DEFAULT_STORY_TIME} from '../core/story-clock.mjs';
import {DurableStore} from '../adapters/store.mjs';

const actor={id:'sentry',name:'The guard',description:'A public synthetic guard.',publicDescription:'A public synthetic guard.'};
const actors=[actor];
const summary={title:null,summary:'The guard hands over a key.',keywords:['key'],characters:['The guard'],locations:[],plotThreads:[],emotionalTone:null};
const shape=(stage,input,context)=>stageWorkOutputContract({stage,input,context});

test('chapter-summary uses stable structure, exact local-only projections and original validator',()=>{
  const work=shape('chapter_summary',{});
  assert.equal(work.id,'chapter-summary');
  assert.equal(work.version,1);
  assert.deepEqual(work.projections,['keywords','characters','locations','plotThreads']
    .map(key=>({pointer:'/properties/'+key,keyword:'uniqueItems'})));
  assert(checkStageWorkOutputStructure(work,summary).valid);
  assert.deepEqual(validateChapterPayload(summary),summary);

  const duplicate={...summary,characters:['The guard','The guard']};
  assert.deepEqual(checkStageWorkOutputStructure(work,duplicate).errors,[
    {instancePath:'/characters',schemaPath:'/properties/characters/uniqueItems',keyword:'uniqueItems'}
  ]);
  assert.deepEqual(validateChapterPayload(normalizeChapterModelOutput(duplicate,Object.keys(summary)).value),summary);
  const wrongKind={...summary,characters:[{name:'The guard'}]};
  assert(!checkStageWorkOutputStructure(work,wrongKind).valid);
  assert.throws(()=>validateChapterPayload(wrongKind),{code:'INVALID_CHAPTER_DATA'});

  for(const [key,value] of [['keywords',Array.from({length:21},(_,i)=>'topic'+i)],['plotThreads',['x'.repeat(501)]]]){
    const bad={...summary,[key]:value};
    assert(!checkStageWorkOutputStructure(work,bad).valid);
    assert.throws(()=>validateChapterPayload(bad),{code:'INVALID_CHAPTER_DATA'});
  }
  // JSON Schema expresses nonempty strings, not the complete Host privacy
  // and source checks. It cannot silently replace the inner validator.
  const localOnly={...summary,title:'C:\\private\\story.txt'};
  assert(checkStageWorkOutputStructure(work,localOnly).valid);
  assert.throws(()=>validateChapterPayload(localOnly),{code:'INVALID_CHAPTER_DATA'});
});

test('Writer work projection does not make presentation omission fatal or mutate the prompt',()=>{
  const outputContract=writerDialogueContract(actors,null,{postBody:true});
  assert.deepEqual(outputContract.schema.required,['finalBody','dialogue']);
  const work=shape('writer',{outputContract});
  assert.deepEqual(work.schema.required,['finalBody']);
  const prose={finalBody:'The guard hands over a key.'};
  assert(checkStageWorkOutputStructure(work,prose).valid);
  assert.equal(decodeWriterDialogue(JSON.stringify(prose),{postBody:true}).status,'not_provided');
  assert(!checkStageWorkOutputStructure(work,{...prose,dialogue:[{kind:'speech',speakerId:'stranger',text:'Hello.'}]}).valid);
  assert(!checkStageWorkOutputStructure(work,{dialogue:[]}).valid);
  assert.deepEqual(outputContract.schema.required,['finalBody','dialogue']);
});

test('PostStat keeps optional playerView and the optimized evidence/repair stage contracts distinct',()=>{
  const outputContract=postBodyOutputContract(actors);
  const proposal={time:{elapsedMinutes:2},stateChanges:[],playerView:[{kind:'item',text:'The guard hands over a key.'}]};
  const legacy=shape('post_stat',{outputContract});
  assert(checkStageWorkOutputStructure(legacy,proposal).valid);
  assert.throws(()=>normalizePostBodyProposal(proposal),{code:'POST_STATE_FORMAT'});
  assert.deepEqual(normalizePostBodyProposal(splitPlayerView(proposal).proposal).time,{elapsedMinutes:2});
  assert(!checkStageWorkOutputStructure(legacy,{...proposal,time:{dayOrdinal:1,periodId:'evening',minuteOfDay:100}}).valid);
  assert(checkStageWorkOutputStructure(legacy,{time:{dayOrdinal:1},stateChanges:[]}).valid);

  const input={outputContract,evidencePolicy:{instruction:'One lookup if needed'}};
  const evidence=shape('post_stat',input);
  assert.equal(evidence.id,'post-stat-or-evidence');
  assert(checkStageWorkOutputStructure(evidence,{evidenceQuery:'Who has the key?'}).valid);
  assert(checkStageWorkOutputStructure(evidence,proposal).valid);
  assert(!checkStageWorkOutputStructure(evidence,{...proposal,evidenceQuery:'Who has the key?'}).valid);
  assert(!checkStageWorkOutputStructure(shape('post_stat',{...input,historicalEvidence:{records:[]}}),{evidenceQuery:'again'}).valid);

  const locked={...outputContract,schema:{...outputContract.schema,required:['stateChanges']}};
  const repair=shape('post_stat',{...input,correction:{previousOutput:{}},outputContract:locked});
  assert.equal(repair.id,'post-stat');
  assert(checkStageWorkOutputStructure(repair,{stateChanges:[]}).valid);
  assert(!checkStageWorkOutputStructure(repair,{evidenceQuery:'again'}).valid);
});

test('full Engine accepts a supported optional sidecar and safely drops invalid presentation data',async t=>{
  const temp=await mkdtempDisposable(join(tmpdir(),'work-contract-'));
  t.after(()=>temp.remove());
  const store=new DurableStore({root:temp.path});
  const snapshot={schemaVersion:1,cardId:'work-contract',revision:1,card:{data:{name:'Gate',description:'Synthetic gatehouse.'}},worldbook:{entries:[]},preset:{},characters:actors,
    storyTimeDefinition:{...structuredClone(DEFAULT_STORY_TIME),initial:{dayOrdinal:1,precision:'minute',minuteOfDay:600}}};
  const body='You accept a key and step inside the gate.';
  let sidecar=[{kind:'item',text:'You accept a key.',ref:{category:'equipment',key:'city_key'}}];
  const model={async generate(a){
    if(a.stage==='director')return {text:JSON.stringify({sceneIntent:'Respond to the gate interaction.'})};
    if(a.stage==='writer')return {text:JSON.stringify({finalBody:body})};
    if(a.stage==='post_stat'){
      const output={time:{elapsedMinutes:2},stateChanges:[{scope:'world',category:'equipment',key:'city_key',operation:'set',value:'held by the player'}],playerView:sidecar};
      assert.equal(checkStageWorkOutputStructure(stageWorkOutputContract(a),output).valid,Array.isArray(sidecar));
      return {text:JSON.stringify(output)};
    }
    assert.fail('Unexpected stage '+a.stage);
  }};
  const engine=new SceanEngine({store,model,memory:{retrieve:async()=>({records:[]})}});
  const run=await engine.createRun({runId:'synthetic-work-contract',snapshot});
  const request=id=>({runId:run.runId,requestId:id,input:'Accept the key and enter the gate.'});
  const first=await engine.turn(request('work-check-1'));
  assert.equal(first.status,'committed');
  let saved=await store.read(run.runId);
  assert.equal(saved.turns[0].playerView.items[0].text,'You accept a key.');
  assert.equal(saved.state.world.equipment.city_key,'held by the player');
  sidecar={notAnArray:true};
  assert.equal((await engine.turn(request('work-check-2'))).status,'committed');
  saved=await store.read(run.runId);
  assert.equal(saved.turns[1].playerView,undefined);
});

test('Character selector distinguishes consultation, Remember and Compaction across one routing role',()=>{
  const outputContract=characterAdviceOutputContract(actor.id);
  assert.equal(shape('character',{outputContract},{characterWorkKind:'consultation'}).id,'character-advice');
  assert.equal(shape('character',{outputContract},{characterWorkKind:'future-job'}),null);
  const remembered=shape('character',{outputContract:{entriesMax:2,entryChars:42,selfDescriptionChars:80}},{characterWorkKind:'remember'});
  assert.equal(remembered.id,'character-remember');
  assert(checkStageWorkOutputStructure(remembered,{status:'no_change',entries:[],selfDescription:null}).valid);
  assert(!checkStageWorkOutputStructure(remembered,{status:'complete',entries:[{kind:'secret',selfDescription:'I am afraid.'}],selfDescription:null}).valid);
  const compact=shape('character',{candidates:[{id:'known1'},{id:'known2'}]},{characterWorkKind:'compaction'});
  assert.equal(compact.id,'character-compaction');
  assert(!checkStageWorkOutputStructure(compact,{activeIds:['invented']}).valid);
  assert(!checkStageWorkOutputStructure(compact,{activeIds:['known1','known1']}).valid);
});

test('plaintext work never inherits a JSON schema by presence alone',()=>{
  for(const stage of ['draft','prose','summary','adjudicate','inspiration','chapter_rerank'])
    assert.equal(shape(stage,{outputContract:{schema:{type:'object'}}}),null);
});

test('Chapter Analysis pins allowed range and distinguishes modern no-endpoint from a real conclusion',()=>{
  const input={range:{startTurn:2,endTurn:8}};
  const base={shouldCreateChapter:true,optimalEndTurn:6,suggestedTitle:null,keywords:[],characters:[],locations:[],plotThreads:[],emotionalTone:'uncertain',significantEvents:[]};
  const modern=shape('chapter_analysis',input,{chapterAnalysisAllowsNoEndpoint:true});
  const legacy=shape('chapter_analysis',input);
  assert(checkStageWorkOutputStructure(modern,base).valid);
  assert(!checkStageWorkOutputStructure(modern,{...base,optimalEndTurn:9}).valid);
  const defer={...base,shouldCreateChapter:false,optimalEndTurn:null,keywords:null,emotionalTone:null};
  assert(checkStageWorkOutputStructure(modern,defer).valid);
  assert(!checkStageWorkOutputStructure(legacy,defer).valid);
  assert(!checkStageWorkOutputStructure(modern,{...defer,shouldCreateChapter:true}).valid);
});

test('Director Architect refusal, directional planner skip and exact repair ranges remain available',()=>{
  const handoffContract={schema:{type:'object',additionalProperties:false,required:['sceneIntent'],properties:{sceneIntent:{type:'string'}}}};
  const blocked={status:'blocked',reason:'architect_context_required'};
  const normal=shape('director',{handoffContract});
  const creative=shape('director',{handoffContract,creativeBrief:{}});
  assert(!checkStageWorkOutputStructure(normal,blocked).valid);
  assert(checkStageWorkOutputStructure(creative,blocked).valid);
  const recovery=shape('director',{handoffContract:{...handoffContract,repair:{}},creativeBrief:{}});
  assert(!checkStageWorkOutputStructure(recovery,blocked).valid);

  const planner=shape('inspiration',{}, {outputWorkKind:'inspiration_plan',outputWorkChoices:['A','B','C']});
  assert(checkStageWorkOutputStructure(planner,{selected:null,candidates:[]}).valid);
  assert(!checkStageWorkOutputStructure(planner,{selected:'A',candidates:[]}).valid);

  const bodyHash='pin',ranges=[{start:8,end:10},{start:12,end:15}];
  const repair=shape('writer_repair',{bodyHash,ranges});
  const edits=ranges.map(row=>({...row,replacement:'a'}));
  assert(checkStageWorkOutputStructure(repair,{bodyHash,edits}).valid);
  assert(!checkStageWorkOutputStructure(repair,{bodyHash,edits:[{...edits[0],start:9},edits[1]]}).valid);
  const architect=shape('architect',{authorContext:{}});
  const valid={advice:'Stay in the scene.',changes:[{id:'creative-brief',kind:'brief',action:'revise',expectedRevision:1,reason:'keep quiet',text:'New heading.'}]};
  assert(checkStageWorkOutputStructure(architect,valid).valid);
  assert(!checkStageWorkOutputStructure(architect,{...valid,changes:[{...valid.changes[0],kind:'unknown'}]}).valid);
});

