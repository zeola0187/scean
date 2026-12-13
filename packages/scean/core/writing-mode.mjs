import {SINGLE_WRITER_SKILLS,SINGLE_DIRECTOR_SYSTEM} from './writer-workflow.mjs';
// Fixed Host-loaded original methods; no user-supplied path, import or Agent file tool.
import {readFile,lstat} from 'node:fs/promises';import path from 'node:path';
import {hash,clone,safeId,checkAbort,SceanError} from './contracts.mjs';
import {estimateContextTokens} from './context-budget.mjs';
const fail=code=>{throw new SceanError(code);};
export const WRITING_SKILLS=Object.freeze([
  {
    "id": "scene-materials",
    "stage": "director",
    "version": 2,
    "sha256": "abfd33910958a1ea778fa4ab2da3b13cb5a4715e90ec629fdb94cc68449941d3",
    "relative": "../runtime-skills/scene-materials/SKILL.md"
  },
  {
    "id": "scene-writing",
    "stage": "draft",
    "version": 3,
    "sha256": "de2a2272013772754d5709e82287562107524425839cac5f5baadee723f3aa5e",
    "relative": "../runtime-skills/scene-writing/SKILL.md"
  }
].map(row=>Object.freeze(row)));
const LEGACY_SINGLE_SKILLS=[{"id":"single-director","stage":"director","version":2,"sha256":"6a5125cb140958b76619042848e31dcf11ebe511a5629614b06038fa0b4a1518","relative":"../runtime-skills/single-director/v2.md"},{"id":"single-writer","stage":"writer","version":2,"sha256":"e6938f336717e4328429698e455d16470f9180d180002b9994d333a8eff3ad20","relative":"../runtime-skills/single-writer/v2.md"}];
const previousSingle = [
  {version:3,sha256:'dbdc1893b6fb9e9bc6ddc64a13371c13c497ccf79b2fe13d301095369a865c15',relative:'../runtime-skills/single-director/v3.md'},
  {version:4,sha256:'7f7d853cdb8cd309627fc4857ace89bc10a40d6258685504b71b55e20c79339f',relative:'../runtime-skills/single-writer/v4.md'},
];
function acceptedSkill(mode, stored, index) {
 const current=skillsForMode(mode)[index];
 // Attempt checkpoints embed the exact text, so verify v1/v5 bytes by digest
 // without loading these retired bodies for any new dispatch.
 if(mode==='materials'&&stored.version===1)return {...current,version:1,sha256:[
   '4eabc15fcd1b5d13cba351b0272271a802402860657ff4535f5529eec6d3f55b',
   'f9e8500fdc43acf7817d93baf0398d6c650d3a61221b8c4f51b5d74362edfffa',
 ][index]};
 if(mode==='materials'&&index===1&&stored.version===2)return {...current,version:2,sha256:'5ee163775ede672cf0ff54e8a3b494b9bba5f297d80fb867a11bc30e45680003',relative:'../runtime-skills/scene-writing/v2.md'};
 if(mode!=='single_writer')return current;
 if(index===1&&stored.version===8)return {...current,version:8,sha256:'e49c8e6ebf0cda151cc2582972eb3dcdba86e283580fc9ddea4e75ac50dc36be',relative:'../runtime-skills/single-writer/v8.md'};
 if(stored.version===7)return {...current,...[
  {version:7,sha256:'921b70eb9cfdef2c65ec3ae1b03921d63dcc34823825e654d0bfbd95bab2c9f6',relative:'../runtime-skills/single-director/v7.md'},
  {version:7,sha256:'0eb7ea9b4b81351a5e8da59435ef469b717a76d7ef17d091e85b615daff4bb67',relative:'../runtime-skills/single-writer/v7.md'},
 ][index]};
 if(stored.version===6)return {...current,version:6,sha256:['4e4b0269c11346592752c0cd537532a0a76d20c748d7f6a656d825833ab072ca','cca44d67d2daef63cfd4e25b48a72374e007d2d17b06a390f94aa3441aacb6a3'][index]};
 if(stored.version===5)return {...current,version:5,sha256:[
   '615a4fe5842c34ea7aabffed5d96f8a52bfea0bf8e9171ceb66ba6c53cdafff4',
   '19f934e603b957981bd52e1aeb27bdae0415103aea711cc4d9ecd1736a34b12e',
 ][index]};
 if(index===0&&stored.version===4)return {...current,version:4,sha256:'e255a773c20cb4b7ba5b153b6f782b2c8d1e9aee4d3bddd0553ad9df1f5ffdef'};
 if(stored.version===2)return LEGACY_SINGLE_SKILLS[index];
 if(stored.version===previousSingle[index].version)return {...current,...previousSingle[index]};
 if(index===1&&stored.version===3)return {...current,version:3,sha256:'34b69ee276ac74f36a5e7feb34ba0015e699f014df30f43c31bd077b93ff0d58',relative:'../runtime-skills/single-writer/v3.md'};
 return current;
}
const skillsForMode=mode=>mode==='current'?[]:mode==='materials'?WRITING_SKILLS:SINGLE_WRITER_SKILLS;
export const WRITING_MODE_VERSION=1;
export function writingModeName(mode){if(!['current','materials','single_writer'].includes(mode))fail('WRITING_MODE_UNKNOWN');return mode;}
export const defaultWritingMode=(runId,mode='single_writer')=>({schemaVersion:1,runId,revision:0,mode});
export function validateWritingMode(value,runId){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['schemaVersion','runId','revision','mode','operationId','fingerprint'].includes(k))||value.schemaVersion!==1||value.runId!==runId||!Number.isSafeInteger(value.revision)||value.revision<0)fail('WRITING_MODE_CORRUPT');
 writingModeName(value.mode);
 if(value.revision===0){if(!['current','single_writer'].includes(value.mode)||value.operationId!==undefined||value.fingerprint!==undefined)fail('WRITING_MODE_CORRUPT');}
 else{safeId(value.operationId);if(value.fingerprint!==hash({mode:value.mode,expectedRevision:value.revision-1,operationId:value.operationId}))fail('WRITING_MODE_CORRUPT');}
 return clone(value);
}
export const writingModeFile=(store,runId)=>path.join(store.runDir(runId),'writing-mode.json');
export async function readRunWritingMode(store,run,unconfiguredMode='single_writer'){
 let value=run.writingMode??defaultWritingMode(run.runId,unconfiguredMode);
 if(typeof store.runDir==='function')try{value=JSON.parse(await store.retrySharingViolation(()=>readFile(writingModeFile(store,run.runId),'utf8')));}catch(e){if(e.code!=='ENOENT')throw e;}
 return validateWritingMode(value,run.runId);
}
export async function loadWritingSkills(mode,{read=readFile,stat=lstat}={}){
 writingModeName(mode);if(mode==='current')return [];
 const result=[];
 for(const row of skillsForMode(mode)){const url=new URL(row.relative,import.meta.url);let bytes;
  try{if((await stat(url)).isSymbolicLink())fail('WRITING_SKILL_UNAVAILABLE');bytes=await read(url);}catch{fail('WRITING_SKILL_UNAVAILABLE');}
  if(bytes.length>20000||hash(bytes.toString('utf8'))!==row.sha256)fail('WRITING_SKILL_CHANGED');
  const text=bytes.toString('utf8');result.push({id:row.id,stage:row.stage,version:row.version,sha256:row.sha256,text,bytes:bytes.length,estimatedTokens:estimateContextTokens(text)});
 }return result;
}
export async function writingModeAvailability(options){
 const availability={current:{status:'available'}};
 for(const mode of ['materials','single_writer'])try{await loadWritingSkills(mode,options);availability[mode]={status:'available'};}
 catch(error){availability[mode]={status:'unavailable',code:['WRITING_SKILL_UNAVAILABLE','WRITING_SKILL_CHANGED'].includes(error.code)?error.code:'WRITING_SKILL_UNAVAILABLE'};}
 return availability;
}
const methodHash=(mode,skills)=>hash({mode,version:WRITING_MODE_VERSION,skills:skills.map(({id,stage,version,sha256})=>({id,stage,version,sha256}))});
export async function captureWritingMode(config,options){
 const skills=await loadWritingSkills(config.mode,options);return {schemaVersion:1,mode:config.mode,revision:config.revision,version:WRITING_MODE_VERSION,loading:'host_whitelist_stage_delivery',hash:methodHash(config.mode,skills),skills};
}
export function validateWritingModePin(pin){
 if(!pin||pin.schemaVersion!==1||Object.keys(pin).some(k=>!['schemaVersion','mode','revision','version','loading','hash','skills'].includes(k))||!Number.isSafeInteger(pin.revision)||pin.revision<0||pin.version!==WRITING_MODE_VERSION||pin.loading!=='host_whitelist_stage_delivery'||!Array.isArray(pin.skills))fail('WRITING_MODE_PIN_CORRUPT');
 writingModeName(pin.mode);const expected=skillsForMode(pin.mode);
 if(pin.skills.length!==expected.length)fail('WRITING_SKILL_CHANGED');
 for(let i=0;i<expected.length;i++){const a=pin.skills[i],b=acceptedSkill(pin.mode,a,i);if(Object.keys(a).some(k=>!['id','stage','version','sha256','text','bytes','estimatedTokens'].includes(k))||a.id!==b.id||a.stage!==b.stage||a.version!==b.version||a.sha256!==b.sha256||typeof a.text!=='string'||hash(a.text)!==b.sha256||a.bytes!==Buffer.byteLength(a.text,'utf8')||a.estimatedTokens!==estimateContextTokens(a.text))fail('WRITING_SKILL_CHANGED');}
 if(pin.hash!==methodHash(pin.mode,pin.skills))fail('WRITING_MODE_PIN_CORRUPT');return clone(pin);
}
export function writingModeReference(pin){const value=validateWritingModePin(pin);return {...value,skills:value.skills.map(({text,...rest})=>rest)};}
export function validateWritingModeReference(value){
 if(!value||value.schemaVersion!==1||Object.keys(value).some(k=>!['schemaVersion','mode','revision','version','loading','hash','skills'].includes(k))||!Number.isSafeInteger(value.revision)||value.revision<0||value.version!==1||value.loading!=='host_whitelist_stage_delivery'||!Array.isArray(value.skills))fail('WRITING_MODE_PIN_CORRUPT');
 writingModeName(value.mode);if(value.skills.length!==(value.mode==='current'?0:2))fail('WRITING_MODE_PIN_CORRUPT');
 for(let i=0;i<value.skills.length;i++){const a=value.skills[i],b=acceptedSkill(value.mode,a,i);if(Object.keys(a).some(k=>!['id','stage','version','sha256','bytes','estimatedTokens'].includes(k))||a.id!==b.id||a.stage!==b.stage||a.version!==b.version||a.sha256!==b.sha256||!Number.isSafeInteger(a.bytes)||a.bytes<1||!Number.isSafeInteger(a.estimatedTokens)||a.estimatedTokens<1)fail('WRITING_MODE_PIN_CORRUPT');}
 if(value.hash!==methodHash(value.mode,value.skills))fail('WRITING_MODE_PIN_CORRUPT');return value;
}
export async function saveRunWritingMode(store,{runId,mode,expectedRevision,operationId,signal}){
 safeId(runId);safeId(operationId);writingModeName(mode);
 if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||expectedRevision>=Number.MAX_SAFE_INTEGER)fail('WRITING_MODE_REVISION_REQUIRED');
 const fingerprint=hash({mode,expectedRevision,operationId});
 return store.withRunLock(runId,async()=>{checkAbort(signal);const run=await store.read(runId),current=await readRunWritingMode(store,run);
  if(current.operationId===operationId){if(current.fingerprint!==fingerprint)fail('IDEMPOTENCY_CONFLICT');return current;}
  if(current.revision!==expectedRevision)fail('VERSION_CONFLICT');
  // Verify a newly selected method before publishing, without generating anything.
  await loadWritingSkills(mode);checkAbort(signal);
  const next={schemaVersion:1,runId,revision:current.revision+1,mode,operationId,fingerprint};
  try{await store.atomic(writingModeFile(store,runId),next,{signal,commit:true});return next;}
  catch(error){let actual;try{actual=await readRunWritingMode(store,run);}catch{fail('WRITING_MODE_SAVE_UNKNOWN');}if(actual.fingerprint===fingerprint)return actual;throw error;}
 },{signal,namespace:'writing-mode'});
}
export function systemsForWritingMode(base,pin){
 if(pin.mode==='current')return {...base};
 if(pin.mode==='single_writer')return {...base,director:SINGLE_DIRECTOR_SYSTEM};
 return {...base,director:base.director+'\nSelected workflow: materials organization. The Host supplies writingSkill from a fixed packaged whitelist. Follow that stage method within all existing factual, public-brief, tool, privacy and player-agency contracts. For this mode the public brief is a relevant material inventory, not a prewritten complete plot. Tool availability and round limits are unchanged.',
 draft:base.draft+'\nSelected workflow: scene writing from the Director material inventory. writingSkill is the Host-loaded original Draft method. Use it to organize the scene within every existing factual, identity, refusal, safety and player-agency contract. The inventory and Character Advice are not already performed events. Return the ordinary draft only.'};
}
