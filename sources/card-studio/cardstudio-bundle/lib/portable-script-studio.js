import { canonical, clone, fail, pngChunk, sha, validateCard } from './codec.js';
import { checkArchitectWorkspace, workspaceDigest } from './architect-workspace.js';
import { validateCharacterCognitionSeeds } from './w01/core/contracts.mjs';
import { decodePortableScript, encodePortableScript, isPortableScript } from './portable-script-codec.mjs';

const effectiveFields=['worldRoutineDefinition','storyTimeDefinition','publicEvents','stateBlueprint','initialState','derivedFacts','frontend','chapterSummary','worldbooks','worldbookSelection'];

// The portable codec gives us a pixel-only cover, never arbitrary PNG metadata.
export function nativePortableCardBytes(card,coverPng){
  validateCard(card);
  if(!coverPng)return Buffer.from(JSON.stringify(card));
  const clean=decodePortableScript(encodePortableScript({payload:{},format:'json',coverPng})).coverPng;
  const keyword=card.spec==='chara_card_v3'?'ccv3':'chara';
  return Buffer.concat([clean.subarray(0,-12),pngChunk('tEXt',Buffer.from(keyword+'\0'+Buffer.from(JSON.stringify(card)).toString('base64'),'ascii')),clean.subarray(-12)]);
}

export function decodeLibrarySource(bytes,decodeDocument){
  if(!isPortableScript(bytes))return {decoded:decodeDocument(bytes,'card')};
  const portable=decodePortableScript(bytes);
  return {portable,decoded:decodeDocument(nativePortableCardBytes(portable.payload?.snapshot?.card,portable.coverPng),'card')};
}

export function portableRevisionFields(snapshot,worldbookDocumentId,bookLineage){
  const effective=Object.fromEntries(effectiveFields.filter(key=>Object.hasOwn(snapshot,key)).map(key=>[key,clone(snapshot[key])]));
  const portableBaseline={characters:clone(snapshot.characters),effective,...worldbookDocumentId?{worldbookDocumentId}:{},...bookLineage?{bookLineage:clone(bookLineage)}:{}};
  const result={portableBaseline,portableBaselineHash:sha(Buffer.from(canonical(portableBaseline)))};
  if(snapshot.authorBaseline){
    result.architectWorkspace=checkArchitectWorkspace({...clone(snapshot.authorBaseline),enabled:true});
    result.architectWorkspaceHash=workspaceDigest(result.architectWorkspace);
  }
  if(snapshot.characterCognitionSeeds){
    result.characterCognitionSeeds=validateCharacterCognitionSeeds(snapshot.characterCognitionSeeds,snapshot.characters);
    result.characterCognitionSeedsHash=sha(Buffer.from(canonical(result.characterCognitionSeeds)));
  }
  return result;
}
