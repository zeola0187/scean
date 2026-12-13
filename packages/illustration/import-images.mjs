
import { readFileSync, writeFileSync, realpathSync, lstatSync } from 'node:fs'
import { resolve, relative, isAbsolute } from 'node:path'
import { IllustrationService, digest } from './index.mjs'
const hasOwn=Object.hasOwn
function readLocal(root,path){
  const full=resolve(root,path),outside=x=>x==='..'||x.startsWith('..\\')||x.startsWith('../')||isAbsolute(x)
  if(outside(relative(root,full))||outside(relative(realpathSync(root),realpathSync(full)))||!lstatSync(full).isFile())throw Error('SOURCE_OUTSIDE_ROOT')
  return readFileSync(full)
}
export function importBoundImages(service,{sourceRoot,workId,runId=null,entries}){
  if(!Array.isArray(entries)||!entries.length||entries.length>100)throw Error('INVALID_IMPORT_BATCH')
  const seen=new Set(),out=[]
  const items=entries.map(e=>{
    const k=JSON.stringify([e.subjectId,e.appearanceId??'public'])
    if(seen.has(k))throw Error('DUPLICATE_IMPORT_SLOT');seen.add(k)
    const bytes=readLocal(resolve(sourceRoot),e.file)
    if(digest(bytes)!==e.sha256 || bytes.length!==e.byteLength)throw Error('SOURCE_CHANGED')
    service.validate(bytes)
    return {...e,k,bytes}
  })
  for(const e of items){
    const binding=service.listWork(workId).bindings[e.k]
    if(binding && (!hasOwn(e,'expectedAssetId')||binding.assetId!==e.expectedAssetId))throw Error('EXISTING_BINDING_NOT_AUTHORIZED')
    if(runId && hasOwn(service.getRun(runId).overrides,e.k))throw Error('EXISTING_OVERRIDE_NOT_AUTHORIZED')
  }
  const assets=items.map(e=>{
    const source={type:'local-import',system:e.system??'local',originalSha256:e.sha256}
    return {e,work:service.importAsset({scope:'work:'+workId,bytes:e.bytes,source}),run:runId&&service.importAsset({scope:'run:'+runId,bytes:e.bytes,source})}
  })
  return service.tx(s=>{
    const run=runId&&(s.runs[runId]??={mode:'off',maxPerTurn:1,concurrency:1,epoch:0,overrides:{}})
    for(const {e,work,run:ref} of assets){
      const {subjectId,appearanceId='public'}=e
      const binding=service.bindIn(s,workId,{subjectId,appearanceId,assetId:work.id,visibility:e.visibility??'author',publicLabel:e.publicLabel,expectedAssetId:e.expectedAssetId??null})
      if(run && e.visibility==='public'){if(hasOwn(run.overrides,e.k))throw Error('EXISTING_OVERRIDE_NOT_AUTHORIZED');run.overrides[e.k]={mode:'replace',assetId:ref.id,subjectId,appearanceId,...(binding.publicLabel?{publicLabel:binding.publicLabel}:{})}}
      const check=service.bytes(work).bytes
      if(!e.bytes.equals(check)||(ref&&!e.bytes.equals(service.bytes(ref).bytes)))throw Error('IMPORTED_BYTES_MISMATCH')
      out.push({subjectId:binding.subjectId,appearanceId:binding.appearanceId,sha256:work.sha256,width:work.width,height:work.height,mime:work.mime,identical:true,runLinked:Boolean(run&&e.visibility==='public')})
    }
    return out
  })
}
if(process.argv[2] && process.argv[3]){
  if(!globalThis.__SCEAN_OFFLINE_TRANSPORT_GUARD)throw Error('OFFLINE_TRANSPORT_GUARD_REQUIRED')
  const cfg=JSON.parse(readFileSync(process.argv[2],'utf8').replace(/^\uFEFF/,'')),root=resolve(process.argv[3])
  const verify=()=>Object.fromEntries((cfg.witnessPaths??[]).map((x,i)=>[i,digest(readFileSync(x))]))
  const before=verify()
  const svc=new IllustrationService({root,provider:()=>{throw Error('NO_GENERATION_ON_IMPORT')}})
  try{
    const imported=importBoundImages(svc,cfg)
    const after=verify()
    if(JSON.stringify(before)!==JSON.stringify(after))throw Error('SOURCE_CHANGED_DURING_IMPORT')
    const result={imported,witnessUnchanged:true,externalRequests:0,mode:cfg.runId&&svc.getRun(cfg.runId).mode}
    if(process.argv[4])writeFileSync(process.argv[4],JSON.stringify(result,null,2),{flag:'wx'})
    console.log(JSON.stringify({imported:imported.length,witnessUnchanged:true,mode:result.mode,externalRequests:0}))
  }finally{svc.close()}
}

