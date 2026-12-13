import {appendFile,rename,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';

const clockId=randomUUID();
const number=x=>Number.isFinite(x)&&x>=0?x:null;
const amounts=(o,keys)=>Object.fromEntries(keys.map(k=>[k,number(o?.[k])]));
const label=x=>typeof x==='string'&&/^[a-zA-Z0-9_.:/-]{1,180}$/.test(x)?x:null;
const uiFields=['sent','receipt','previewReceived','previewDisplayed','canonicalDisplayed','inputReady','chapterWaiting','chapterReleased','failed','cancelled','retryRequested'];
export function readerMetrics(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!uiFields.includes(k))||Object.values(input).some(x=>x!==null&&(number(x)===null||x>31536000000)))return null;
  return amounts(input,uiFields);
}
export function failureKind(code, status){
  if (status==='cancelled'||['CANCELLED','ABORTED'].includes(code)) return 'cancelled';
  if (status==='stale'||/STALE|SOURCE_CHANGED|EXPIRED/.test(code??'')) return 'stale_result';
  if (/TIMEOUT/.test(code??'')) return 'timeout';
  if (/BUDGET|QUOTA|DISPATCH_LIMIT|RESERVATION/.test(code??'')) return 'budget_or_quota';
  if (/^(TRANSPORT|SERVER|RATE_LIMIT|STREAM_CLOSED)$/.test(code??'')) return 'transport';
  if (/JSON|FORMAT|OUTPUT_INVALID|OUTPUT_SCHEMA|MALFORMED_RESPONSE/.test(code??'')) return 'output_format';
  if (/POST_STAT|STATE_|SETTLEMENT/.test(code??'')) return 'settlement';
  return code?'other':null;
}
const failure=(error,status)=>{const code=label(error?.code);return {code,kind:failureKind(code,status)};};
export function engineMetrics(a){
  const p=a.performance;
  const waiting=a.stageCheckpoint?.waiting;
  const used=waiting?number(a.stageCheckpoint.dispatches?.[waiting.group]??0):null;
  const limit=number(waiting?.limit);
  return {clock:'host_monotonic_ms',lifecycle:p.lifecycle,turn:number(a.turnIdentity?.turn),
    lock:p.lock,contextStart:number(p.contextStart),contextEnd:number(p.contextEnd),freeze:p.freeze??null,commit:p.commit??null,
    outcome:label(a.status),failure:failure(a.failure??a.error,a.status),
    budget:waiting?{stage:label(waiting.group),used,limit,remaining:used===null||limit===null?null:Math.max(0,limit-used)}:null,
    settlementReservations:number(a.bodyCheckpoint?.dispatchesUsed),
    characterBatch:(a.tools??[]).filter(t=>t.characterBatch).map(t=>({...amounts(t.characterBatch,['round','slot','capacity','queuedAt','startedAt','queueMs']),status:label(t.status),finishedAt:typeof t.finishedAt==='string'?Date.parse(t.finishedAt):null})),
    stages:a.stages.map((s,index)=>({index,stage:label(s.stage),status:label(s.status),start:number(s.monoStart),end:number(s.monoEnd),
      key:label(s.dispatchKey),sourceAttempt:label(s.sourceAttemptId),failure:failure(s.error,s.status),wires:(s.result?.attempts??s.attempts??[]).map((w,wireIndex)=>{
        const r=w.route??{},t=r.timing??{};
        return {jobKind:label(r.outputControl?.workKind??w.jobKind),attemptKind:wireIndex?'provider_attempt_after_first':'first_provider_attempt',status:label(w.status),failure:failure(w,w.status),dispatchObserved:number(t.monotonic?.dispatch)!==null,route:{provider:label(r.effective?.provider),model:label(r.effective?.model)},
          timing:amounts(t.monotonic,['queued','admitted','dispatch','firstEvent','firstReasoning','firstText','firstTool','firstBody','finish']),
          usage:amounts(r.tokenDetails,['fullInput','cacheRead','cacheWrite','uncachedInput','reasoning','nonReasoningOutput','output','total','costUsd'])};
      })})),manualResume:!!a.resumedFromAttemptId,writerRejected:!!a.stageCheckpoint?.writerRejection};
}
export class PerformanceReceipts{
  constructor(root,{maxBytes=2*1024*1024,environment='unspecified'}={}){this.file=join(root,'stage-performance.jsonl');this.maxBytes=maxBytes;this.environment=label(environment);this.tail=Promise.resolve();this.pending=0;this.dropped=0;this.sequence=0;this.rotation=0;this.receiptStream=randomUUID();}
  add(origin,record,data){
    if(!record.operationId)return;
    const sequence=++this.sequence;
    if(this.pending>=32){this.dropped++;return;}
    const row={version:2,origin,hostClock:clockId,receiptStream:this.receiptStream,sequence,observedAt:new Date().toISOString(),environment:this.environment,runId:label(record.runId),operationId:label(record.operationId),requestId:label(record.requestId),attemptId:label(record.attemptId),kind:label(record.kind),data};
    this.pending++;
    this.tail=this.tail.then(async()=>{
      const size=await stat(this.file).then(s=>s.size,e=>{if(e.code==='ENOENT')return 0;throw e;});
      const line=rotation=>JSON.stringify({...row,rotation,droppedInProcess:this.dropped})+'\n';
      const bytes=Buffer.byteLength(line(this.rotation));
      if(bytes>Math.min(131072,this.maxBytes)){this.dropped++;return;}
      if(size&&size+bytes>this.maxBytes){await rename(this.file,this.file+'.1');this.rotation++;}
      await appendFile(this.file,line(this.rotation),{encoding:'utf8',mode:0o600});
    }).catch(()=>{this.dropped++;}).finally(()=>{this.pending--;});
  }
}
