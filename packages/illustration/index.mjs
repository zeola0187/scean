
import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { inspectRaster } from './raster.mjs'

export const digest = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex')
const id = (s) => { if(typeof s !== 'string' || !/^[A-Za-z0-9_.:@-]{1,180}$/.test(s) || ['__proto__','constructor','prototype'].includes(s)) throw Error('INVALID_ID'); return s }
const whole = (n,min,max) => { if(!Number.isSafeInteger(n)||n<min||n>max) throw Error('INVALID_LIMIT'); return n }
const enumOf=(v,values)=>{if(!values.includes(v)) throw Error('INVALID_OPTION');return v}
const key = (...x) => JSON.stringify(x)
const slotKey = s => key(id(s.subjectId),id(s.appearanceId ?? 'public'))
const safeText = (x,n) => { if(typeof x!=='string'||x.length>n) throw Error('INVALID_TEXT');return x }
let singleton=null
export function configureIllustration(options){ if(singleton) throw Error('ILLUSTRATION_ALREADY_CONFIGURED'); return singleton=new IllustrationService(options) }
export function getIllustrationService(){return singleton}
const workScope=w=>'work:'+id(w)
const runScope=r=>'run:'+id(r)
const defaults=()=>({mode:'off',maxPerTurn:1,concurrency:1,epoch:0,overrides:{}})
function by(array,id){return array[id]??null}
export class IllustrationService {
  constructor({root,provider,decode=null,globalConcurrency=2,workConcurrency=1,maxPerTurn=20,maxScopeConcurrency=16,budgetMicros=0,clock=Date.now}={}){
    if(!root || typeof provider!=='function') throw Error('ILLUSTRATION_NOT_CONFIGURED')
    this.root=resolve(root); this.provider=provider; this.decode=decode; this.clock=clock
    this.limits={globalConcurrency:whole(globalConcurrency,1,64),workConcurrency:whole(workConcurrency,1,64),maxPerTurn:whole(maxPerTurn,1,1000),maxScopeConcurrency:whole(maxScopeConcurrency,1,64),budgetMicros:budgetMicros==='unlimited'?null:whole(budgetMicros,0,Number.MAX_SAFE_INTEGER)}
    mkdirSync(resolve(this.root,'blobs'),{recursive:true})
    this.db=new DatabaseSync(resolve(this.root,'illustration.sqlite'))
    this.db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, data TEXT NOT NULL)')
    this.db.prepare('INSERT OR IGNORE INTO state VALUES(1,?)').run(JSON.stringify({works:{},assets:{},publications:{},runs:{},grants:{},jobs:{},leases:{},lastScope:null}))
  }
  tx(fn){this.db.exec('BEGIN IMMEDIATE');try { const s=this.state(),v=fn(s);this.db.prepare('UPDATE state SET data=? WHERE id=1').run(JSON.stringify(s));this.db.exec('COMMIT');return v }catch(e){this.db.exec('ROLLBACK');throw e}}
  state(){ return JSON.parse(this.db.prepare('SELECT data FROM state WHERE id=1').get().data) }
  close(){this.db.close()}
  listWork(w){return this.state().works[id(w)]??{style:'',bindings:{}}}
  work(s,w){return s.works[id(w)]??={style:'',bindings:{}}}
  setStyle(w,text){return this.tx(s=>this.work(s,w).style=safeText(text,4000))}
  validate(bytes){const b=Buffer.from(bytes),m=inspectRaster(b);if(this.decode && this.decode(b,m)!==true)throw Error('INVALID_IMAGE');return {b,m}}
  blob(sha){if(!/^[a-f0-9]{64}$/.test(sha))throw Error('INVALID_DIGEST');return resolve(this.root,'blobs',sha)}
  bytes(a){const bytes=readFileSync(this.blob(a.sha256));if(digest(bytes)!==a.sha256)throw Error('CORRUPT_BLOB');return {...a,bytes}}
  importAsset({scope,bytes,source=null}){
    id(scope); const {b,m}=this.validate(bytes),sha256=digest(b),path=this.blob(sha256)
    try{writeFileSync(path,b,{flag:'wx',flush:true,mode:0o600})}catch(e){if(e.code!=='EEXIST')throw e}
    if(digest(readFileSync(path))!==sha256)throw Error('CORRUPT_BLOB')
    const a={id:randomUUID(),scope,sha256,...m,source:source&&structuredClone(source)};
    return this.tx(s=>(s.assets[a.id]=a,a))
  }
  asset(s,scope,a){const v=by(s.assets,id(a));if(!v||v.scope!==scope||v.archivedAt)throw Error('ASSET_NOT_IN_SCOPE');return v}
  readAsset(scope,a){return this.bytes(this.asset(this.state(),id(scope),a))}
  listAssets(scope){return Object.values(this.state().assets).filter(a=>a.scope===id(scope)&&!a.archivedAt).map(({id,mime,width,height,byteLength})=>({id,mime,width,height,byteLength}))}
  archiveAsset(scope,a){return this.tx(s=>{
    const item=this.asset(s,id(scope),a)
    const used=Object.values(s.works).some(w=>Object.values(w.bindings).some(b=>b.assetId===a))
      ||Object.values(s.runs).some(r=>Object.values(r.overrides).some(o=>o.assetId===a))
      ||Object.values(s.jobs).some(j=>j.scope===scope&&(j.status==='success'&&j.assetId===a||j.phase!=='done'&&j.refs.includes(a)))
    if(used)throw Error('ASSET_STILL_LINKED')
    item.archivedAt=this.clock()
    // Immutable publication manifests continue using the verified content hash.
    return {archived:true}
  })}
  bindIn(s,w,b){const {subjectId,appearanceId='public',assetId,visibility='author',expectedAssetId,publicLabel}=b,k=slotKey(b),x=this.work(s,w)
    if((x.bindings[k]?.assetId??null)!==(expectedAssetId??null))throw Error('BINDING_CHANGED')
    this.asset(s,workScope(w),assetId);enumOf(visibility,['public','author'])
    const label=visibility==='public'&&publicLabel!==undefined?safeText(publicLabel,65).trim():null; if(label&&/[\x00-\x1f\x7f]/.test(label))throw Error('INVALID_PUBLIC_LABEL'); return x.bindings[k]={subjectId,appearanceId,assetId,visibility,...(label?{publicLabel:label}:{})}
  }
  associate(w,b){return this.tx(s=>this.bindIn(s,w,b))}
  unlink(w,b){return this.tx(s=>{const x=this.work(s,w),k=slotKey(b);if((x.bindings[k]?.assetId??null)!==(b.expectedAssetId??null))throw Error('BINDING_CHANGED');return delete x.bindings[k]})}
  manifest(s,w,storyHash){const x=this.work(s,w);const bindings=Object.entries(x.bindings).filter(([,b])=>b.visibility==='public').sort(([a],[b])=>a.localeCompare(b,'en')).map(([,b])=>{const a=this.asset(s,workScope(w),b.assetId);return {subjectId:b.subjectId,appearanceId:b.appearanceId,...(b.publicLabel?{publicLabel:b.publicLabel}:{}),sha256:a.sha256,mime:a.mime,width:a.width,height:a.height}})
    return {version:1,workId:id(w),storyHash:id(storyHash),style:x.style,bindings}
  }
  preview(w,storyHash){const manifest=this.manifest(this.state(),w,storyHash);return {manifest,hash:digest(manifest)}}
  publish(w,{publicationId,storyHash,expectedHash}){return this.tx(s=>{
    const manifest=this.manifest(s,w,storyHash),hash=digest(manifest),p=id(publicationId)
    if(hash!==expectedHash)throw Error('ARTWORK_CHANGED_REFRESH')
    if(s.publications[p]&&s.publications[p].hash!==hash)throw Error('PUBLICATION_IMMUTABLE')
    for(const a of manifest.bindings)this.bytes(a)
    return s.publications[p]={manifest,hash}
  })}
  readPublication(p){return this.state().publications[id(p)]??null}
  pinRun(r,{publicationId,storyHash,expectedHash}){return this.tx(s=>{const p=s.publications[id(publicationId)];if(!p || p.hash!==expectedHash||p.manifest.storyHash!==storyHash)throw Error('ARTWORK_PUBLICATION_MISMATCH');const run=s.runs[id(r)]??=defaults();if(run.pin&&run.pin!==publicationId)throw Error('RUN_PIN_IMMUTABLE');run.pin=publicationId;return run})}
  getRun(r){return this.state().runs[id(r)]??defaults()}
  setMode(r,{mode,maxPerTurn=1,concurrency=1}){return this.tx(s=>{const x=s.runs[id(r)]??=defaults();if(x.mode!==mode || x.maxPerTurn!==maxPerTurn || x.concurrency!==concurrency)x.epoch++;return Object.assign(x,{mode:enumOf(mode,['off','manual','smart']),maxPerTurn:whole(maxPerTurn,1,this.limits.maxPerTurn),concurrency:whole(concurrency,1,this.limits.maxScopeConcurrency)})})}
  setOverride(r,{subjectId,appearanceId='public',mode,assetId}){return this.tx(s=>{const x=s.runs[id(r)]??=defaults(),k=slotKey({subjectId,appearanceId});if(mode==='inherit')delete x.overrides[k];else if(mode==='disable')x.overrides[k]={mode};else if(mode==='replace'){this.asset(s,runScope(r),assetId);x.overrides[k]={mode,assetId}}else throw Error('INVALID_OVERRIDE');x.epoch++;return x})}
  resolveRunRefs(r,visibleSlots){const s=this.state(),x=s.runs[id(r)];if(!x)return [];const p=x.pin&&s.publications[x.pin];const seen=new Set(),refs=[]
    for(const v of visibleSlots){const k=slotKey(v),o=x.overrides[k];if(o?.mode==='disable')continue
      const a=o?.mode==='replace'?this.asset(s,runScope(r),o.assetId):p?.manifest.bindings.find(b=>slotKey(b)===k)
      if(a&&!seen.has(a.sha256)){seen.add(a.sha256);const full=this.bytes(a);refs.push({id:a.id??a.sha256,bytes:full.bytes,mime:a.mime,sha256:a.sha256})}
    }return refs
  }
  exportWork(w){const s=this.state(),x=this.work(s,w);return {version:1,style:x.style,items:Object.values(x.bindings).filter(b=>b.visibility==='public').map(b=>{const a=this.bytes(this.asset(s,workScope(w),b.assetId));return {subjectId:b.subjectId,appearanceId:b.appearanceId,...(b.publicLabel?{publicLabel:b.publicLabel}:{}),sha256:a.sha256,base64:a.bytes.toString('base64')}})}}
  importWork(w,bundle){if(bundle?.version!==1||!Array.isArray(bundle.items)||bundle.items.length>100)throw Error('INVALID_BUNDLE')
    const scope=workScope(w),unique=new Set();let total=0
    const checked=bundle.items.map(b=>{const k=slotKey(b);if(unique.has(k))throw Error('DUPLICATE_SLOT');unique.add(k);total+=safeText(b.base64,24*1024*1024).length;if(total>64*1024*1024)throw Error('BUNDLE_TOO_LARGE');const bytes=Buffer.from(b.base64,'base64');if(digest(bytes)!==b.sha256)throw Error('MANIFEST_HASH_MISMATCH');this.validate(bytes);return {b,bytes}})
    const style=safeText(bundle.style??'',4000)
    const assets=checked.map(({b,bytes})=>({b,a:this.importAsset({scope,bytes,source:{type:'bundle'}})}))
    return this.tx(s=>{const x=this.work(s,w);if(Object.keys(x.bindings).length)throw Error('IMPORT_TARGET_NOT_EMPTY');x.style=style;for(const {a,b} of assets)this.bindIn(s,w,{...b,assetId:a.id,visibility:'public'});return x})
  }
  grant({scope,purpose,slots,maxCount,maxMicros,expiresAt}){id(scope);enumOf(purpose,['studio','manual','smart']);if(!Array.isArray(slots)||slots.length>1000)throw Error('INVALID_GRANT')
    const g={id:randomUUID(),scope,purpose,slots:slots.map(slotKey),maxCount:whole(maxCount,1,1000),maxMicros:whole(maxMicros,1,Number.MAX_SAFE_INTEGER),expiresAt:whole(expiresAt,this.clock()+1,Number.MAX_SAFE_INTEGER),spent:0,count:0}
    return this.tx(s=>(s.grants[g.id]=g,g))
  }
  enqueue({id:jobId,scope,purpose,grantId,slot,prompt,refs=[],visibleSlots=[],options={},estimatedMicros,bind=null}){
    id(jobId);id(scope);enumOf(purpose,['studio','manual','smart']);safeText(prompt,20000);if(!prompt.trim())throw Error('EMPTY_PROMPT')
    const k=key(scope,jobId),limit=whole(estimatedMicros,1,Number.MAX_SAFE_INTEGER)
    if(!Array.isArray(refs)||!Array.isArray(visibleSlots)||refs.length>16||visibleSlots.length>64)throw Error('BAD_REFERENCES')
    const result=this.tx(s=>{
      if(s.jobs[k])return s.jobs[k]
      const g=s.grants[id(grantId)],sk=slotKey(slot)
      if(!g||g.scope!==scope||g.purpose!==purpose||!g.slots.includes(sk)||g.expiresAt<=this.clock()||g.count>=g.maxCount||g.spent+limit>g.maxMicros)throw Error('NO_GRANT_OR_BUDGET')
      if((scope.startsWith('work:')&&purpose!=='studio')||(scope.startsWith('run:')&&purpose==='studio')||!/^work:|^run:/.test(scope))throw Error('WRONG_JOB_SCOPE')
      const run=scope.startsWith('run:')&&s.runs[id(scope.slice(4))]
      if(purpose!=='studio'&&run?.mode!==purpose)throw Error('MODE_DISABLED')
      const authorizedRefs=refs.map(r=>this.asset(s,scope,r.id).id)
      if(this.limits.budgetMicros!==null){
        const total=Object.values(s.jobs).filter(j=>j.charged).reduce((n,j)=>n+j.estimatedMicros,0)
        if(total+limit>this.limits.budgetMicros)throw Error('HOST_BUDGET_EXCEEDED')
      }
      if(bind&&(!scope.startsWith('work:')||slotKey(bind)!==sk))throw Error('BIND_OUTSIDE_GRANT')
      g.count++;g.spent+=limit
      return s.jobs[k]={id:jobId,scope,purpose,slot,prompt,refs:authorizedRefs,visibleSlots,options,estimatedMicros:limit,bind,charged:true,epoch:run?.epoch??null,status:'pending',phase:'queued',createdAt:this.clock(),expiresAt:g.expiresAt}
    })
    this.kick();return this.publicJob(result)
  }
  publicJob(j){if(!j)return null;const {id,scope,status,phase,assetId,error,usage,estimatedMicros,charged,removedAt}=j;return {id,scope,status,phase,assetId,error,usage,estimatedMicros,charged,removedAt}}
  getJob(scope,job){return this.publicJob(this.state().jobs[key(id(scope),id(job))])}
  hasPlanJob(scope,plan){id(scope);id(plan);return Object.values(this.state().jobs).some(j=>j.scope===scope&&(j.id===plan||j.id.startsWith(plan+"-")))}
  removeJob(scope,job){return this.tx(s=>{const j=s.jobs[key(id(scope),id(job))];if(!j)return false
    j.status='removed';j.removedAt??=this.clock()
    if(j.phase==='queued'){j.phase='done';j.charged=false}return true
  })}
  kick(){if(!this.pumping){this.pumping=true;setImmediate(()=>this.pump().catch(()=>{this.pumping=false}))}}
  async pump(){const tasks=[];let picked
    while((picked=this.claim()))tasks.push(this.perform(picked))
    this.pumping=false
    await Promise.allSettled(tasks)
    if(tasks.length)this.kick()
  }
  claim(){return this.tx(s=>{const now=this.clock()
    for(const j of Object.values(s.jobs)){
      if(j.phase==='running'&&j.leaseUntil<now){j.phase='done';if(j.status!=='removed')j.status='failed';j.error=j.submitted?'PROVIDER_OUTCOME_UNKNOWN':'PROCESS_INTERRUPTED';if(!j.submitted)j.charged=false}
      if(j.phase==='queued'&&(j.expiresAt<=now||(j.purpose!=='studio'&&(s.runs[j.scope.slice(4)]?.epoch!==j.epoch||s.runs[j.scope.slice(4)]?.mode!==j.purpose)))){j.phase='done';j.status='failed';j.error='AUTHORIZATION_EXPIRED_OR_MODE_CHANGED';j.charged=false}
    }
    const all=Object.values(s.jobs),active=all.filter(j=>j.phase==='running')
    if(active.length>=this.limits.globalConcurrency)return null
    const queue=all.filter(j=>j.phase==='queued'&&active.filter(a=>a.scope===j.scope).length<(j.scope.startsWith('work:')?this.limits.workConcurrency:s.runs[j.scope.slice(4)]?.concurrency??1))
    const j=queue.find(j=>j.scope!==s.lastScope)??queue[0];if(!j)return null
    j.phase='running';j.lease=randomUUID();j.leaseUntil=now+660000;s.lastScope=j.scope;return j
  })}
  async perform(j){
    const k=key(j.scope,j.id)
    const stillCurrent=s=>{const p=s.jobs[k],r=j.scope.startsWith('run:')&&s.runs[j.scope.slice(4)];return p?.lease===j.lease&&p.phase==='running'&&p.status!=='removed'&&(!r||(r.epoch===j.epoch&&r.mode===j.purpose))}
    const mark=()=>this.tx(s=>{if(!stillCurrent(s)||s.jobs[k].submitted)throw Error('STALE_OR_DUPLICATE_DISPATCH');s.jobs[k].submitted=true})
    try {
      const refs=j.refs.map(r=>this.readAsset(j.scope,r))
      if(j.purpose!=='studio')refs.push(...this.resolveRunRefs(j.scope.slice(4),j.visibleSlots))
      const out=await this.provider({prompt:j.prompt,options:j.options,refs,jobId:j.id,mark,signal:AbortSignal.timeout(600000)})
      const asset=this.importAsset({scope:j.scope,bytes:out.bytes,source:{type:'generated'}})
      this.tx(s=>{const p=s.jobs[k];if(p?.lease!==j.lease||p.phase!=='running')return
        const valid=stillCurrent(s)
        p.phase='done';p.usage=out.usage??null
        if(!valid){if(p.status!=='removed'){p.status='failed';p.error='STALE_RESULT'}return}
        p.assetId=asset.id;p.status='success'
        if(j.bind){try{this.bindIn(s,j.scope.slice(5),{...j.bind,assetId:asset.id})}catch{p.error='SAVED_WITHOUT_BINDING_CONFLICT'}}
      })
    }catch(e){this.tx(s=>{const p=s.jobs[k];if(p?.lease!==j.lease||p.phase!=='running')return;p.phase='done';if(p.status!=='removed')p.status='failed';p.error=p.submitted?'PROVIDER_OUTCOME_UNKNOWN':'GENERATION_NOT_SUBMITTED';if(!p.submitted)p.charged=false})}
  }
}

