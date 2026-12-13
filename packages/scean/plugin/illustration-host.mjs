import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {safeId} from '../core/contracts.mjs';

const sha=s=>createHash('sha256').update(s).digest('hex');
const deny=(code,message=code)=>{throw Object.assign(new Error(message),{code});};
const modeOf=v=>['off','manual','smart'].includes(v)?v:'off';
const safePublicLabel=(label,explicit)=>typeof label==='string'&&label.length<=65&&(label.length>=2||explicit&&/^\p{Script=Han}$/u.test(label));
const publicError=code=>({
 ILLUSTRATION_NOT_CONFIGURED:'尚未設定本機生圖模型與預算。',
 ILLUSTRATION_BUDGET:'超出已授權的生圖預算。',
 ILLUSTRATION_REFERENCE_CHANGED:'參考圖已變更，請重新確認。',
 ILLUSTRATION_STALE:'正文或設定已變更，請重新整理。',
}[code]??'配圖沒有完成。可移除，或在適用時重新發起。');
const bounded=(n,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>0&&n<=max;
export function illustrationParagraphs(body){
 if(typeof body!=='string')return [];
 const end=body.search(/^[\t ]*\|[\t ]*\r?$/m),raw=end<0?body:body.slice(0,end);
 const rows=[]; let cursor=0;
 for(const m of [...raw.matchAll(/(?:\r?\n[\t ]*){2,}/g),{index:raw.length,0:''}]){
   const segment=raw.slice(cursor,m.index),left=segment.length-segment.trimStart().length;
   const text=segment.trim();
   if(text)rows.push({index:rows.length,start:cursor+left,end:cursor+left+text.length,hash:sha(text),text});
   cursor=m.index+m[0].length;
 }
 return rows;
}
const REFERENCE_LOOKBACK=6;
const sceneBreak=/^(?:[-―—*＊─]{3,}|第[一二三四五六七八九十〇\d]+[章幕])|^(?:翌日|隔日|次日|數日後|幾天後|與此同時|同一時間|另一頭|另一邊|鏡頭轉向|場景切換)/u;
const indirectMention=/(?:照片|畫像|回憶|想起|提到|聽說|傳聞|不在場|不在這裡|電話那頭|電話另一端|離開(?:房間|屋子|旅館|現場)|走出(?:房間|屋子|旅館|門外))/u;
const actorPronoun=/[她他](?![們它])/u;
function subjectIsSupported(paragraphs,p,slot,slots){
 if(sceneBreak.test(p.text)||indirectMention.test(p.text))return false;
 if(p.text.includes(slot.label))return true;
 if(!actorPronoun.test(p.text))return false;
 // Only resolve a single unambiguous public referent within the current
 // committed scene. Position still comes exclusively from the target paragraph.
 const window=paragraphs.slice(Math.max(0,p.index-REFERENCE_LOOKBACK),p.index);
 for(let i=window.length-1;i>=0;i--){
  const text=window[i].text;
  if(sceneBreak.test(text)||indirectMention.test(text))return false;
  const named=slots.filter(other=>text.includes(other.label));
  if(named.length)return named.length===1&&named[0]===slot;
 }
 return false;
}
export const ILLUSTRATION_SKILL=`你是舞台正文提交後才工作的插畫構圖助手，不是 Writer。只使用可公開正文；不新增事件、不推測真實身分或外貌、不寫正文。智慧模式只選有清楚視覺敘事價值、能定格成一張圖的片刻（可選零張）；手動只選代表本輪的一幕。選取單一段落的鏡位、主體與能看見的動作；不以重述小說為提示，不把被提及、回憶、傳聞、電話另一端的人當成出鏡者。候選人物須確實在所選段落入鏡，不能確定則不上參考圖。掛圖位置與人物辨識分開：如果選段只用「她／他」，可用本輪前文或 identityContext 裡最近同一場景的明確稱呼及連續動作確認是誰，不要把其他段落的人帶進鏡頭。style 如有指定，照該美術風格寫，不另改為照片或 3D。只回傳 JSON {"scenes":[{"paragraph":0,"prompt":"畫面與構圖","people":[0]}]}，people 只放候選清單內的編號。`;
export function parseIllustrationPlan(raw,paragraphs,slots,max){
 let value=raw;
 if(typeof raw==='string'){if(raw.length>16000)deny('ILLUSTRATION_PLAN_INVALID');try{value=JSON.parse(raw);}catch{deny('ILLUSTRATION_PLAN_INVALID');}}
 if(!value||Object.keys(value).length!==1||!Array.isArray(value.scenes)||value.scenes.length>max)deny('ILLUSTRATION_PLAN_INVALID');
 const seen=new Set();
 return value.scenes.map(row=>{
  if(!row||Object.keys(row).sort().join(',')!=='paragraph,people,prompt'||!Number.isSafeInteger(row.paragraph)||!paragraphs[row.paragraph]||seen.has(row.paragraph)||typeof row.prompt!=='string'||!row.prompt.trim()||row.prompt.length>2200||!Array.isArray(row.people)||row.people.some(x=>!Number.isSafeInteger(x)||!slots[x]))deny('ILLUSTRATION_PLAN_INVALID');
  seen.add(row.paragraph);
  const p=paragraphs[row.paragraph],unique=[...new Set(row.people)],visible=unique.filter(i=>subjectIsSupported(paragraphs,p,slots[i],slots)).map(i=>slots[i]);
  return {paragraph:p,prompt:row.prompt.trim(),slots:visible};
 }).sort((a,b)=>a.paragraph.start-b.paragraph.start);
}
function scopeOf(id){return 'run:'+safeId(id);}
const settings=s=>({mode:modeOf(s?.mode),maxPerTurn:s?.maxPerTurn??1,concurrency:s?.concurrency??1,allowReferenceImages:s?.allowReferenceImages===true,epoch:s?.epoch??0});
const canonical=(run,t)=>t&&run.turns.some(x=>x.commitId===t.commitId&&x.bodyHash===t.bodyHash)&&typeof t.body==='string'&&sha(t.body)===t.bodyHash;
const readCode=e=>typeof e?.code==='string'?e.code:'ILLUSTRATION_FAILED';

export class StageIllustrations {
 constructor({store,shared,planner,config={},now=Date.now}){
  this.store=store;this.shared=shared;this.planner=planner;this.config=config;this.now=now;this.chains=new Map();this.pending=new Map();this.closed=false;
 }
 file(runId){return join(this.store.root,'illustration-sidecars',safeId(runId)+'.json');}
 service(){return typeof this.shared==='function'?this.shared():this.shared;}
 async readSidecar(runId){
  try{const value=JSON.parse(await readFile(this.file(runId),'utf8'));if(value.schemaVersion!==1||value.runId!==runId||!Array.isArray(value.rows)||!value.settings)deny('ILLUSTRATION_STORAGE');return value;}
  catch(e){if(e.code!=='ENOENT')throw e;return {schemaVersion:1,runId,settings:settings(),rows:[]};}
 }
 // Windows readers may hold a handle that denies atomic replacement.
 async sidecarIo(runId,fn){
  const prev=this.chains.get(runId)??Promise.resolve(),next=prev.catch(()=>{}).then(fn);
  this.chains.set(runId,next);try{return await next;}finally{if(this.chains.get(runId)===next)this.chains.delete(runId);}
 }
 load(runId){return this.sidecarIo(runId,()=>this.readSidecar(runId));}
 mutate(runId,fn){return this.sidecarIo(runId,async()=>{const db=await this.readSidecar(runId);const result=await fn(db);await this.store.atomic(this.file(runId),db,{maxBytes:8*1024*1024});return result;});}
 async setSettings(runId,input){
  if(!['off','manual','smart'].includes(input.mode)||!bounded(input.maxPerTurn,this.config.maxPerTurn)||!bounded(input.concurrency,this.config.maxConcurrency)||typeof input.allowReferenceImages!=='boolean')deny('ILLUSTRATION_SETTINGS_INVALID');
  if(input.mode==='smart'&&!this.planner)deny('ILLUSTRATION_PLANNER_UNAVAILABLE','尚未設定獨立配圖規劃模型。');
  const svc=this.service();if(!svc)deny('ILLUSTRATION_NOT_CONFIGURED',publicError('ILLUSTRATION_NOT_CONFIGURED'));
  return this.mutate(runId,db=>{
   if(input.expectedEpoch!==db.settings.epoch)deny('ILLUSTRATION_STALE',publicError('ILLUSTRATION_STALE'));
   svc.setMode(runId,{mode:input.mode,maxPerTurn:input.maxPerTurn,concurrency:input.concurrency});
   db.settings={...settings(input),epoch:db.settings.epoch+1};
   for(const row of db.rows){
    if(row.removed)continue;
    const state=this.status(runId,row);
    if(state==='pending'){row.removed=true;if(row.jobId)svc.removeJob(scopeOf(runId),row.jobId);}
   }
   return {...db.settings};
  });
 }
 status(runId,row){
  if(row.removed)return 'removed';
  let job;try{if(row.jobId)job=this.service()?.getJob(scopeOf(runId),row.jobId);}catch{}
  return !job?(row.status==='planning'?'pending':row.status):({queued:'pending',dispatching:'pending',running:'pending',submitted:'pending',succeeded:'success',completed:'success',success:'success',unknown:'failed',ambiguous:'failed',failed:'failed',removed:'removed',cancelled:'removed'}[job.status]??'pending');
 }
 canRetry(runId,row,db){
  if(row.removed||row.mode!==db.settings.mode||!this.canSend()||row.mode==='smart'&&!this.planner)return false;
  if(this.pending.has(runId+':'+row.id))return false;
  try{
   const svc=this.service(),scope=scopeOf(runId);
   // A sidecar write can fail after SQLite commits a job. Fail closed if one exists.
   if(!row.jobId)return ['failed','planning'].includes(row.status)&&!svc.hasPlanJob(scope,row.id);
   const job=svc.getJob(scope,row.jobId);
   // Never resend an attempt that may already be billable.
   return job?.status==='failed'&&job.phase==='done'&&job.charged===false;
  }catch{return false;}
 }
 canSend(){return !this.closed&&this.service()&&bounded(this.config.estimatedMicros)&&this.config.imageOptions;}
 limitView(){const x=this.service()?.limits;return {maxPerTurn:Math.min(this.config.maxPerTurn??1000,x?.maxPerTurn??1000),maxConcurrency:Math.min(this.config.maxConcurrency??64,x?.maxScopeConcurrency??64)};}
 async artInfo(runId){return this.service()?.getRun(runId)??null;}
 candidates(run,t,db){
  const svc=this.service(), profile=svc?.getRun(run.runId);if(!profile)return [];
  const cast=new Map((run.snapshot.characters??[]).map(a=>[a.id,a]));
  if(run.playerIdentity?.name)cast.set('player',{id:'player',name:run.playerIdentity.name});
  const active=new Set((t?.sceneSnapshot??[]).map(x=>x.actorId));
  const fromPublication=profile.pin?(svc.readPublication(profile.pin)?.manifest?.bindings??[]):[];
  const rows=new Map(fromPublication.map(r=>[r.subjectId+':'+r.appearanceId,r]));
  for(const [k,r] of [...Object.entries(profile.overrides??{}),...Object.entries(db?.publicOverrides??{})]){
   let {subjectId,appearanceId}=r??{};
   if(!subjectId||!appearanceId){try{const parts=JSON.parse(k);if(Array.isArray(parts)&&parts.length===2)[subjectId,appearanceId]=parts;}catch{}}
   try{safeId(subjectId);safeId(appearanceId);}catch{continue;}
   const slot=subjectId+':'+appearanceId;
   if(r.mode==='disable')rows.delete(slot);
   else if(r.mode==='replace')rows.set(slot,{...r,subjectId,appearanceId});
  }
  const slots=[...rows.values()].flatMap(r=>{
   const actor=cast.get(r.subjectId);
   // Existing canonical identity metadata may encode unrevealed alias relationships.
   // Use an explicitly authorized public alias + a current Stage actor marker; no guessing.
   const label=r.publicLabel??(actor&&Object.keys(actor.identity??{}).length===0?actor.name:null);
   if(!safePublicLabel(label,!!r.publicLabel))return [];
   return [{subjectId:r.subjectId,appearanceId:r.appearanceId,label}];
  });
  const counts=new Map();for(const s of slots)counts.set(s.label,(counts.get(s.label)??0)+1);
  return slots.filter(s=>active.has(s.subjectId)&&counts.get(s.label)===1);
 }
 async override(run,input){
  const svc=this.service();if(!svc)deny('ILLUSTRATION_NOT_CONFIGURED');
  const subjectId=safeId(input.subjectId),appearanceId=safeId(input.appearanceId);
  const actor=(run.snapshot.characters??[]).find(a=>a.id===subjectId);
  const expected=subjectId==='player'?run.playerIdentity?.name:actor?.name;
  if(!expected||!['replace','inherit','disable'].includes(input.mode))deny('ILLUSTRATION_REFERENCE_INVALID');
  // A run-specific explicit visible alias, if allowed, must already be displayed
  // in the current committed narrative, never drawn from hidden persona metadata.
  const publicLabel=typeof input.publicLabel==='string'?input.publicLabel.trim():null;
  if(input.mode==='replace'&&(!safePublicLabel(publicLabel,true)||!(run.turns.at(-1)?.body?.includes(publicLabel)||Object.keys(actor?.identity??{}).length===0&&publicLabel===expected)))deny('ILLUSTRATION_ALIAS_NOT_PUBLIC');
  return this.mutate(run.runId,db=>{
   let assetId;
   if(input.mode==='replace'){
    if(typeof input.base64!=='string'||input.base64.length>14_000_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(input.base64))deny('ILLUSTRATION_IMAGE_INVALID');
    const asset=svc.importAsset({scope:scopeOf(run.runId),bytes:Buffer.from(input.base64,'base64'),source:{kind:'run-upload'}});assetId=asset.id;
   }
   svc.setOverride(run.runId,{subjectId,appearanceId,mode:input.mode,assetId});
   db.publicOverrides??={};
   if(input.mode==='inherit')delete db.publicOverrides[subjectId+':'+appearanceId];
   else db.publicOverrides[subjectId+':'+appearanceId]={subjectId,appearanceId,mode:input.mode,...(publicLabel?{publicLabel}:{})};
   db.settings.epoch++;return {updated:true};
  });
 }
 async projection(run,turns){
  const db=await this.load(run.runId),mode=db.settings.mode;
  if(mode==='off')return {settings:db.settings,available:!!this.service(),limits:this.limitView(),rows:[]};
  const byId=new Map(turns.filter(t=>canonical(run,t)).map(t=>[t.commitId,t]));
  const replaced=new Set(db.rows.filter(r=>r.replaces&&(r.replacedOriginal||this.status(run.runId,r)==='success')).map(r=>r.replaces));
  const items=db.rows.flatMap(r=>{
   if(replaced.has(r.id)||!byId.has(r.commitId)||byId.get(r.commitId).bodyHash!==r.bodyHash)return [];
   const status=this.status(run.runId,r);
   if(status==='removed')return [];
   const recoverable=r.status==='planning'&&!this.pending.has(run.runId+':'+r.id);
   return [{id:r.id,commitId:r.commitId,bodyHash:r.bodyHash,mode:r.mode,anchor:r.anchor??null,status:recoverable?'failed':status,error:status==='failed'||recoverable?publicError(r.error):null,canRetry:(status==='failed'||recoverable)&&this.canRetry(run.runId,r,db)&&(r.mode!=='manual'||run.turns.at(-1)?.commitId===r.commitId),order:r.order??0}];
  });
  // Latest successful manual image replaces only display (not durable evidence).
  const lastSuccess=new Map();for(const row of items)if(row.mode==='manual'&&row.status==='success')lastSuccess.set(row.commitId,row.id);
  return {settings:db.settings,available:!!this.service(),limits:this.limitView(),rows:items.filter(r=>r.mode!=='manual'||r.status!=='success'||lastSuccess.get(r.commitId)===r.id)};
 }
 check(run,request){
  const t=run.turns.at(-1);
  if(!canonical(run,t)||t.commitId!==request.commitId||t.bodyHash!==request.bodyHash)deny('ILLUSTRATION_STALE',publicError('ILLUSTRATION_STALE'));
  return t;
 }
 schedule(run,t){
  if(!this.canSend()||!this.planner||!canonical(run,t))return;
  void this.load(run.runId).then(db=>db.settings.mode==='smart'?this.start(run,t,'smart'):null).catch(()=>{});
 }
 async retry(run,{id,commitId,bodyHash}){
  const t=run.turns.find(x=>x.commitId===commitId&&x.bodyHash===bodyHash);
  if(!canonical(run,t))deny('ILLUSTRATION_STALE',publicError('ILLUSTRATION_STALE'));
  const oldId=safeId(id), db=await this.load(run.runId), row=db.rows.find(x=>x.id===oldId);
  if(!row||row.commitId!==commitId||row.bodyHash!==bodyHash)deny('ILLUSTRATION_NOT_FOUND');
  return this.start(run,t,row.mode,undefined,oldId);
 }
 // Explicit operator redraw: use the original smart anchor and keep the
 // original image unless a replacement succeeds. Never invoked by schedule.
 async redraw(run,{id,commitId,bodyHash}){
  const t=run.turns.find(x=>x.commitId===commitId&&x.bodyHash===bodyHash);
  if(!canonical(run,t))deny('ILLUSTRATION_STALE');
  return this.start(run,t,'smart',undefined,undefined,safeId(id));
 }
 async start(run,t,mode,requestId,retryOf,redrawOf){
  const {runId}=run;
  if(!this.canSend())deny('ILLUSTRATION_NOT_CONFIGURED',publicError('ILLUSTRATION_NOT_CONFIGURED'));
  const id='scene-'+sha(JSON.stringify([runId,t.commitId,t.bodyHash,mode,redrawOf?['redraw',redrawOf]:retryOf?['retry',retryOf]:mode==='manual'?safeId(requestId):'auto']));
  const key=runId+':'+id;
  const created=await this.mutate(runId,async db=>{
   if(db.settings.mode!==mode){if(retryOf||redrawOf)deny('ILLUSTRATION_STALE',publicError('ILLUSTRATION_STALE'));return false;}
   const cur=await this.store.read(runId);
   if(!canonical(cur,t)||mode==='manual'&&cur.turns.at(-1)?.commitId!==t.commitId){if(retryOf||redrawOf)deny('ILLUSTRATION_STALE',publicError('ILLUSTRATION_STALE'));return false;}
   if(db.rows.some(r=>r.id===id)||mode==='manual'&&db.rows.some(r=>r.commitId===t.commitId&&r.mode===mode&&this.status(runId,r)==='pending'))return false;
   const old=(retryOf||redrawOf)?db.rows.find(r=>r.id===(retryOf??redrawOf)):null;
   if(redrawOf&&(!old||old.commitId!==t.commitId||old.bodyHash!==t.bodyHash||old.mode!=='smart'||!old.anchor||this.status(runId,old)!=='success'))deny('ILLUSTRATION_REDRAW_UNAVAILABLE');
   if(retryOf){
    if(!old||old.commitId!==t.commitId||old.bodyHash!==t.bodyHash||!this.canRetry(runId,old,db))deny('ILLUSTRATION_RETRY_UNAVAILABLE','這張插圖目前無法安全重試。');
    old.removed=true;
   }
   db.rows.push({id,commitId:t.commitId,bodyHash:t.bodyHash,mode,epoch:db.settings.epoch,status:'planning',anchor:old?.anchor??null,order:old?.order??0,...((redrawOf??old?.replaces)?{replaces:redrawOf??old.replaces}:{}),at:this.now()});return true;
  });
  if(created){const ctl=new AbortController();const work=Promise.resolve().then(()=>this.plan(run,t,id,mode,ctl.signal)).catch(async error=>{
   await this.mutate(runId,db=>{const row=db.rows.find(r=>r.id===id);if(row&&!row.removed&&row.status==='planning'){row.status='failed';row.error=readCode(error);}}).catch(()=>{});
  }).finally(()=>this.pending.delete(key));this.pending.set(key,{work,ctl});}
  return {id,scheduled:created};
 }
 async plan(run,t,id,mode,signal){
  const svc=this.service(), paragraphs=illustrationParagraphs(t.body).slice(0,200);
  if(!paragraphs.length)deny('ILLUSTRATION_NO_BODY');
  const db=await this.load(run.runId),row=db.rows.find(x=>x.id===id);
  if(!row||row.removed||row.epoch!==db.settings.epoch)return;
  const anchor=row.anchor, target=anchor?paragraphs[anchor.index]:null;
  if(anchor&&(!target||['hash','start','end'].some(k=>target[k]!==anchor[k])))deny('ILLUSTRATION_STALE');
  const slots=db.settings.allowReferenceImages?this.candidates(run,t,db):[],max=mode==='smart'&&!target?db.settings.maxPerTurn:1;
  const pin=(await this.artInfo(run.runId))?.pin,publishedStyle=pin?svc.readPublication(pin)?.manifest?.style:undefined;
  // Legacy fixed publications can lack art style. A host-owned, per-work
  // default applies without mutating the pin or any canonical story data.
  const defaults=this.config.styleDefaultsByWork,workId=run.snapshot.cardId;
  const fallback=defaults&&typeof workId==='string'&&Object.hasOwn(defaults,workId)?defaults[workId]:undefined;
  const style=[publishedStyle,fallback].find(s=>typeof s==='string'&&s.trim()&&s.length<=2000)?.trim();
  const toPacket=p=>({index:p.index,text:p.text});
  const packet={mode,max,paragraphs:(target?[target]:paragraphs).map(toPacket),people:slots.map((s,index)=>({index,label:s.label})),...(style?{style}:{}),...(target&&slots.length?{identityContext:paragraphs.slice(Math.max(0,target.index-REFERENCE_LOOKBACK),target.index).map(toPacket)}:{})};
  const raw=this.planner?await this.planner({system:ILLUSTRATION_SKILL,packet,signal:AbortSignal.any([signal,AbortSignal.timeout(this.config.plannerTimeoutMs??60000)])}):{scenes:[{paragraph:0,prompt:paragraphs[0].text.slice(0,1900),people:[]}]};
  signal.throwIfAborted();
  const plan=parseIllustrationPlan(raw,paragraphs,slots,max);
  if((mode==='manual'||target)&&!plan.length)deny('ILLUSTRATION_PLAN_EMPTY');
  if(target&&plan.some(p=>p.paragraph.index!==target.index))deny('ILLUSTRATION_PLAN_INVALID');
  await this.mutate(run.runId,async value=>{
   const pending=value.rows.find(x=>x.id===id),latest=await this.store.read(run.runId);
   if(!pending||pending.removed||pending.epoch!==value.settings.epoch||value.settings.mode!==mode||!canonical(latest,t)||this.closed)return;
   const estimate=this.config.estimatedMicros;
   const expiresAt=this.now()+5*60_000;
   const grant=plan.length?svc.grant({scope:scopeOf(run.runId),purpose:mode,slots:plan.map((p,i)=>({subjectId:id+'-'+i,appearanceId:'public'})),maxCount:plan.length,maxMicros:estimate*plan.length,expiresAt}):null;
   pending.removed=true;
   for(const [i,p] of plan.entries()){
    const imageId=id+'-'+i,anchor=mode==='smart'?{index:p.paragraph.index,start:p.paragraph.start,end:p.paragraph.end,hash:p.paragraph.hash}:null;
    const art={id:imageId,commitId:t.commitId,bodyHash:t.bodyHash,mode,epoch:pending.epoch,status:'pending',anchor,order:target?pending.order:i,...(pending.replaces?{replaces:pending.replaces}:{}),at:this.now()};
    value.rows.push(art);
    try{
     const visibleSlots=p.slots.slice(0,this.config.maxReferences??3).map(({subjectId,appearanceId})=>({subjectId,appearanceId}));
     const prompt=(typeof style==='string'&&style?'美術風格：'+style+'\n':'')+p.prompt;
     await svc.enqueue({id:imageId,scope:scopeOf(run.runId),purpose:mode,grantId:typeof grant==='string'?grant:(grant.id??grant.grantId),slot:{subjectId:imageId,appearanceId:'public'},prompt,visibleSlots,options:this.config.imageOptions,estimatedMicros:estimate});
     art.jobId=imageId;
    }catch(error){art.status='failed';art.error=readCode(error);}
   }
  });
 }
 async remove(run,id){
  return this.mutate(run.runId,db=>{
   const row=db.rows.find(x=>x.id===safeId(id));
   if(!row||!run.turns.some(t=>t.commitId===row.commitId&&t.bodyHash===row.bodyHash))deny('ILLUSTRATION_NOT_FOUND');
   if(row.replaces&&this.status(run.runId,row)==='success')row.replacedOriginal=true;
   row.removed=true;
   // Sidecar tombstone is authoritative even if a dispatched request is already billable.
   try{if(row.jobId)this.service()?.removeJob(scopeOf(run.runId),row.jobId);}catch{}
   return {removed:true};
  });
 }
 async image(run,id){
  const db=await this.load(run.runId),row=db.rows.find(r=>r.id===safeId(id));
  if(db.settings.mode==='off'||!row||this.status(run.runId,row)!=='success'||!run.turns.some(t=>t.commitId===row.commitId&&t.bodyHash===row.bodyHash))deny('ILLUSTRATION_NOT_FOUND');
  const svc=this.service(),job=svc.getJob(scopeOf(run.runId),row.jobId);
  const media=svc.readAsset(scopeOf(run.runId),job.assetId??job.result?.assetId);
  if(!media?.bytes||!['image/png','image/jpeg','image/webp'].includes(media.mime))deny('ILLUSTRATION_IMAGE_INVALID');
  return {mime:media.mime,base64:Buffer.from(media.bytes).toString('base64')};
 }

 async retire(run){
   const scope=scopeOf(run.runId),svc=this.service();if(!svc)return;
   await this.mutate(run.runId,db=>{
    for(const row of db.rows){if(row.removed||run.turns.some(t=>t.commitId===row.commitId&&t.bodyHash===row.bodyHash))continue;
     if(this.status(run.runId,row)!=='pending')continue;
     row.removed=true;this.pending.get(run.runId+':'+row.id)?.ctl.abort();if(row.jobId)svc.removeJob(scope,row.jobId);
    }
   });
 }
 async close(){this.closed=true;for(const {ctl} of this.pending.values())ctl.abort();await Promise.allSettled([...this.pending.values()].map(x=>x.work));}
}
