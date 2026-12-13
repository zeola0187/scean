import {checkAbort,clone,hash,json,safeId,SceanError} from './contracts.mjs';

import {characterChapterCheckpoint} from './chapter-work-checkpoint.mjs';
import {chapterWorkers, transactionQueue} from './chapter-workers.mjs';

const now=()=>new Date().toISOString(), head=r=>r.head??r.turns.at(-1)?.commitId??null;
const sourceRow=t=>({commitId:t.commitId,input:t.input,body:t.body});
const failureCode=e=>typeof e?.code==='string'&&/^[A-Z][A-Z0-9_]{1,99}$/.test(e.code)?e.code
  :e?.name==='TimeoutError'?'MODEL_TIMEOUT':e?.name==='AbortError'?'CANCELLED':'CHAPTER_SETTLEMENT_FAILED';
const fail=code=>{throw new SceanError(code);};
const statuses=new Set(['pending','running','completed','failed','interrupted']);
export const freshSettlementState=()=>({schemaVersion:1,active:null,last:null});
function object(v){return v&&typeof v==='object'&&!Array.isArray(v);}
function fields(v,allowed){if(!object(v)||Object.keys(v).some(k=>!allowed.includes(k)))fail('CHAPTER_SETTLEMENT_DATA');}
function source(run,startTurn,endTurn){
  const slice=run.turns.slice(startTurn-1,endTurn),commitIds=slice.map(t=>t.commitId),sourceHashes=slice.map(t=>hash(sourceRow(t)));
  if(!Number.isSafeInteger(startTurn)||!Number.isSafeInteger(endTurn)||startTurn<1||endTurn<startTurn||slice.length!==endTurn-startTurn+1||slice.some((t,i)=>t.turn!==startTurn+i))fail('CHAPTER_SETTLEMENT_SOURCE_CHANGED');
  return {startTurn,endTurn,commitIds,sourceHashes,sourceHash:hash({commitIds,sourceHashes})};
}
function activeSource(run,s){try{return hash(source(run,s.startTurn,s.endTurn))===hash(s);}catch{return false;}}
function work(){return {status:'pending',operationId:null,error:null,attempts:0,dispatches:[],result:null,resultHash:null};}
function verifyWork(w){
  fields(w,['status','operationId','error','attempts','dispatches','result','resultHash']);
  if(!statuses.has(w.status)||!Number.isSafeInteger(w.attempts)||w.attempts<0||!Array.isArray(w.dispatches)||w.dispatches.length>16||
     (w.error!==null&&!/^[A-Z0-9_]{1,100}$/.test(w.error??''))||
     (w.result===null?w.resultHash!==null:w.resultHash!==hash(w.result))||
     (w.status==='completed')!==(w.result!==null))fail('CHAPTER_SETTLEMENT_DATA');
  if(w.operationId!==null)safeId(w.operationId);
  for(const d of w.dispatches){
    fields(d,['id','stage','jobKind','part','total','status','startedAt','finishedAt','code','model','usage','receipts']);
    safeId(d.id);if(!['running','completed','failed','interrupted'].includes(d.status)||typeof d.stage!=='string'||d.stage.length>40||!Number.isFinite(Date.parse(d.startedAt)))fail('CHAPTER_SETTLEMENT_DATA');
  }
}
export function validateSettlementState(state,run){
  if(state===undefined)return true;
  fields(state,['schemaVersion','active','last']);
  if(state.schemaVersion!==1)fail('CHAPTER_SETTLEMENT_DATA');
  if(state.active!==null){
    const a=state.active;fields(a,['id','runId','head','target','chapter','mode','title','status','failure','summary','characters','retryIds','createdAt','boundary']);
    safeId(a.id);if(a.runId!==run.runId||a.head!==head(run)||!activeSource(run,a.target)||
       !['automatic','manual','backfill'].includes(a.mode)||!['pending','running','failed','interrupted'].includes(a.status)||
       !object(a.characters)||!Array.isArray(a.retryIds)||new Set(a.retryIds).size!==a.retryIds.length||
       !Number.isFinite(Date.parse(a.createdAt)))fail('CHAPTER_SETTLEMENT_SOURCE_CHANGED');
    a.retryIds.forEach(safeId);
    if(a.boundary){
      fields(a.boundary,['chapterId','reason','endTurn','analysis','trace']);
      safeId(a.boundary.chapterId);
      if(!['model_endpoint','analysis_failed_complete_turn','no_endpoint_complete_turn'].includes(a.boundary.reason)||
        !Number.isSafeInteger(a.boundary.endTurn)||a.boundary.endTurn<a.target.startTurn||a.boundary.endTurn>a.target.endTurn||
        !object(a.boundary.analysis)||!object(a.boundary.trace))fail('CHAPTER_SETTLEMENT_DATA');
    }
    if(a.chapter){
      fields(a.chapter,['id','source']);safeId(a.chapter.id);
      if(!activeSource(run,a.chapter.source)||a.chapter.source.startTurn!==a.target.startTurn||a.chapter.source.endTurn>a.target.endTurn)fail('CHAPTER_SETTLEMENT_SOURCE_CHANGED');
    }
    verifyWork(a.summary);
    for(const [id,w] of Object.entries(a.characters)){
      safeId(id);if(!run.snapshot.characters.some(c=>c.id===id)||w.result?.characterId!==undefined&&w.result.characterId!==id)fail('CHAPTER_SETTLEMENT_DATA');
      verifyWork(w);
    }
  }
  if(state.last!==null){
    fields(state.last,['id','chapter','status','summary','characters','completedAt','retryIds']);
    if(state.last.status!=='completed'||!activeSource(run,state.last.chapter.source)||!Array.isArray(state.last.characters)||!Array.isArray(state.last.retryIds))fail('CHAPTER_SETTLEMENT_SOURCE_CHANGED');
  }
  return true;
}
export function invalidateSettlementForHistory(run){
  const s=run.chapterSettlement;if(!s)return run;
  if(s.active&&(s.active.head!==head(run)||!activeSource(run,s.active.target)))s.active=null;
  if(s.last&&!activeSource(run,s.last.chapter.source))s.last=null;
  return run;
}
export const settlementBlocks=run=>!!run.chapterSettlement?.active;
// Approval refers to exactly this settlement attempt and source, not a similarly named chapter.
export function settlementCheckpointId(a){
 if(!a||!['pending','failed','interrupted'].includes(a.status))return null;
 return 'chapter-check-'+hash([a.id,a.runId,a.head,a.target?.sourceHash??null,a.boundary?.chapterId??null,a.status,a.failure??null,a.summary.attempts,a.retryIds.length,Object.entries(a.characters).map(([id,w])=>[id,w.status,w.attempts,w.resultHash])]).slice(0,48);
}
export function settlementStatus(run){
 const s=run.chapterSettlement,a=s?.active??s?.last;
 const c=a?.chapter??null,range=c?.source??a?.target;
 if(!a)return {required:!!s,blocked:false,status:'idle',chapter:null,summary:{status:'pending'},characters:[],failure:null,retryable:false};
 const characterRows=Array.isArray(a.characters)?a.characters.map(w=>({characterId:w.characterId,status:w.status,compactionStatus:w.compactionStatus})):
   Object.entries(a.characters).map(([characterId,w])=>({characterId,status:w.status,
    compactionStatus:w.result?.compactionStatus??(w.dispatches.at(-1)?.jobKind==='compaction'&&w.dispatches.at(-1)?.status==='running'?'running':null)}));
 const failure=a.failure?{code:a.failure}:null;
 return {required:true,blocked:!!s.active,expectedCheckpointId:settlementCheckpointId(s.active),status:a.status,chapter:range?{id:c?.id??a.boundary?.chapterId??a.id,startTurn:range.startTurn,endTurn:a.boundary?.endTurn??range.endTurn}:null,
   boundaryConfirmed:!!c||!!a.boundary,summary:{status:a.summary.status},characters:clone(characterRows),failure,retryable:!!s.active&&['pending','failed','interrupted'].includes(a.status)};
}

async function update(store,runId,fn,signal){
 checkAbort(signal);
 return store.withRunLock(runId,async()=>{
   const before=await store.read(runId);if(!before.chapterSettlement)return before;
   const next=clone(before);if(fn(next)===false)return before;
   next.version=before.version+1;next.updatedAt=now();checkAbort(signal);
   let written;try{written=await store.commit(runId,before.version,next,{signal});}catch(e){
     let actual;try{actual=await store.read(runId);}catch{fail('COMMIT_OUTCOME_UNKNOWN');}
     if(actual.version!==next.version||json(actual.chapterSettlement)!==json(next.chapterSettlement))throw e;
     return actual;
   }
   return written?.runId?written:next;
 },{signal});
}
export async function beginSettlement(store,runId,{candidate,mode='automatic',chapterId=null,title=null,expectedHead,signal}={}){
 return update(store,runId,run=>{
   const s=run.chapterSettlement;
   if(s.active||!candidate)return false;
   if(expectedHead!==undefined&&head(run)!==expectedHead)fail('CHAPTER_SETTLEMENT_SOURCE_CHANGED');
   const target=source(run,candidate.startTurn,candidate.endTurn);
   const id='chapter-settle-'+hash([runId,head(run),mode,target.sourceHash,chapterId,mode==='backfill'?run.version:null]).slice(0,32);
   s.active={id,runId,head:head(run),target,chapter:chapterId?{id:chapterId,source:target}:null,mode,title,
     status:'pending',failure:null,summary:work(),characters:{},retryIds:[],createdAt:now(),boundary:null};
 },signal);
}
export async function checkpointSettlementBoundary(store,runId,{id,operationId,boundary,signal}){
 return update(store,runId,run=>{
   const a=run.chapterSettlement.active;
   if(!a||a.id!==id||a.summary.operationId!==operationId||!activeSource(run,a.target))fail('CHAPTER_SETTLEMENT_SOURCE_CHANGED');
   if(a.boundary){if(hash(a.boundary)!==hash(boundary))fail('CHAPTER_SETTLEMENT_BOUNDARY_CHANGED');return false;}
   a.boundary=clone(boundary);
 },signal);
}
export async function recoverSettlement(store,runId){
 return update(store,runId,run=>{
   const a=run.chapterSettlement.active;
   if(!a||a.status!=='running')return false;
   a.status='interrupted';a.failure='CHAPTER_SETTLEMENT_INTERRUPTED';
   for(const w of [a.summary,...Object.values(a.characters)]){
     if(w.status==='running'){w.status='interrupted';w.error='CHAPTER_DISPATCH_OUTCOME_UNKNOWN';}
     for(const d of w.dispatches)if(d.status==='running'){d.status='interrupted';d.finishedAt=now();d.code='CHAPTER_DISPATCH_OUTCOME_UNKNOWN';}
   }
 });
}
export async function executeSettlement(store,runId,{summarize,requiredActors,maintain,apply,signal,retryId,expectedCheckpointId,concurrency=2}={}){
 let acquired=false;
 const start=await update(store,runId,r=>{
   const a=r.chapterSettlement.active;if(!a)return false;
   if(retryId!==undefined){
     safeId(retryId);if(a.retryIds.includes(retryId))return false;if(!['failed','interrupted','pending'].includes(a.status))return false;
     if(expectedCheckpointId!==undefined && expectedCheckpointId!==settlementCheckpointId(a))fail('CHAPTER_CHECKPOINT_CHANGED');
     a.retryIds.push(retryId);
   } else if(a.status!=='pending')return false;
   a.status='running';a.failure=null;acquired=true;
 },signal);
 const initial=start.chapterSettlement?.active;
 if(!acquired||!initial||initial.status!=='running')return start;
 if(retryId!==undefined&&initial.retryIds.at(-1)!==retryId)return start;
 const id=initial.id;
 const transact=transactionQueue();
 const serializeRoutePin=transactionQueue();
 const save=(fn,s=signal)=>transact(()=>update(store,runId,r=>{
   const a=r.chapterSettlement.active;
   if(!a||a.id!==id||a.status!=='running'||!activeSource(r,a.target))fail('CHAPTER_SETTLEMENT_SOURCE_CHANGED');
   return fn(a,r);
 },s));
 let stage='summary';
 try{
   // Reconcile any canonical narrative receipt left by a crash before starting new work.
   let r=await save((a,run)=>{
     if(a.summary.status==='completed')return false;
     const previous=a.summary.operationId&&run.narrative?.operations?.[a.summary.operationId];
     if(previous?.status==='completed'&&previous.result?.created)return false;
     a.summary.attempts++;
     a.summary.operationId='chapter-summary-'+hash([a.id,a.summary.attempts]).slice(0,36);
     a.summary.status='running';a.summary.error=null;
   });
   if(r.chapterSettlement.active.summary.status!=='completed'){
     const row=await summarize(r,clone(r.chapterSettlement.active));
     r=await save((a,run)=>{
       const c=run.narrative?.chapters?.find(x=>x.id===row.chapterId&&x.current===true&&x.status==='completed');
       if(!c)fail('CHAPTER_SETTLEMENT_SUMMARY_MISSING');
       const found=run.narrative?.chapterSummaries?.find(x=>x.id===row.summaryId&&x.chapterId===c.id&&x.status==='completed'&&x.current===true);
       if(!found)fail('CHAPTER_SETTLEMENT_SUMMARY_MISSING');
       const src=source(run,c.startTurn,c.endTurn);
       a.chapter={id:c.id,source:src};
       const result={chapterId:c.id,operationId:a.summary.operationId,summaryId:found.id,summaryVersion:found.version,sourceHash:src.sourceHash};
       Object.assign(a.summary,{status:'completed',error:null,result,resultHash:hash(result)});
     });
   }
   stage='characters';
   let a=r.chapterSettlement.active;
   const chapter=r.narrative.chapters.find(x=>x.id===a.chapter.id);
   const turns=r.turns.slice(chapter.startTurn-1,chapter.endTurn);
   const targets=new Set(requiredActors({run:r,chapter,turns}));
   r=await save((a,run)=>{
     let changed=false;
     for(const actor of run.snapshot.characters)if(!Object.hasOwn(a.characters,actor.id)){
       safeId(actor.id);
       a.characters[actor.id]=work();changed=true;
       if(!targets.has(actor.id)){
         const result={characterId:actor.id,skipped:true,compactionStatus:'not_required'};
         Object.assign(a.characters[actor.id],{status:'completed',result,resultHash:hash(result)});
       }
     }
     return changed;
   });
   const actors=Object.keys(r.chapterSettlement.active.characters).filter(key=>r.chapterSettlement.active.characters[key].status!=='completed');
   const sourceSnapshot=r;
   await chapterWorkers(actors,concurrency,async characterId=>{
     try {
       const workOperationId=(await save(a=>{const w=a.characters[characterId];w.attempts++;w.operationId='chapter-actor-'+hash([a.id,characterId,w.attempts]).slice(0,36);w.status='running';w.error=null;})).chapterSettlement.active.characters[characterId].operationId;
       const dispatchHook=async({stage:callStage,jobKind,part,total},dispatch)=>{
         const row=(await save(a=>{
           const w=a.characters[characterId];w.dispatches=w.dispatches.slice(-15);
           const id='chapter-dispatch-'+hash([w.operationId,w.dispatches.map(d=>d.id),callStage]).slice(0,32);
           w.dispatches.push({id,stage:callStage,jobKind,part,total,status:'running',startedAt:now()});
         })).chapterSettlement.active.characters[characterId].dispatches.at(-1);
         try{
           const value=await dispatch();checkAbort(signal);
           await save(a=>{
             const d=a.characters[characterId].dispatches.find(d=>d.id===row.id);if(!d||d.status!=='running')fail('CHAPTER_DISPATCH_STALE');
             Object.assign(d,{status:'completed',finishedAt:now(),model:typeof value?.model==='string'?value.model.slice(0,160):null,
               usage:Object.fromEntries(Object.entries(value?.usage??{}).filter(([k,v])=>/^[A-Za-z_]{1,48}$/.test(k)&&Number.isFinite(v)&&v>=0)),
               receipts:(value?.attempts??[]).slice(0,8).map(x=>({requestId:typeof x?.requestId==='string'?x.requestId.slice(0,160):null,reservationId:typeof x?.reservationId==='string'?x.reservationId.slice(0,160):null,route:x?.route?.actual??null}))});
           });
           return value;
         }catch(e){await save(a=>{const d=a.characters[characterId].dispatches.find(d=>d.id===row.id);if(d?.status==='running')Object.assign(d,{status:'failed',finishedAt:now(),code:failureCode(e)});return !!d;},null).catch(()=>{});throw e;}
       };
       const result=await maintain({run:sourceSnapshot,chapter,turns,characterId,signal,dispatchHook,serializeRoutePin,workOperationId,workCheckpoint:characterChapterCheckpoint({store,run:sourceSnapshot,settlementId:id,characterId,signal})});
       checkAbort(signal);
       if(!result?.workspace||!result.receipt)fail('CHAPTER_CHARACTER_WORK_INCOMPLETE');
       await save(a=>{
         const w=a.characters[characterId],row={characterId,workspace:result.workspace,receipt:result.receipt,compactionStatus:result.compactionStatus??null};
         Object.assign(w,{status:'completed',error:null,result:clone(row),resultHash:hash(row)});
       });
     } catch(error) {
       await save(a=>{
         const w=a.characters[characterId];
         if(w.status!=='running')return false;
         w.status=signal?.aborted?'interrupted':'failed';w.error=failureCode(error);
       },null).catch(()=>{});
       throw error;
     }
   },signal);
   return await save((a,run)=>{
     const entries=Object.entries(a.characters);if(entries.some(([,w])=>w.status!=='completed'))fail('CHAPTER_CHARACTER_WORK_INCOMPLETE');
     const rows=entries.flatMap(([,w])=>w.result?.skipped?[]:[w.result]);
     apply(run,rows);
     run.chapterSettlement.last={id:a.id,chapter:clone(a.chapter),status:'completed',summary:{status:'completed',...clone(a.summary.result)},
       characters:entries.map(([characterId,w])=>({characterId,status:w.status,compactionStatus:w.result?.compactionStatus??null,receiptHash:w.resultHash,attempts:w.attempts,dispatches:clone(w.dispatches)})),completedAt:now(),retryIds:[...a.retryIds]};
     run.chapterSettlement.active=null;
   });
 }catch(e){
   // A normal error keeps the source and successful peers. Recovery never blindly redispatches.
   await update(store,runId,r=>{
     const a=r.chapterSettlement.active;if(!a||a.id!==id||a.status!=='running')return false;
     a.status=signal?.aborted?'interrupted':'failed';a.failure=failureCode(e);
     const w=stage==='summary'?a.summary:null;
     if(w&&w.status!=='completed'){w.status=a.status;w.error=a.failure;}
   }).catch(()=>{});
   throw e;
 }
}
