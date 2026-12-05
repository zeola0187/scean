import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { LibraryCardService } from '../cardstudio-bundle/lib/library-service.js';
import { encodePortableScript } from '../cardstudio-bundle/lib/portable-script-codec.mjs';
import { createPresetStore } from '../cardstudio-bundle/lib/preset-store.js';
import { DEFAULT_PRESET } from '../cardstudio-bundle/lib/preset-default.js';
import { syntheticCard } from './helpers/png-fixtures.js';
import { validatePortableScript } from '../../../core/portable-script.mjs';

const entry=(content,id=8)=>({id,keys:['bell'],content,enabled:true,insertion_order:0,extensions:{}});
const check=async()=>{};
function scene(){
  const card=syntheticCard(3);
  card.data.name='Synthetic ferry';
  card.data.alternate_greetings=['Return at sunset.'];
  return {schemaVersion:1,worldbookKind:'saved_document',snapshot:{
    card,worldbook:{entries:[entry('Detached worldbook source.')]},preset:{id:'test-literary-preset',instructions:'Keep the fog close.',unknown:{extension:true}},
    characters:[{id:'keeper',name:'Keeper',description:'A retired ferryman.'}],
    authorBaseline:{schemaVersion:1,commission:'Preserve the facts.',locks:['Keep facts.'],brief:'Let the boat creak.',records:[{id:'private-note',kind:'truth',title:'Truth',text:'The light is electric.',locked:true}],conditionGroups:[]},
    characterCognitionSeeds:{version:1,characters:[{characterId:'keeper',identity:'Keeper of the ferry.',selfDescription:'',entries:[{kind:'experience',text:'The ferry has run before midnight.'}]}]},
    worldRoutineDefinition:{schemaVersion:1,calendar:true,forum:false},publicEvents:[]
  }};
}
async function fixture(run){
  const base=await fs.realpath(os.tmpdir()),root=await fs.mkdtemp(path.join(base,'scean-portable-studio-'));
  const service=new LibraryCardService(root);await service.init();
  try{await run(service,root);}finally{await service.close();assert.equal(path.dirname(root),base);assert.match(path.basename(root),/^scean-portable-studio-/);await fs.rm(root,{recursive:true,force:true});}
}
const importArgs=(payload,archiveBytes,mode='edit',sessionId='portable-new-conversation')=>({payload,archiveBytes,filename:'ferry.asset.png',mode,sessionId,check,validate:validatePortableScript});

test('PNG and JSON collect, open and become independent editable native Card Studio documents',async()=>{
  for(const format of ['png','json'])await fixture(async (studio,root)=>{
    const payload=scene(),archive=encodePortableScript({payload,format});
    const collection=await studio.importPortable(importArgs(payload,archive,'collect'));
    assert.equal(collection.alreadyPresent,false);
    assert.equal((await studio.importPortable(importArgs(payload,archive,'collect'))).alreadyPresent,true);
    const rows=await studio.listPortableAssets();
    assert.deepEqual(rows.map(r=>r.assetId),[collection.assetId]);
    const item=(await studio.library.list({})).items[0];assert.equal(item.portable_script,true);
    const reviewed=await studio.readPortableAsset(collection.assetId);assert.deepEqual(reviewed,archive);
    const edited=await studio.importPortable(importArgs(payload,reviewed));
    assert.equal((await studio.selectedDocument('portable-new-conversation')).document_id,edited.id);
    const saved=await studio.read(edited.id),native=await studio.load(edited.id);
    assert.deepEqual(saved.card,payload.snapshot.card);
    assert.deepEqual(saved.portableBaseline.characters,payload.snapshot.characters);
    assert.equal(saved.portableBaseline.worldbookDocumentId,edited.worldbookDocumentId);
    assert.deepEqual(saved.portableBaseline.effective.worldRoutineDefinition,payload.snapshot.worldRoutineDefinition);
    assert.deepEqual((await studio.read(edited.worldbookDocumentId)).card.data.character_book,payload.snapshot.worldbook);
    const {enabled,...authorBaseline}=native.record.architectWorkspace;
    assert.equal(enabled,true);assert.deepEqual(authorBaseline,payload.snapshot.authorBaseline);
    assert.notEqual(native.record.characterCognitionSeedsHash,undefined);
    const preset=createPresetStore({root,defaultPreset:DEFAULT_PRESET});
    assert.deepEqual((await preset.read({documentId:edited.id,check})).preset,payload.snapshot.preset);
    assert.equal(!!await studio.coverForPortable(edited.id,0),format==='png');
    const patch=await studio.patchText(edited.id,0,'first_mes','Original','Edited');
    assert.equal(patch.revision,1);assert.match((await studio.read(edited.id)).card.data.first_mes,/Edited/);
    assert.deepEqual(await studio.readPortableAsset(collection.assetId),archive);
    await assert.rejects(()=>studio.importPortable(importArgs(payload,archive)),{code:'SESSION_CARD_MISMATCH'});
    const separate=await studio.importPortable(importArgs(payload,archive,'edit','portable-another-conversation'));
    assert.notEqual(separate.id,edited.id);
  });
});

test('Reject malformed native contracts before creating any documents and rollback failed binding',()=>fixture(async(studio,root)=>{
  const docs=path.join(root,'.cardstudio-scean','documents'), imports=path.join(root,'imports');
  const initialImports=await fs.readdir(imports);
  const payload=scene(),archive=encodePortableScript({payload,format:'json'});
  const invalid=structuredClone(payload);invalid.snapshot.card.spec='not-a-card';
  await assert.rejects(()=>studio.importPortable(importArgs(invalid,encodePortableScript({payload:invalid,format:'json'}))),{code:'CARD_VERSION'});
  assert.deepEqual(await fs.readdir(docs),[]);
  await assert.rejects(()=>studio.importPortable({...importArgs(payload,archive),validate:undefined}),{code:'PORTABLE_AUTHORITY'});
  studio.associate=async()=>{throw Object.assign(new Error('simulated publish failure'),{code:'TEST_FAIL'});};
  await assert.rejects(()=>studio.importPortable(importArgs(payload,archive)),{code:'TEST_FAIL'});
  assert.deepEqual(await fs.readdir(docs),[]);
  assert.deepEqual(await fs.readdir(imports),initialImports);
}));
