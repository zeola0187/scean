import test from 'node:test';
import assert from 'node:assert/strict';
import {payloadFromSnapshot,snapshotFromPayload,validatePortableScript} from '../core/portable-script.mjs';
import {hash,validateSnapshot} from '../core/contracts.mjs';
import {frontendProjection} from '../core/frontend.mjs';
import {materializeInitialState} from '../core/state-blueprint.mjs';
import {initializeStoryClock,DEFAULT_STORY_TIME} from '../core/story-clock.mjs';
import {savedOpenings,selectSavedOpening} from '../plugin/opening-selection.mjs';
import {normalizeStudioHandoffSnapshot} from '../plugin/studio-handoff.mjs';

function fixture(){
 const stateBlueprint={schemaVersion:1,id:'synthetic-ferry',version:1,extensionPolicy:'allow',variables:[{key:'fuel',displayName:'Fuel',scope:'world',category:'resources',type:'number',visibility:'public',unit:'L',min:0,max:100}]};
 return {
  schemaVersion:1,cardId:'unavailable-file-id',revision:37,
  source:{provider:'source-env',authoring:{sessionId:'source-session'},worldbook:{kind:'saved_document',id:'unavailable-book-id',revision:27},assetRoot:'C:\\Users\\Fictional\\private\\'},
  card:{data:{name:'Synthetic ferry',description:'The evening passage.',first_mes:'Arrive on the bank.',alternate_greetings:['','Board the last ferry.'],extensions:{scean:{presentationTheme:'neutral'}},character_book:{entries:[]}}},
  worldbook:{entries:[{id:'bell',keys:['bell'],content:'The dock bell rings at seven.'}]},
  preset:{style:'Keep the fog close.'},characters:[{id:'keeper',name:'Keeper',description:'A retired ferryman.'}],
  authorBaseline:{schemaVersion:1,commission:'Preserve the facts.',locks:['Leave the ending open.'],brief:'Let the boat creak.',records:[{id:'private-note',kind:'truth',title:'Truth',text:'The light is electric.',locked:true}],conditionGroups:[]},
  characterCognitionSeeds:{version:1,characters:[{characterId:'keeper',identity:'Keeper of the ferry.',selfDescription:'',entries:[{kind:'experience',text:'The ferry has run before midnight.'}]}]},
  worldRoutineDefinition:{schemaVersion:1,calendar:true,forum:true,medium:{id:'ferry-board',label:'Harbor board'}},
  storyTimeDefinition:DEFAULT_STORY_TIME,
  publicEvents:[],stateBlueprint,
  initialState:{schemaVersion:1,blueprintId:stateBlueprint.id,blueprintVersion:1,values:[{scope:'world',category:'resources',key:'fuel',value:90,source:{id:'initial-card',version:'r1'}}]},
  frontend:{schemaVersion:1,id:'ferry-summary',runtime:{profile:'scean-html-bindings-v1',apiMajor:1},html:'<section>Harbor panel</section>',css:'section { color: red; }',bindings:[],conditions:{},capabilities:{network:'none',worldActions:[],derivedDisplays:[]}},
 };
}

test('round-trip keeps full authored authority, regenerates local proofs, ignores selected Run opening',()=>{
 const before=fixture(),selected=selectSavedOpening(before,2);
 const payload=payloadFromSnapshot(selected);
 assert.deepEqual(payload,payloadFromSnapshot(before));
 assert.equal(payload.worldbookKind,'saved_document');
 for(const name of ['source','hash','opening','cardId','revision','schemaVersion'])assert(!Object.hasOwn(payload.snapshot,name));
 for(const value of ['source-session','unavailable-book-id','unavailable-file-id','Fictional'])assert(!JSON.stringify(payload).includes(value));
 const after=snapshotFromPayload(payload,{cardId:'new-working-copy',revision:2});
 assert.deepEqual(payloadFromSnapshot(after),payload);
 assert.equal(after.source.authorBaseline.hash,hash(before.authorBaseline));
 assert.equal(after.source.characterCognition.hash,hash(before.characterCognitionSeeds));
 assert.equal(after.source.card.id,'new-working-copy');
 assert.equal(after.source.worldbook.kind,'saved_document');
 assert.equal(normalizeStudioHandoffSnapshot(after).opening.text,before.card.data.first_mes);
 assert.deepEqual(savedOpenings(before),savedOpenings(after));
 const {state}=materializeInitialState(after.stateBlueprint,after.initialState,after.characters);
 assert.equal(state.world.resources.fuel,90);
 assert.equal(frontendProjection({runId:'new-run',snapshot:after,storyClock:initializeStoryClock(after),state,worldActivity:{occurrences:[]}}).cardId,after.cardId);
});

test('invalid versions, foreign state, credentials, machine references and unsafe panels fail closed',()=>{
 const payload=payloadFromSnapshot(fixture());
 for(const [mutate,code] of [
  [p=>p.schemaVersion=2,'PORTABLE_SCRIPT_VERSION'],
  [p=>delete p.snapshot.worldbook,'PORTABLE_SCRIPT_STRUCTURE'],
  [p=>p.snapshot.worldbook={foreignFormat:true},'PORTABLE_SCRIPT_WORLDBOOK'],
  [p=>p.snapshot.history=[], 'PORTABLE_SCRIPT_STRUCTURE'],
  [p=>p.snapshot.preset.provider={api_key:'test'},'PORTABLE_SCRIPT_ENVIRONMENT'],
  [p=>p.snapshot.card.data.description='file:///C:/Users/isolated/private.png','PORTABLE_SCRIPT_ENVIRONMENT'],
  [p=>p.snapshot.frontend.html='<script>unsafe()</script>','FRONTEND_HTML_UNSUPPORTED'],
  [p=>p.snapshot.initialState.values[0].value=101,'BLUEPRINT_VALUE_RANGE'],
 ]){
  const edited=structuredClone(payload);mutate(edited);
  assert.throws(()=>validatePortableScript(edited),{code});
 }
 const extras={...fixture(),history:[]};
 assert.throws(()=>payloadFromSnapshot(extras),{code:'PORTABLE_SCRIPT_STRUCTURE'});
 assert.throws(()=>payloadFromSnapshot({...fixture(),opening:{text:'not in the authored card'}}),{code:'PORTABLE_SCRIPT_OPENING'});
 assert.throws(()=>payloadFromSnapshot({...fixture(),hash:'wrong'}),{code:'SNAPSHOT_HASH_MISMATCH'});
 assert.equal(validateSnapshot(fixture()).cardId,'unavailable-file-id');
});


import {nativeAuthorRecords} from '../core/author-worldbook.mjs';

test('condition targets and document dependencies keep original native worldbook semantics with local storage IDs',()=>{
 const before=fixture();
 before.card.data.character_book.entries=[{id:'posted',name:'Posted rule',content:'The gate closes at noon.',constant:true}];
 const rows=nativeAuthorRecords(before),target=rows.find(row=>row.text==='The gate closes at noon.');
 const bell=rows.find(row=>row.text==='The dock bell rings at seven.');
 assert(target&&bell);
 before.authorBaseline.records[0].dependsOn=[{id:bell.id,revision:1}];
 before.authorBaseline.conditionGroups=[{id:'gate-schedule',variants:[{entryId:target.id,when:{literal:true}}]}];
 const payload=payloadFromSnapshot(before);
 assert.deepEqual(payload.bookLineage,{card:'unavailable-file-id',worldbook:'unavailable-book-id'});
 const rebuilt=snapshotFromPayload(payload,{cardId:'different-local-card',revision:129});
 assert.deepEqual(nativeAuthorRecords(rebuilt),rows);
 assert.deepEqual(payloadFromSnapshot(rebuilt),payload);
 assert.equal(rebuilt.source.card.id,'different-local-card');
 assert.deepEqual(normalizeStudioHandoffSnapshot(rebuilt).authorBaseline,before.authorBaseline);
});

