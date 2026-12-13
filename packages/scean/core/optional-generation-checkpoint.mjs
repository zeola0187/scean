import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {safeId,hash,SceanError} from './contracts.mjs';

// One bounded, private, replaceable latest-result slot for each optional service/run.
// Contains normalized creative results only, never credential objects, tools, or prompts.
// A different request is a new generation; stale inputs cannot reuse the previous result.
export function optionalSlot(store,runId,kind){
 if(!['ideas','compass'].includes(kind))throw new SceanError('OPTIONAL_KIND_INVALID');
 if(!store.runDir||!store.atomic)return null; // read-only test adapters have no persistent port
 return join(store.runDir(safeId(runId)),kind+'-prepared.json');
}
export async function readPrepared(file,requestId,basis){
 if(!file)return null;let r;try{r=JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw new SceanError('OPTIONAL_CHECKPOINT_INVALID');}
 if(r.v!==1||r.digest!==hash([r.requestId,r.basis,r.result]))throw new SceanError('OPTIONAL_CHECKPOINT_INVALID');
 if(r.requestId!==requestId)return null;
 if(r.basis!==basis)throw new SceanError('OPTIONAL_CHECKPOINT_STALE');
 return r.result;
}
export async function stagePrepared(store,file,requestId,basis,result,signal){
 signal?.throwIfAborted();if(file)await store.atomic(file,{v:1,requestId,basis,result,digest:hash([requestId,basis,result])},{signal,maxBytes:131072});
 return result;
}
