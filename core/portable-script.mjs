import { clone,hash,safeId,SceanError,validateSnapshot } from './contracts.mjs';
import { materializeInitialState } from './state-blueprint.mjs';
import { validateInitialTemporal } from './state-operations.mjs';
import { snapshotWorldbookSources } from './worldbook.mjs';

const fields=new Set([
  'card','worldbook','worldbooks','worldbookSelection','preset','characters',
  'authorBaseline','characterCognitionSeeds','stateBlueprint','initialState','derivedFacts','frontend',
  'storyTimeDefinition','publicEvents','worldRoutineDefinition','chapterSummary',
]);
const metadata=new Set(['schemaVersion','cardId','revision','source','hash','limitations','opening']);
const own=(obj,key)=>Object.hasOwn(obj,key);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const fail=(code,message)=>{throw new SceanError(code,message);};
const forbiddenKey=/^(?:api(?:access)?keys?|access(?:token|key)|refreshtoken|idtoken|bearertoken|privatekey|clientsecret|password|passwd|credential(?:s|file)?|authorization|proxyauthorization|cookies?|sessioncookie|(?:(?:runtime|model|provider|account)?(?:authorization|credentials|config|settings))|model(?:routing|route|routes|selection|preferences)|stagemodelselections|providercredentials|baseurl|api(?:url|endpoint)|modelid|providerid|endpointid|keytransport|filepath|absolutepath|localpath|documentpath|profile(?:id|path|dir|root)|session(?:id|path)|run(?:id|path)|workspace(?:id|path|root))$/i;
const knownSecret=/(?:\bsk-(?:proj-|or-v1-|ant-)?[a-zA-Z0-9_-]{20,}\b|\bAIza[a-zA-Z0-9_-]{35}\b|\bgh[pousr]_[a-zA-Z0-9]{20,}\b|\bgithub_pat_[a-zA-Z0-9_]{20,}\b|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bBearer[ \t]+[a-zA-Z0-9_.=-]{20,}|-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----)/;
const environmentValue=/(?:\bfile:\/\/|\b[A-Za-z]:[\\/](?:[^\\/\s]+[\\/])+|\\\\[^\\\s]+\\[^\\\s]+|(?:^|[\s"'(])\/(?:Users|home|var\/lib|mnt|private\/var|tmp)\/[^/\s]+|(?:^|[\s"'(])(?:https?|wss?):\/\/(?:localhost|127(?:\.\d{1,3}){3}|(?:10|192\.168|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){1,3}|\[::1\]|[^/\s]*\.ts\.net)(?=[:/\s?#"'')]|$)|(?:https?|wss?):\/\/[^/\s]*@)/i;

// Do not rewrite authored content: fail explicitly if it contains data that
// cannot be transported or safely admitted. Never quote the offending value.
function validatePortableTree(root) {
  let count=0;
  const visit=(value,depth)=>{
    if(depth>96||++count>250000)fail('PORTABLE_SCRIPT_LIMIT','Script exceeds the portable data limits.');
    if(typeof value==='string'){
      if(knownSecret.test(value)||environmentValue.test(value))fail('PORTABLE_SCRIPT_ENVIRONMENT','Script contains a credential or a machine-specific reference. Remove it before transferring.');
      return;
    }
    if(value===null||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value)&&!Object.is(value,-0))return;
    if(Array.isArray(value)){for(const item of value)visit(item,depth+1);return;}
    if(!record(value))fail('PORTABLE_SCRIPT_STRUCTURE','Script data must contain plain JSON values.');
    for(const [key,child] of Object.entries(value)){
      const normal=key.replace(/[-_\s]/g,'');
      if(key==='__proto__'||key==='prototype'||key==='constructor')fail('PORTABLE_SCRIPT_STRUCTURE','Script contains an unsafe object key.');
      if(forbiddenKey.test(normal))fail('PORTABLE_SCRIPT_ENVIRONMENT','Script contains a credential or environment setting. Remove it before transferring.');
      visit(child,depth+1);
    }
  };
  visit(root,0);
}

function cardOpenings(card) {
  const data=card?.data;
  if(!record(card)||!record(data)||typeof data.name!=='string'||!data.name.trim())fail('PORTABLE_SCRIPT_CARD','Script is missing its authoring card.');
  if(typeof data.first_mes!=='string'||!Array.isArray(data.alternate_greetings)||data.alternate_greetings.some(value=>typeof value!=='string'))fail('PORTABLE_SCRIPT_OPENING','Script is missing its authored opening fields.');
  const options=[data.first_mes,...data.alternate_greetings].filter(value=>!!value.trim());
  if(!options.length)fail('PORTABLE_SCRIPT_OPENING','Specify an authored opening before transferring this script.');
  return options;
}



function validateWorldbookShapes(snapshot){
 const admit=book=>{
   if(!record(book)||!(Array.isArray(book.entries)||record(book.entries)))
     fail('PORTABLE_SCRIPT_WORLDBOOK','The script contains a missing or invalid worldbook.');
 };
 // Use Stage's own reader to respect current legacy wrappers. Check each
 // effective source, and the original worldbook even if currently shadowed.
 for(const row of snapshotWorldbookSources(snapshot))admit(row.book);
 const explicit=snapshotWorldbookSources({worldbook:snapshot.worldbook});
 if(!explicit.length&&!(Array.isArray(snapshot.worldbook)||Array.isArray(snapshot.worldbook.books)))
   fail('PORTABLE_SCRIPT_WORLDBOOK','The script contains a missing or invalid worldbook.');
 for(const row of explicit)admit(row.book);
}

function validateBookLineage(lineage){
 if(!record(lineage)||!Object.keys(lineage).length||Object.keys(lineage).some(key=>!['card','worldbook','differentRevision'].includes(key))
    || ['card','worldbook'].some(key=>own(lineage,key)&&(typeof lineage[key]!=='string'||!lineage[key].trim()||lineage[key].length>256))
    || own(lineage,'differentRevision')&&lineage.differentRevision!==true)
  fail('PORTABLE_SCRIPT_STRUCTURE','Invalid portable worldbook lineage.');
}
function portableBookLineage(snapshot){
 const source=snapshotWorldbookSources(snapshot);
 const embedded=source.find(row=>row.path==='card.data.character_book');
 const world=source.find(row=>row.path==='worldbook');
 const identity=(row,index)=>String(row.source?.documentId??row.source?.id??row.book?.id??'worldbook:'+index);
 const version=row=>row.source?.revision??row.book?.revision??row.book?.version??snapshot.revision;
 const baseline=snapshot.authorBaseline;
 const bound=[...(baseline?.records??[]).flatMap(row=>(row.dependsOn??[]).map(dep=>dep.id)),
     ...(baseline?.conditionGroups??[]).flatMap(group=>[group.fallbackEntryId,...group.variants.map(row=>row.entryId)])]
   .some(value=>typeof value==='string'&&value.startsWith('book-'));
 // Selector namespace salts only. No lookup of source files or working copies.
 const lineage={...(bound&&embedded?{card:identity(embedded,source.indexOf(embedded))}:{}),
   ...(bound&&world?{worldbook:identity(world,source.indexOf(world))}:{}),
   ...(embedded&&world&&hash(embedded.book)===hash(world.book)&&version(embedded)!==version(world)?{differentRevision:true}:{})};
 return Object.keys(lineage).length?lineage:undefined;
}
export function portableBookSource(payload,{revision}={}){
 if(payload?.bookLineage===undefined)return {};
 const lineage=payload.bookLineage;
 validateBookLineage(lineage);
 return {
   ...(lineage.card?{card:{documentId:lineage.card}}:{}),
   ...(lineage.worldbook||lineage.differentRevision?{worldbook:{
     ...(lineage.worldbook?{documentId:lineage.worldbook}:{}),
     ...(lineage.differentRevision?{revision:revision===0?1:0}:{}),
   }}:{}),
 };
}

function toLocal(payload,{ cardId,revision=1,cardSha256 }){
  safeId(cardId);
  if(!Number.isSafeInteger(revision)||revision<0||cardSha256!==undefined&&!/^[a-f0-9]{64}$/.test(cardSha256))fail('PORTABLE_SCRIPT_IDENTITY','Invalid local script identity.');
  const snapshot=clone(payload.snapshot);
  const book=portableBookSource(payload,{cardId,revision});
  const proof=value=>({cardId,revision,hash:hash(value)});
  const source={
    provider:'@local/dsh-card-studio-scean-test',
    card:{id:cardId,revision,sha256:cardSha256??hash(snapshot.card),...book.card},
    preset:{kind:'explicit_fixed_payload',hash:hash(snapshot.preset)},
    ...((payload.worldbookKind||book.worldbook)?{worldbook:{...(payload.worldbookKind?{kind:payload.worldbookKind}:{}),id:cardId,revision,hash:hash(snapshot.worldbook),...book.worldbook}}:{}),
    ...(snapshot.authorBaseline?{authorBaseline:proof(snapshot.authorBaseline)}:{}),
    ...(snapshot.characterCognitionSeeds?{characterCognition:proof(snapshot.characterCognitionSeeds)}:{}),
  };
  const fixed=validateSnapshot({...snapshot,schemaVersion:1,cardId,revision,source});
  // Same authoritative checks as published Studio scripts and a new Run.
  validateInitialTemporal(fixed,materializeInitialState(fixed.stateBlueprint,fixed.initialState,fixed.characters).state);
  return fixed;
}

/** Validate both envelope-facing fields and every functional Stage data contract. */
export function validatePortableScript(payload){
  if(!record(payload)||payload.schemaVersion!==1)fail('PORTABLE_SCRIPT_VERSION','Unsupported portable script version.');
  if(Object.keys(payload).some(key=>!['schemaVersion','worldbookKind','bookLineage','snapshot'].includes(key))||
     own(payload,'worldbookKind')&&!['embedded','saved_document'].includes(payload.worldbookKind)||
     !record(payload.snapshot)||Object.keys(payload.snapshot).some(key=>!fields.has(key))||
     !['card','worldbook','preset','characters'].every(key=>own(payload.snapshot,key))||
     !record(payload.snapshot.preset)||!(record(payload.snapshot.worldbook)||Array.isArray(payload.snapshot.worldbook)))
    fail('PORTABLE_SCRIPT_STRUCTURE','The portable script is missing required data or contains unsupported fields.');
  if(own(payload,'bookLineage'))validateBookLineage(payload.bookLineage);
  validatePortableTree(payload);
  cardOpenings(payload.snapshot.card);
  validateWorldbookShapes(payload.snapshot);
  toLocal(payload,{cardId:'portable-validation'});
  return clone(payload);
}

/** Extract only functional script authority; never project a Run or its mutable state. */
export function payloadFromSnapshot(input){
  const snapshot=validateSnapshot(input);
  if(Object.keys(snapshot).some(key=>!fields.has(key)&&!metadata.has(key)))fail('PORTABLE_SCRIPT_STRUCTURE','The snapshot contains an unsupported top-level field. Nothing was exported.');
  const options=cardOpenings(snapshot.card);
  // The opening chooser can reproduce authored choices from the frozen card;
  // a distinct frozen opening cannot be represented honestly as a clean work.
  if(snapshot.opening?.text?.trim()&&!options.includes(snapshot.opening.text))
    fail('PORTABLE_SCRIPT_OPENING','The snapshot opening does not match any authored opening. Nothing was exported.');
  const worldbookKind=snapshot.source?.worldbook?.kind;
  const bookLineage=portableBookLineage(snapshot);
  return validatePortableScript({schemaVersion:1,
    ...(['embedded','saved_document'].includes(worldbookKind)?{worldbookKind}:{}),
    ...(bookLineage?{bookLineage}:{}),
    snapshot:Object.fromEntries(Object.entries(snapshot).filter(([key])=>fields.has(key))),
  });
}

/** Rebuild provenance and hash from trusted destination-local identity, never the file. */
export function snapshotFromPayload(payload,identity={}){
  return toLocal(validatePortableScript(payload),identity);
}

