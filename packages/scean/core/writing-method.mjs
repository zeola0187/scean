// Profile-owned editorial text only. No executable Skill loading or route grants.
import {readFile,lstat} from 'node:fs/promises';
import path from 'node:path';
import {hash,clone,safeId,checkAbort,SceanError} from './contracts.mjs';
const fail=code=>{throw new SceanError(code);};
const own=(v,k)=>Object.hasOwn(v,k);
const fields=(v,allowed)=>v&&typeof v==='object'&&!Array.isArray(v)&&[null,Object.prototype].includes(Object.getPrototypeOf(v))&&Object.keys(v).every(k=>allowed.includes(k));
const sequence=n=>Number.isSafeInteger(n)&&n>=0;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const idPattern=/^local-[a-z0-9][a-z0-9_-]{0,95}$/;
const BUILTIN_ID='builtin-narrative-beats', CUSTOM_ID='custom';
const BUILTIN_HASH='0c608cd23980578abf54e32f158aadf5bcc3a44daf2139705fde5ab160f18ef2';
const BUILTIN_LABEL='敘事節拍寫作法';
const ATTENTION_ID='builtin-attention-beats';
const BUILTINS=new Map([
 [BUILTIN_ID,{label:BUILTIN_LABEL,sha256:BUILTIN_HASH,bytes:1061,chars:357,file:'narrative-beats.v1.txt'}],
 [ATTENTION_ID,{label:'注意力節拍寫作法',sha256:'986904d89976d21f829f0febd51fb2d3db49d1d2c94106103250ddc89f87bcb5',bytes:2325,chars:783,file:'attention-beats.v1.txt'}],
]);
export const WRITING_METHOD_APPEND_VERSION=1;
const MAX_DOCUMENT=1024*1024, MAX_TEXT=48000, MAX_LABEL=100, MAX_METHODS=48;
const validId=id=>typeof id==='string'&&idPattern.test(id);
const validLabel=v=>typeof v==='string'&&v.length<=MAX_LABEL&&v.trim()===v&&!!v&&!/[\p{Surrogate}\p{Cc}]/u.test(v);
const validText=v=>typeof v==='string'&&!!v.trim()&&v.length<=12000&&Buffer.byteLength(v,'utf8')<=MAX_TEXT&&v[0]!=='\uFEFF'&&!/[\p{Surrogate}\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(v);
function reference(row,{custom=false}={}){
 if(!fields(row,['id','label','version','sha256'])||!(validId(row.id)||BUILTINS.has(row.id)||custom&&row.id===CUSTOM_ID)||!validLabel(row.label)||!sequence(row.version)||row.version<1||!digest(row.sha256))fail('WRITING_METHOD_CORRUPT');
 const builtin=BUILTINS.get(row.id);
 if(builtin&&(row.label!==builtin.label||row.version!==1||row.sha256!==builtin.sha256))fail('WRITING_METHOD_CORRUPT');
 if(row.id===CUSTOM_ID&&(row.label!=='自訂文字'||row.version!==1))fail('WRITING_METHOD_CORRUPT');
 return row;
}
function methodRow(row,options){
 if(!fields(row,['id','label','version','text','sha256'])||!validText(row.text)||hash(row.text)!==row.sha256)fail('WRITING_METHOD_CORRUPT');
 const {text,...ref}=row;reference(ref,options);
 return row;
}
async function builtIn(id=BUILTIN_ID){
 const builtin=BUILTINS.get(id);if(!builtin)fail('WRITING_METHOD_BUILTIN_UNAVAILABLE');
 const url=new URL('../runtime-skills/'+builtin.file,import.meta.url);
 let bytes;
 try{
  const stat=await lstat(url);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size!==builtin.bytes)fail('WRITING_METHOD_BUILTIN_CORRUPT');
  bytes=await readFile(url);
 }catch(e){if(e instanceof SceanError)throw e;fail('WRITING_METHOD_BUILTIN_UNAVAILABLE');}
 const text=bytes.toString('utf8');
 if(bytes.length!==builtin.bytes||Buffer.compare(Buffer.from(text,'utf8'),bytes)!==0||[...text].length!==builtin.chars||!text.startsWith('\n\n【')||text.endsWith('\n')||text.includes('\r')||hash(text)!==builtin.sha256)fail('WRITING_METHOD_BUILTIN_CORRUPT');
 return {id,label:builtin.label,version:1,text,sha256:builtin.sha256};
}
const catalogFile=store=>{
 if(!store.root)fail('WRITING_METHOD_STORE_REQUIRED');
 return path.join(store.root,'writing-method-library.json');
};
async function readDocument(store,file,max,code){
 try{
  const f=async()=>{
   const stat=await lstat(file);
   if(!stat.isFile()||stat.isSymbolicLink()||stat.size>max)fail(code);
   const bytes=await readFile(file);
   if(bytes.length>max)fail(code);
   return JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));
  };
  const value=await (store.retrySharingViolation?store.retrySharingViolation(f):f());
  if(value===null)fail(code);
  return value;
 }catch(e){if(e.code==='ENOENT')return null;if(e instanceof SceanError)throw e;fail(code);}
}
async function readCatalog(store){
 if(!store.root)return {schemaVersion:1,revision:0,methods:[]};
 const value=await readDocument(store,catalogFile(store),MAX_DOCUMENT,'WRITING_METHOD_LIBRARY_CORRUPT');
 if(value===null)return {schemaVersion:1,revision:0,methods:[]};
 if(!fields(value,['schemaVersion','revision','methods','operationId','fingerprint'])||value.schemaVersion!==1||!sequence(value.revision)||value.revision<1||!Array.isArray(value.methods)||value.methods.length>MAX_METHODS||!digest(value.fingerprint))fail('WRITING_METHOD_LIBRARY_CORRUPT');
 try{safeId(value.operationId);for(const row of value.methods){if(!validId(row?.id))fail('WRITING_METHOD_LIBRARY_CORRUPT');methodRow(row);}}
 catch{fail('WRITING_METHOD_LIBRARY_CORRUPT');}
 if(new Set(value.methods.map(row=>row.id)).size!==value.methods.length)fail('WRITING_METHOD_LIBRARY_CORRUPT');
 return value;
}
export async function listWritingMethods(store){
 const catalog=await readCatalog(store);
 return {schemaVersion:1,revision:catalog.revision,status:'available',...(catalog.operationId?{operationId:catalog.operationId}:{}),methods:[...await Promise.all([...BUILTINS.keys()].map(id=>builtIn(id))),...clone(catalog.methods)]};
}
export async function writingMethodLibraryView(store){
 try{return await listWritingMethods(store);}catch(e){return {schemaVersion:1,status:'unavailable',revision:null,methods:[],code:e.code??'WRITING_METHOD_LIBRARY_CORRUPT'};}
}
const requireRevision=(rev,op)=>{
 safeId(op);
 if(!sequence(rev)||rev>=Number.MAX_SAFE_INTEGER)fail('WRITING_METHOD_REVISION_REQUIRED');
};
export async function saveWritingMethod(store,{id,label,text,expectedRevision,operationId,signal}){
 requireRevision(expectedRevision,operationId);
 if(!validId(id)||!validLabel(label)||!validText(text))fail('WRITING_METHOD_INVALID');
 const fingerprint=hash({id,label,text,expectedRevision,operationId});
 return store.withRunLock('writing-method-library',async()=>{
  checkAbort(signal);
  const current=await readCatalog(store);
  if(current.operationId===operationId){
   if(current.fingerprint!==fingerprint)fail('IDEMPOTENCY_CONFLICT');
   return listWritingMethods(store);
  }
  if(current.revision!==expectedRevision)fail('VERSION_CONFLICT');
  const methods=new Map(current.methods.map(row=>[row.id,row]));
  const version=(methods.get(id)?.version??0)+1;
  if(!sequence(version))fail('WRITING_METHOD_INVALID');
  methods.set(id,{id,label,text,version,sha256:hash(text)});
  const next={schemaVersion:1,revision:current.revision+1,methods:[...methods.values()],operationId,fingerprint};
  if(next.methods.length>MAX_METHODS||Buffer.byteLength(JSON.stringify(next,null,2),'utf8')+2>MAX_DOCUMENT)fail('WRITING_METHOD_LIBRARY_LIMIT');
  // Validate the immutable package asset before a durable library write.
  await Promise.all([...BUILTINS.keys()].map(id=>builtIn(id)));
  try{await store.atomic(catalogFile(store),next,{signal,commit:true});}
  catch(e){let actual;try{actual=await readCatalog(store);}catch{fail('WRITING_METHOD_SAVE_UNKNOWN');}if(actual.operationId!==operationId||actual.fingerprint!==fingerprint)throw e;}
  return listWritingMethods(store);
 },{namespace:'writing-method-library',signal});
}
const methodFile=(store,runId)=>path.join(store.runDir(runId),'writing-method.json');
export function defaultWritingMethod(runId){
 return {schemaVersion:1,runId,revision:0,selection:'off',method:null};
}
function validateSelection(selection,method,revision,validator){
 if(selection==='off'){if(method!==null)fail('WRITING_METHOD_CORRUPT');return;}
 if(!['custom','library'].includes(selection)||revision<1)fail('WRITING_METHOD_CORRUPT');
 validator(method,{custom:selection==='custom'});
 if((method.id===CUSTOM_ID)!==(selection==='custom'))fail('WRITING_METHOD_CORRUPT');
}
const configFingerprint=(runId,revision,selection,method,operationId)=>hash({runId,expectedRevision:revision-1,selection,method,operationId});
export function validateWritingMethodConfig(v,runId){
 if(!fields(v,['schemaVersion','runId','revision','selection','method','operationId','fingerprint'])||v.schemaVersion!==1||v.runId!==runId||!sequence(v.revision)||!own(v,'method'))fail('WRITING_METHOD_CORRUPT');
 safeId(runId);
 validateSelection(v.selection,v.method,v.revision,methodRow);
 if(v.revision===0){
  if(v.selection!=='off'||own(v,'operationId')||own(v,'fingerprint'))fail('WRITING_METHOD_CORRUPT');
 }else{
  safeId(v.operationId);
  if(v.fingerprint!==configFingerprint(runId,v.revision,v.selection,v.method,v.operationId))fail('WRITING_METHOD_CORRUPT');
 }
 return clone(v);
}
export const validateWritingMethod=validateWritingMethodConfig;
export async function readRunWritingMethod(store,run){
 let v=run.writingMethod??defaultWritingMethod(run.runId);
 if(typeof store.runDir==='function'){
  const stored=await readDocument(store,methodFile(store,run.runId),MAX_TEXT*8,'WRITING_METHOD_CORRUPT');
  if(stored!==null)v=stored;
 }
 const current=validateWritingMethodConfig(v,run.runId);
 if(current.revision!==0||!store.root)return current;
 const preference=await readDocument(store,path.join(store.root,"settings","writing-method-default.json"),1024,"WRITING_METHOD_DEFAULT_CORRUPT");
 if(preference===null)return current;
 if(!fields(preference,["schemaVersion","methodId","methodVersion","sha256"])||preference.schemaVersion!==1||!BUILTINS.has(preference.methodId)||preference.methodVersion!==1||preference.sha256!==BUILTINS.get(preference.methodId).sha256)fail("WRITING_METHOD_DEFAULT_CORRUPT");
 const method=await builtIn(preference.methodId),operationId=method.id===BUILTIN_ID?"profile-default-narrative-beats-v1":"profile-default-attention-beats-v1";
 return validateWritingMethodConfig({schemaVersion:1,runId:run.runId,revision:1,selection:"library",method,operationId,fingerprint:configFingerprint(run.runId,1,"library",method,operationId)},run.runId);
}
function matches(current,request){
 const {selection,text,methodId,methodVersion,methodHash}=request;
 return current.selection===selection&&(selection==='off'||(selection==='custom'?current.method.text===text:current.method.id===methodId&&current.method.version===methodVersion&&current.method.sha256===methodHash));
}
export async function saveRunWritingMethod(store,{runId,selection,text,methodId,methodVersion,methodHash,expectedRevision,operationId,expectedLifecycleRevision=0,signal}){
 safeId(runId);requireRevision(expectedRevision,operationId);
 if(!['off','custom','library'].includes(selection)||selection==='custom'&&!validText(text)||selection!=='custom'&&text!==undefined||selection==='library'&&(!(BUILTINS.has(methodId)||validId(methodId))||!sequence(methodVersion)||methodVersion<1||!digest(methodHash))||selection!=='library'&&[methodId,methodVersion,methodHash].some(x=>x!==undefined))fail('WRITING_METHOD_INVALID');
 return store.withRunLock(runId,async()=>{
  checkAbort(signal);
  const run=await store.read(runId);
  if((run.recycle?.revision??0)!==expectedLifecycleRevision)fail('RUN_LIFECYCLE_CHANGED');
  const current=await readRunWritingMethod(store,run);
  if(current.operationId===operationId){
   if(current.revision!==expectedRevision+1||!matches(current,{selection,text,methodId,methodVersion,methodHash}))fail('IDEMPOTENCY_CONFLICT');
   return current;
  }
  if(current.revision!==expectedRevision)fail('VERSION_CONFLICT');
  let method=null;
  if(selection==='custom')method={id:CUSTOM_ID,label:'自訂文字',version:1,text,sha256:hash(text)};
  if(selection==='library'){
   method=BUILTINS.has(methodId)?await builtIn(methodId):(await readCatalog(store)).methods.find(row=>row.id===methodId);
   if(!method||method.version!==methodVersion||method.sha256!==methodHash)fail('WRITING_METHOD_SELECTION_CHANGED');
  }
  const revision=current.revision+1;
  const next={schemaVersion:1,runId,revision,selection,method,operationId,fingerprint:configFingerprint(runId,revision,selection,method,operationId)};
  try{await store.atomic(methodFile(store,runId),next,{signal,commit:true});}
  catch(e){let actual;try{actual=await readRunWritingMethod(store,run);}catch{fail('WRITING_METHOD_SAVE_UNKNOWN');}if(actual.fingerprint!==next.fingerprint)throw e;return actual;}
  return next;
 },{namespace:'writing-method',signal});
}
export function pinWritingMethod(config,{mode}={}){
 const v=validateWritingMethodConfig(config,config?.runId);
 return v.selection==='off'||mode!=='single_writer'?null:{schemaVersion:1,appendVersion:WRITING_METHOD_APPEND_VERSION,revision:v.revision,selection:v.selection,method:v.method};
}
function validatePin(v,validator){
 if(v===null)return null;
 if(!fields(v,['schemaVersion','appendVersion','revision','selection','method'])||v.schemaVersion!==1||v.appendVersion!==WRITING_METHOD_APPEND_VERSION||!sequence(v.revision)||v.revision<1||v.selection==='off')fail('WRITING_METHOD_PIN_CORRUPT');
 try{validateSelection(v.selection,v.method,v.revision,validator);}catch{fail('WRITING_METHOD_PIN_CORRUPT');}
 return clone(v);
}
export const validateWritingMethodPin=v=>validatePin(v,methodRow);
export const validateWritingMethodReference=v=>validatePin(v,reference);
export function writingMethodReference(pin){
 const v=validateWritingMethodPin(pin);
 if(!v)return null;
 const {text,...ref}=v.method;
 return {...v,method:ref};
}
export function applyWritingMethod(system,stage,payload,pin){
 if(stage!=='writer'||pin==null)return system;
 const v=validateWritingMethodPin(pin),text=v.method.text;
 return system+(BUILTINS.has(v.method.id)||text.startsWith('\n\n')?text:'\n\n'+text);
}
