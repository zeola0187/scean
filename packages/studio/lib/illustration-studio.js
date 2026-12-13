import { randomUUID } from 'node:crypto';
import { getIllustrationService } from '../../illustration/index.mjs';
import { fail } from './codec.js';
import { stripPngMetadata } from '../../illustration/raster.mjs';
import { errorResult } from './card-service.js';

const safeId=/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const appearanceDefault='public';
const modes=new Set(['list','subject','preview','status','import','bundle_import','bundle_export','archive','assign','unlink','style','grant','generate','vision_grant','view']);
const toolModes=['list','subject','status','generate','view'];
const publicLabel=(visibility,label)=>visibility==='public'&&typeof label==='string'&&label.trim()?label.trim().slice(0,120):undefined;
const blockRef=ref=>Object.fromEntries(['attachmentId','mediaType','bytes','width','height'].map(k=>[k,ref[k]]));
const key=(subjectId,appearanceId)=>JSON.stringify([subjectId,appearanceId]);
function need(ok,code,message) { if(!ok)fail(code,message); }
function characters(saved) {
  const rows=saved.card?.data?.extensions?.scean?.characters??saved.portableBaseline?.characters??[];
  const player=saved.card?.data?.extensions?.scean?.player;
  return [{id:'player',name:'玩家主角',description:typeof player?.description==='string'?player.description:''},...rows.filter(x=>safeId.test(x?.id??'')&&x.id!=='player')];
}
function slot(rows,input) {
  const appearanceId=input?.appearanceId??appearanceDefault;
  need(safeId.test(input?.subjectId??'')&&safeId.test(appearanceId)&&rows.some(row=>row.id===input.subjectId),'PORTRAIT_SUBJECT','請選擇保存名冊中的人物 ID 及外觀 ID。');
  return {subjectId:input.subjectId,appearanceId};
}
function decode(value,max) {
  need(typeof value==='string'&&value.length<=Math.ceil(max/3)*4&&/^(?:[a-zA-Z0-9+/]{4})*(?:[a-zA-Z0-9+/]{2}==|[a-zA-Z0-9+/]{3}=)?$/.test(value),'PORTRAIT_UPLOAD','圖片資料格式不正確或超過容量限制。');
  const bytes=Buffer.from(value,'base64');
  need(bytes.length>0&&bytes.length<=max,'PORTRAIT_UPLOAD','圖片容量超過限制。');
  return bytes;
}
const slotsOf=value=>Array.isArray(value)?value:Object.values(value??{});
export function createStudioReferences(loader,{getService=getIllustrationService,ctx,modelPolicy={}}={}){
  const grants=new WeakMap(), vision=new WeakMap();
  function artwork(){return getService(ctx);}
  async function authorize(agent,r,claim,args,signal){
    await loader.validate(agent,r,claim);signal?.throwIfAborted();
    const workspace=loader.workspace.service;
    const selected=await workspace.selectedDocument(agent.id);
    need(selected?.type==='card'&&selected.document_id===args.document_id,'STUDIO_SELECTION_CHANGED','先開啟正確的 Card Studio 工作卡，再操作參考圖。');
    const saved=await workspace.read(selected.document_id);
    need(saved?.type==='card'&&saved.revision===args.expected_revision,'VERSION_CONFLICT','工作卡已變更，請重新整理後再操作參考圖。');
    await loader.validate(agent,r,claim);signal?.throwIfAborted();
    need((await workspace.selectedDocument(agent.id))?.document_id===saved.id,'STUDIO_SELECTION_CHANGED','工作卡已切換。');
    return {saved,scope:'work:'+saved.id,rows:characters(saved)};
  }
  const currentBinding=(s,workId,target)=>slotsOf(s.listWork(workId)?.bindings).find(row=>row.subjectId===target.subjectId&&row.appearanceId===target.appearanceId);
  const argsTarget=(rows,args)=>slot(rows,args);
  const receivedPreview=(whole,target)=>slotsOf(whole.bindings).find(row=>row.subjectId===target.subjectId&&row.appearanceId===target.appearanceId);
  // The model never creates or extends a grant, determines price or selects a provider.
  async function execute(agent,r,claim,mode,args,signal,callId){
    need(modes.has(mode),'PORTRAIT_OPERATION','未知參考圖操作。');
    need(claim||toolModes.includes(mode),'PORTRAIT_HUMAN','這項素材操作需要目前的編輯頁面。');
    const s=artwork();
    need(s,'PORTRAIT_UNAVAILABLE','宿主尚未啟用共用配圖服務。');
    const {saved,rows,scope}=await authorize(agent,r,claim,args,signal);
    const workId=saved.id;
    const whole=s.listWork(workId);
    const grant=grants.get(r);
    const grantCurrent=grant&&grant.scope===scope&&grant.revision===saved.revision&&grant.epoch===r.scope.epoch&&grant.expiresAt>Date.now();
    if(mode==='list')return {workId,configuredUnitMicros:modelPolicy.studioUnitMicros??null,visionProvider:claim?(await modelPolicy.currentVision?.(agent))?.id??null:null,style:whole.style,...claim?{assets:s.listAssets(scope)}:{},subjects:rows.map(({id,name})=>({id,name})),bindings:slotsOf(whole.bindings),grant:!claim&&grantCurrent?{id:grant.id,batch:grant.targets.map(t=>t.slot),expiresAt:grant.expiresAt}:null};
    if(mode==='subject'){
      const target=argsTarget(rows,args),actor=rows.find(row=>row.id===target.subjectId);
      return {subjectId:actor.id,name:actor.name,description:String(actor.description??'').slice(0,8000),binding:receivedPreview(whole,target)??null};
    }
    if(mode==='status'){
      need(safeId.test(args.id??''),'PORTRAIT_JOB','需提供完整任務 ID。');
      const job=s.getJob(scope,args.id);
      if(!job)return {job:null};
      const {id,status,assetId,error,phase,usage,estimatedMicros,charged}=job;
      return {job:{id,status,assetId,error:typeof error==='string'?error.slice(0,180):error?.code??null,phase,usage:usage??null,estimatedMicros,charged}};
    }
    if(mode==='preview'||mode==='view'){
      need(safeId.test(args.assetId??''),'PORTRAIT_ASSET','需提供完整素材 ID。');
      if(mode==='preview'){
        const {bytes,mime}=s.readAsset(scope,args.assetId);
        need(bytes.length<=16*1024*1024,'PORTRAIT_PREVIEW','這張圖超過預覽上限。');
        return {mime,image_base64:Buffer.from(bytes).toString('base64')};
      }
      const pass=vision.get(r);
      const provider=await modelPolicy.currentVision?.(agent);
      if(!pass||pass.assetId!==args.assetId||pass.scope!==scope||pass.expiresAt<Date.now()||pass.epoch!==r.scope.epoch||
         !provider?.imageInput||typeof provider.id!=='string'||provider.id!==pass.provider)
        return {seen:false,message:'此圖片未送給視覺模型。請使用製卡預覽，或先設定並授權相符的視覺模型。'};
      const store=ctx?.get?.('attachments');
      need(typeof store?.saveImage==='function','PORTRAIT_VISION','宿主無法建立視覺附件。');
      const {bytes,mime}=s.readAsset(scope,args.assetId);
      await authorize(agent,r,claim,args,signal);
      // One explicitly authorized result; no base64 in model text/logs.
      need(vision.get(r)===pass,'PORTRAIT_VISION','視覺外送授權已使用或更新。');
      vision.delete(r);
      const ref=await store.saveImage({data:stripPngMetadata(bytes),mediaType:mime,name:'character-reference'});
      return {seen:false,attachment:blockRef(ref),message:'圖片附件已提供；只有模型實際收到並讀到圖像時，才能描述觀察。'};
    }
    need(r.scope.mode==='full'&&!r.scopeChanging,'AUTHORING_SCOPE','管理作品素材需要目前對話的完整授權模式。');
    if(mode==='vision_grant'){
      const provider=await modelPolicy.currentVision?.(agent);
      need(provider?.imageInput&&typeof provider.id==='string'&&provider.id===args.provider,'PORTRAIT_VISION','找不到目前經驗證能看圖的模型，或欲授權的供應商與目前路由不符。');
      await authorize(agent,r,claim,args,signal);
      s.readAsset(scope,args.assetId);
      vision.set(r,{assetId:args.assetId,scope,provider:provider.id,epoch:r.scope.epoch,expiresAt:Date.now()+5*60*1000});
      return {granted:true,provider:provider.id};
    }
    if(mode==='archive')return s.archiveAsset(scope,args.assetId);
    if(mode==='style')return {style:s.setStyle(workId,String(args.style??'').slice(0,2000))};
    if(mode==='bundle_export')return {bundle:s.exportWork(workId)};
    if(mode==='bundle_import'){
      // Work-only bundle: no credentials or imported canonical story.
      const validatedRows=slotsOf(args.bundle?.items);
      for(const item of validatedRows)slot(rows,item);
      return {imported:s.importWork(workId,args.bundle)};
    }
    if(mode==='generate'){
      need(grantCurrent&&claim===null,'PORTRAIT_BATCH_GRANT','請使用參考圖庫授權這批人物與費用；同一批不用逐張確認。');
      const target=argsTarget(rows,args),authorized=grant.targets.find(row=>key(row.slot.subjectId,row.slot.appearanceId)===key(target.subjectId,target.appearanceId));
      need(authorized,'PORTRAIT_BATCH_GRANT','此人物外觀不在目前的已授權批次。');
      const prompt=String(args.prompt??'').trim();
      need(prompt.length>0&&prompt.length<=4000,'PORTRAIT_PROMPT','請提供簡潔的人像製作指引。');
      const jobId=authorized.id;  // Stable within the batch, irrespective of tool/model retries.
      const previous=s.getJob(scope,jobId);
      if(previous)return {id:jobId,status:previous.status,existing:true,mode:'portrait'};
      const job=s.enqueue({id:jobId,scope,purpose:'studio',grantId:grant.id,slot:target,prompt:[whole.style,prompt].filter(Boolean).join('\n'),refs:authorized.refs,options:grant.options,estimatedMicros:grant.unitMicros,bind:{...target,visibility:authorized.visibility,publicLabel:authorized.publicLabel,expectedAssetId:authorized.expectedAssetId}});
      return {id:jobId,status:job.status,mode:'portrait'};
    }
    if(mode==='grant'){
      const limit=modelPolicy.studioMaxBatchMicros,unitMicros=modelPolicy.studioUnitMicros;
      need(Number.isSafeInteger(limit)&&limit>0&&Number.isSafeInteger(unitMicros)&&unitMicros>0,'PORTRAIT_NO_BUDGET','先在宿主配置製卡生圖模型與費用預算。');
      need(Array.isArray(args.targets)&&args.targets.length>0&&args.targets.length*unitMicros<=limit,'PORTRAIT_NO_BUDGET','這批人物超過宿主已設定的製卡預算。');
      const maxMicros=args.targets.length*unitMicros;
      need(Number.isSafeInteger(args.maxMicros)&&args.maxMicros>=maxMicros,'PORTRAIT_NO_BUDGET','先確認這批人物的最高費用。');
      const used=new Set(),targets=args.targets.map(row=>{
        const t=slot(rows,row),id=key(t.subjectId,t.appearanceId);
        need(!used.has(id),'PORTRAIT_DUPLICATE','同一人物外觀只能在批次出現一次。');used.add(id);
        const current=currentBinding(s,workId,t);
        const refs=row.edit===true&&current?[{id:current.assetId}]:[];
        const visibility=row.visibility==='public'?'public':'author';return {slot:t,id:randomUUID(),refs,expectedAssetId:current?.assetId??null,visibility,publicLabel:publicLabel(visibility,row.publicLabel??current?.publicLabel)};
      });
      const expiresAt=Date.now()+10*60*1000;
      const token=s.grant({scope,purpose:'studio',slots:targets.map(row=>row.slot),maxCount:targets.length,maxMicros,expiresAt});
      const id=typeof token==='string'?token:token.id;
      grants.set(r,{scope,id,targets,epoch:r.scope.epoch,revision:saved.revision,unitMicros,options:modelPolicy.studioOptions??{},expiresAt});
      return {id,expiresAt,count:targets.length,maxMicros};
    }
    const target=argsTarget(rows,args),expectedAssetId=args.expectedAssetId??null;
    if(mode==='unlink')return s.unlink(workId,{...target,expectedAssetId});
    const visibility=args.visibility==='public'?'public':'author',label=publicLabel(visibility,args.publicLabel);
    if(mode==='assign')return s.associate(workId,{...target,assetId:args.assetId,visibility,publicLabel:label,expectedAssetId});
    need(mode==='import','PORTRAIT_OPERATION','未知素材操作。');
    const bytes=decode(args.image_base64,16*1024*1024),asset=s.importAsset({scope,bytes,source:{kind:'studio-upload',...(typeof args.origin==='string'?{label:args.origin.slice(0,120)}:{})}});
    return {asset,binding:s.associate(workId,{...target,assetId:asset.id,visibility,publicLabel:label,expectedAssetId})};
  }
  // DSH rc.1 defineTool takes a property map, not a root JSON Schema.
  const parameters=(actions)=>({
    mode:{type:'string',enum:actions,required:true},
    document_id:{type:'string',required:true},
    expected_revision:{type:'integer',required:true},
    subjectId:{type:'string'},appearanceId:{type:'string'},assetId:{type:'string'},id:{type:'string'},prompt:{type:'string'}
  });
  return {
    artwork,
    parameters,
    human:(agent,request,signal)=>execute(agent,loader.records.get(agent?.id),request.claim,request.mode.slice(4),request.args??{},signal),
    tool:(agent,r,args,signal,callId)=>execute(agent,r,null,args.mode,args,signal,callId).then(value=>({ok:true,value}),error=>errorResult(error)),
    output:(_args,result)=>{
      const rest={...result};const ref=result.value?.attachment;
      if(ref)rest.value={...result.value,attachment:undefined};
      return [{type:'text',text:JSON.stringify(rest)},...(ref?[{type:'image',attachment:ref}]:[])];
    }
  };
}
