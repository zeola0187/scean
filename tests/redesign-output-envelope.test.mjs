import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeModelEnvelope as norm} from '../core/model-output-envelope.mjs';
import {buildWriterHandoff} from '../core/writer-workflow.mjs';
import {projectCharacterAdvice,characterAdviceOutputContract} from '../core/character-advice.mjs';
import {backstageView} from '../core/backstage-view.mjs';
import {validateSnapshot} from '../core/contracts.mjs';
import {createAuthorState} from '../core/author-workspace.mjs';
import {historySnapshot} from '../fixtures/synthetic-history-c.mjs';
const valid=()=>characterAdviceOutputContract('alice').example;
const char=raw=>projectCharacterAdvice(norm('character',JSON.stringify(raw)).raw,{characterId:'alice'});
const dir=raw=>buildWriterHandoff(norm('post_body_director',JSON.stringify(raw)).raw,{assembly:{temporal:{policy:'post-body-v1'},recentDialogue:[],sources:{}},tools:[],snapshotHash:'fixture',turn:3});
test('Character only removes the empty private placeholder when the complete public list exists; does not move disclosures across audiences',()=>{
 const a=valid();a.internal.intendedDisclosures=[];a.intendedDisclosures=[{topic:'public',publicText:'Hello'}];
 assert.equal(norm('character',JSON.stringify(a)).normalization,'empty_private_disclosure_placeholder');assert.deepEqual(char(a).intendedDisclosures,a.intendedDisclosures);
 delete a.intendedDisclosures;assert.throws(()=>char(a),{code:'CHARACTER_ADVICE_FIELDS'});
 a.intendedDisclosures=[];a.internal.intendedDisclosures=[{topic:'secret',publicText:'secret'}];assert.throws(()=>char(a),{code:'CHARACTER_ADVICE_FIELDS'});
 a.internal.intendedDisclosures=[];a.internal.other=[];assert.throws(()=>char(a),{code:'CHARACTER_ADVICE_FIELDS'});
});
test('post-body metadata version one is not story data; no substantive extra fields or missing/wrong contracts are accepted',()=>{
 assert.equal(dir({sceneIntent:'ok',schemaVersion:1}).sceneIntent,'ok');
 for(const raw of [{sceneIntent:'ok',schemaVersion:2},{sceneIntent:'ok',writingGuidance:'new direction'},{schemaVersion:1},{sceneIntent:5,schemaVersion:1}])assert.throws(()=>dir(raw),{code:'WRITER_HANDOFF_INVALID'});
 assert.equal(norm('other','{"sceneIntent":"ok","schemaVersion":1}').normalization,undefined);
});
test('backstage uses current Architect workspace and separates private confirmed from world-public and legacy-unverified memory',()=>{
 const snapshot=validateSnapshot({...historySnapshot(),authorBaseline:{schemaVersion:1,commission:'Create.',locks:[],brief:'Plans',records:[{id:'idea',kind:'possibility',title:'Possible',text:'An idea.'},{id:'truth',kind:'truth',title:'Confirmed',text:'A fact.'}],conditionGroups:[]}});
 const memory=(kind,text)=>({text,schemaVersion:2,knowers:['kalt'],characterIds:['kalt'],access:{kind},visibility:kind==='world_public'?'public':'characters',epistemic:{kind:'fact'},credibility:'confirmed',source:{runId:'alpha',turn:1}});
 const run={runId:'alpha',version:0,head:null,turns:[],retired:[],snapshot,author:createAuthorState(snapshot),memories:[memory('private','private fact'),memory('world_public','world fact'),{text:'legacy',characterIds:['kalt'],visibility:'public'}]};
 const previous=structuredClone(run),v=backstageView(run);assert.deepEqual(run,previous);
 assert.deepEqual(v.publicMemories.map(row=>row.text),['world fact']);assert.equal(v.characters[0].memories.find(m=>m.text==='legacy').truth,'subjective');
 assert.equal(v.architect.plans.find(r=>r.id==='idea').truth,'proposal');assert.equal(v.architect.plans.find(r=>r.id==='truth').truth,'established');
});
