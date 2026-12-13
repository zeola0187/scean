import {open} from 'node:fs/promises';
import path from 'node:path';
import {checkAbort,hash,safeId} from './contracts.mjs';

// Private uncommitted work, never projected to an actor or promoted without normal validators.
export function characterChapterCheckpoint({store,run,settlementId,characterId,signal}){
 if(!store.runDir||!store.atomic)return null;
 const dir=path.join(store.runDir(run.runId),'chapter-work-checkpoints',safeId(settlementId),safeId(characterId));
 return ({kind,part,source,parent,system,input,spec,descriptor,routePin})=>{
  const route=descriptor?.checkpointRoute;
  if(!route?.effective?.provider||!route.effective.model||!['remember','compaction'].includes(kind)||!Number.isSafeInteger(part)||part<1)return null;
  const basis=hash([1,run.runId,run.snapshot.hash,run.head??null,settlementId,characterId,source,parent,kind,part,system,input,spec,route,descriptor.requested??null,routePin.workRoutes??null,routePin.routes.character,routePin.globalRevision??null,routePin.runRevision??null]);
  const file=path.join(dir,kind+'-'+part+'.json'), limit=256*1024;
  return {
   async read(){
    checkAbort(signal);let h;try{h=await open(file);if((await h.stat()).size>limit)return null;
     const {checksum,...body}=JSON.parse(await h.readFile({encoding:'utf8',signal}));if(body.basis!==basis||hash(body)!==checksum||typeof body.value?.text!=='string')return null;return body.value;
    }catch(e){if(e.code==='ENOENT'||e instanceof SyntaxError)return null;throw e;}finally{await h?.close();}
   },
   async write(r){
    checkAbort(signal);const actual=r?.route?.effective,control=r?.route?.outputControl;
    if(!actual||typeof r.text!=='string'||['provider','model','reasoningEffort','maxTokens'].some(k=>(actual[k]??null)!==(route.effective[k]??null))||control?.effectiveMode!==route.plan?.effectiveMode||['schemaHash','protocol','endpoint'].some(k=>route.plan?.[k]&&route.plan[k]!==control?.[k]))return;
    const value={text:r.text,model:actual.model,route:{effective:{provider:actual.provider,model:actual.model,reasoningEffort:actual.reasoningEffort??null}}};
    const body={basis,value};if(Buffer.byteLength(JSON.stringify(body))>limit-128)return;
    await store.atomic(file,{...body,checksum:hash(body)},{signal,maxBytes:limit});
   }
  };
 };
}
