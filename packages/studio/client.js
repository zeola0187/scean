// Generated client.js embeds the same tested WorkspaceClient controller. No build dependencies.
(() => {
  // Only fixed stages, Boolean facts, and allowlisted error names are recorded.
  const diagnostic={schema:1,version:'1.5.0',build:'scean-public-1.5.0',stages:{},events:[]};
  const mark=(stage,facts={})=>{
    const value=JSON.stringify(facts);
    if(JSON.stringify(diagnostic.stages[stage])===value)return;
    diagnostic.stages[stage]=facts;
    diagnostic.events.push({stage,...facts});
    if(diagnostic.events.length>48)diagnostic.events.shift();
    console.info('[DSH-CardStudio 1.2.0] '+stage+' '+value);
  };
  const markError=(stage,error)=>mark(stage,{kind:['Error','TypeError','ReferenceError','SyntaxError','RangeError'].includes(error?.name)?error.name:'Error'});
  window.__DSH_CARDSTUDIO_SCEAN_DIAGNOSTICS__=diagnostic;
  mark('script',{bootAdvertised:Array.isArray(window.__DSH_BOOT__?.entries)&&window.__DSH_BOOT__.entries.some(row=>row.id==='@local/dsh-card-studio-scean-test')});
window.__ModuleLoader__.load({
  id:'@local/dsh-card-studio-scean-test',
  factory(require){
    mark('factory-enter');
    const React=require('react'),h=React.createElement;
    mark('factory-ready');
    /** Session views outlive their bounded connection leases. Never replay a write. */
class WorkspaceClient {
  constructor({root,send,sendScope,sendReview,sendMethod,sendLibrary,sendScean,sendDownload,pageId,present=()=>{},show,hide,notify,connectionChanged=()=>{},setTimer=setInterval,clearTimer=clearInterval,setDelay=setTimeout,clearDelay=clearTimeout,now=Date.now,isVisible=()=>true,rpcTimeoutMs=15000}) {
    this.root=root?.toLowerCase().replace(/\\/g,'/').replace(/\/+$/,'')??null;this.discoverySequence=0;this.send=send;this.sendScope=sendScope;this.authoringScope=null;this.pageId=pageId;
    this.present=present;this.show=show;this.hide=hide;this.notify=notify;this.sendReview=sendReview;this.connectionChanged=connectionChanged;
    this.sendScean=sendScean;this.sendLibrary=sendLibrary;this.librarySettings=null;this.librarySequence=0;this.sendMethod=sendMethod;this.characterMethod=null;
    this.sendDownload=sendDownload;this.selectionStatus=null;
    this.setTimer=(...args)=>setTimer(...args);this.clearTimer=(...args)=>clearTimer(...args);this.setDelay=(...args)=>setDelay(...args);this.clearDelay=(...args)=>clearDelay(...args);
    this.now=now;this.isVisible=isVisible;this.rpcTimeoutMs=rpcTimeoutMs;
    this.sequence=0;this.current=null;this.claim=null;this.phase='inactive';this.timer=null;this.retryTimer=null;this.disposed=false;this.pending=new Set();
    this.connectionEpoch=0;this.flight=null;this.discovery=null;this.observedRow=null;this.presented=false;this.failures=0;this.retryAt=0;this.blocked=false;this.lastError=null;this.validUntil=0;
  }
  task(p){this.pending.add(p);p.finally(()=>this.pending.delete(p)).catch(()=>{});return p;}
  matches(row){return row?.cwd?.toLowerCase().replace(/\\/g,'/').replace(/\/+$/,'')===this.root;}
  error(value){return Object.assign(new Error(`${value?.code??'CONNECTION'}: ${value?.message??'Card Studio connection failed.'}`),{code:value?.code??'CONNECTION',details:value?.details});}
  changed(){this.connectionChanged({phase:this.phase,blocked:this.blocked,errorCode:this.lastError?.code??null});}
  currentFlight(f){return !this.disposed&&f.sequence===this.sequence&&f.epoch===this.connectionEpoch&&this.flight===f;}
  cancelFlight(){const f=this.flight;this.flight=null;++this.connectionEpoch;f?.controller.abort(Object.assign(new Error('Connection superseded.'),{code:'CONNECTION_SUPERSEDED'}));}
  clearRetry(){this.clearDelay(this.retryTimer);this.retryTimer=null;}
  // Only lifecycle RPCs have an automatic deadline. Story/card writes never replay.
  bounded(session,request,signal,timeout=this.rpcTimeoutMs){
    const controller=new AbortController(),abort=()=>controller.abort(signal.reason),at=this.now();
    if(signal?.aborted)controller.abort(signal.reason);else signal?.addEventListener('abort',abort,{once:true});
    const timer=this.setDelay(()=>controller.abort(Object.assign(new Error('Card Studio connection timed out.'),{code:'CONNECTION_TIMEOUT'})),timeout);timer?.unref?.();
    let raw;try{controller.signal.throwIfAborted();raw=Promise.resolve(this.send(session,request,controller.signal));}catch(error){raw=Promise.reject(error);}
    // A carrier can ignore cancellation. Retire only the exact late lease it returned.
    if(request.action==='acquire')raw.then(result=>{if(controller.signal.aborted&&result?.ok&&result.value)this.releaseClaim(session,result.value);},()=>{});
    let off;
    const aborted=new Promise((_,reject)=>{off=()=>reject(controller.signal.reason);if(controller.signal.aborted)off();else controller.signal.addEventListener('abort',off,{once:true});});
    return Promise.race([raw,aborted]).finally(()=>{this.clearDelay(timer);signal?.removeEventListener('abort',abort);controller.signal.removeEventListener('abort',off);}).then(result=>({result,at}));
  }
  releaseClaim(session,claim){if(!claim)return Promise.resolve();return this.task(this.bounded(session,{action:'release',claim},undefined,3000).catch(()=>{}));}
  scheduleRetry(){
    this.clearRetry();if(this.disposed||!this.current&&!this.observedRow||this.blocked)return;
    const sequence=this.sequence,delay=Math.max(1,this.retryAt-this.now());
    this.retryTimer=this.setDelay(()=>{this.retryTimer=null;if(sequence!==this.sequence||this.disposed)return;if(!this.isVisible()){this.retryAt=this.now()+30000;this.scheduleRetry();return;}return this.task(!this.root?this.transition(this.observedRow):this.heartbeat(sequence));},delay);this.retryTimer?.unref?.();
  }
  connectionFailure(error,claim=this.claim){
    if(claim&&claim!==this.claim)return;
    const first=this.phase==='ready'||this.failures===0;this.claim=null;this.validUntil=0;this.phase='error';this.lastError=error;
    this.blocked=['SESSION_ARCHIVED','WORKSPACE','SESSION','AUTHORING_SCOPE_STORE'].includes(error.code);
    this.failures++;this.retryAt=this.now()+Math.min(30000,1000*2**Math.min(5,this.failures-1));this.changed();this.scheduleRetry();
    if(first)this.notify(error);
  }
  connectionError(error){return !error?.code||['CONNECTION','CONNECTION_TIMEOUT','STALE_LEASE','STALE_WORKSPACE','LEASE','CLOSING','SESSION_ARCHIVED','WORKSPACE','SESSION'].includes(error.code)||/^(?:gateway|remote)\//.test(error.code);}
  lost(error,claim){if(!this.disposed&&claim===this.claim&&this.connectionError(error)){this.cancelFlight();this.connectionFailure(error,claim);}}
  async transition(row){
    if(this.disposed)return;this.observedRow=row?.id?{id:row.id,cwd:row.cwd}:null;
    if(!this.root&&row?.id){
      if(this.discovery?.id===row.id)return this.discovery.promise;
      this.discovery?.controller.abort();const d={id:row.id,controller:new AbortController(),sequence:++this.discoverySequence,promise:null};this.discovery=d;this.clearRetry();
      d.promise=(async()=>{try{const {result}=await this.bounded(row.id,{action:'workspace'},d.controller.signal);if(this.disposed||this.discovery!==d||this.observedRow?.id!==row.id)return;if(!result.ok)throw this.error(result.error);const root=result.value?.workspace;if(typeof root!=='string'||!/^(?:[A-Za-z]:[\\/]|[\\/])/.test(root))throw Error('Host returned an invalid Card Studio workspace.');this.root=root.toLowerCase().replace(/\\/g,'/').replace(/\/+$/,'');await this.transition(row);}
        catch(error){if(!this.disposed&&this.discovery===d&&this.observedRow?.id===row.id)this.connectionFailure(error);}
        finally{if(this.discovery===d)this.discovery=null;}})();return d.promise;
    }
    this.discovery?.controller.abort();this.discovery=null;++this.discoverySequence;
    const identity=this.matches(row)?row.id:null;if(this.current?.id===identity)return;
    const old=this.current,claim=this.claim;this.cancelFlight();++this.sequence;this.clearRetry();this.clearTimer(this.timer);this.timer=null;
    this.current=identity?{id:identity}:null;this.claim=null;this.authoringScope=null;this.characterMethod=null;this.selectionStatus=null;this.phase='inactive';this.validUntil=0;this.presented=false;this.failures=0;this.retryAt=0;this.blocked=false;this.lastError=null;this.hide();
    if(old&&claim)this.releaseClaim(old.id,claim);if(!identity)return;
    const sequence=this.sequence;this.timer=this.setTimer(()=>this.task(this.heartbeat(sequence)),20000);this.timer?.unref?.();await this.connect(sequence);
  }
  async connect(sequence){
    if(this.disposed||sequence!==this.sequence||!this.current||!this.isVisible()||this.blocked)return;
    if(this.flight)return this.flight.promise;this.clearRetry();
    const session=this.current.id,claim=this.claim,f={sequence,epoch:++this.connectionEpoch,controller:new AbortController(),kind:claim?'renew':'acquire',promise:null};this.flight=f;
    f.promise=(async()=>{
      let acquired;
      try{
        if(!claim){
          this.phase='connecting';this.changed();if(!this.presented){this.present();this.presented=true;}
          // Distinct page identities ensure a delayed old acquire cannot replace the new lease.
          const pageId=String(this.pageId).slice(0,72)+'-'+f.epoch;
          const opening=await this.bounded(session,{action:'acquire',page_id:pageId},f.controller.signal);if(!opening.result.ok)throw this.error(opening.result.error);acquired=opening.result.value;
          if(!this.currentFlight(f)){this.releaseClaim(session,acquired);return;}
          const {result}=await this.bounded(session,{action:'capabilities',claim:acquired},f.controller.signal);if(!result.ok)throw this.error(result.error);
          if(!this.currentFlight(f)){this.releaseClaim(session,acquired);return;}
          this.claim=acquired;this.authoringScope=result.value.authoring_scope??acquired.authoring_scope??null;this.characterMethod=result.value.character_method??acquired.character_method??null;
          this.updateSelection(acquired.selection_status,true);this.updateLibrary(result.value.library_settings,true);this.validUntil=opening.at+(acquired.lease_ms??90000);this.phase='ready';this.failures=0;this.retryAt=0;this.lastError=null;this.show(result.value);this.changed();
        }else{
          const {result,at}=await this.bounded(session,{action:'renew',claim},f.controller.signal);if(!result.ok)throw this.error(result.error);if(result.value?.active===false)throw this.error({code:'STALE_WORKSPACE',message:'Card Studio capability is no longer active.'});if(!this.currentFlight(f)||this.claim!==claim)return;
          this.validUntil=at+(result.value?.lease_ms??claim.lease_ms??90000);this.updateLibrary(result.value?.library_settings);this.updateSelection(result.value?.selection_status);this.authoringScope=result.value?.authoring_scope??this.authoringScope;this.scopeChanged?.(this.authoringScope);this.characterMethod=result.value?.character_method??this.characterMethod;this.methodChanged?.(this.characterMethod,result.value?.skills);
        }
      }catch(error){if(acquired)this.releaseClaim(session,acquired);if(this.currentFlight(f))this.connectionFailure(error,claim);}
      finally{if(this.flight===f)this.flight=null;}
    })();
    return f.promise;
  }
  async heartbeat(sequence=this.sequence,{force=false}={}){
    if(this.disposed||sequence!==this.sequence||!this.current||!this.isVisible()||this.blocked)return;
    if(this.flight)return;if(!force&&this.now()<this.retryAt)return;
    const previous=this.claim;if(previous&&this.now()>=this.validUntil){this.claim=null;this.validUntil=0;this.phase='connecting';this.changed();this.releaseClaim(this.current.id,previous);}
    const renewing=!!this.claim;await this.connect(sequence);
    // One answered renewal failure may immediately handshake; acquire failures back off.
    if(renewing&&!this.claim&&!this.blocked&&!this.disposed&&sequence===this.sequence)await this.connect(sequence);
  }
  resume(){if(!this.root&&this.observedRow&&!this.blocked&&this.isVisible())return this.task(this.transition(this.observedRow));return this.task(this.heartbeat(this.sequence,{force:true}));}
  async retry(){if(this.disposed||!this.current)return;this.blocked=false;this.retryAt=0;return this.heartbeat(this.sequence,{force:true});}
  assertReady(){
    if(this.claim&&this.now()>=this.validUntil){const claim=this.claim;this.lost(this.error({code:'STALE_LEASE',message:'Card Studio is reconnecting; your draft is preserved.'}),claim);}
    if(!this.current||!this.claim||this.phase!=='ready')throw this.error({code:'STUDIO_RECONNECTING',message:'編輯室正在重新連線，未保存文字仍保留；連線恢復後再確認操作。'});
  }
  async human(sender,request,expectedSequence,label){
    if(this.disposed||expectedSequence!==this.sequence||!sender)throw Object.assign(Error(label+' page is not ready.'),{code:'CONNECTION_SUPERSEDED'});this.assertReady();const sequence=this.sequence,session=this.current.id,claim=this.claim;
    try{const result=await sender(session,{...request,claim});if(this.disposed||sequence!==this.sequence)throw Object.assign(Error('Discarded response from previous Session.'),{code:'CONNECTION_SUPERSEDED'});if(!result.ok)throw this.error(result.error);return result.value;}
    catch(error){this.lost(error,claim);throw error;}
  }
  bind(sequence=this.sequence){
    // A continuation from an old Panel must not start its next RPC in a newly
    // selected Session, even if the preceding await already returned.
    return (action,args={})=>this.call(action,args,sequence);
  }
  async call(action,args={},expectedSequence=this.sequence){
    const sequence=this.sequence,session=this.current,claim=this.claim,librarySequence=this.librarySequence;
    if(this.disposed||expectedSequence!==sequence)throw new Error('Discarded operation from previous workspace/session.');
    this.assertReady();let result;
    try{result=await this.send(session.id,{action,args,claim});if(!result.ok)throw this.error(result.error);}catch(error){this.lost(error,claim);throw error;}
    if(this.disposed || sequence!==this.sequence)throw new Error('Discarded response from previous workspace/session.');
    if(claim===this.claim)this.updateSelection(result.selection_status);
    if(action.startsWith('library')){this.updateLibrary(result.value?.library_settings);if(librarySequence!==this.librarySequence)throw new Error('Discarded response from previous Library root.');}
    if(!result.ok)throw Object.assign(new Error(`${result.error.code}: ${result.error.message}`),{details:result.error.details});if(result.value?.authoring_scope){this.authoringScope=result.value.authoring_scope;this.scopeChanged?.(this.authoringScope);}if(result.value?.character_method){this.characterMethod=result.value.character_method;this.methodChanged?.(this.characterMethod,result.value.skills);}return result.value;
  }
  updateLibrary(value,fresh=false){
    if(!value)return;
    if(!fresh&&this.librarySettings&&value.revision<this.librarySettings.revision)return;
    if(JSON.stringify(value)!==JSON.stringify(this.librarySettings)){this.librarySettings=value;this.librarySequence++;this.libraryChanged?.(value);}
  }
  updateSelection(value,fresh=false){
    if(!value)return;
    const previous=this.selectionStatus;
    if(previous&&previous.agent_generation===value.agent_generation&&previous.workspace_generation===value.workspace_generation&&previous.document_id===value.document_id&&value.revision<previous.revision)return;
    this.selectionStatus=value;
    if(!fresh&&value.changed&&JSON.stringify(previous)!==JSON.stringify(value))this.selectionChanged?.(value);
  }
  async downloadExport(request,expectedSequence=this.sequence){
    const sequence=this.sequence,session=this.current,claim=this.claim;
    const result=await this.human(this.sendDownload,request,expectedSequence,'Export download');
    if(this.disposed||sequence!==this.sequence||this.claim!==claim)throw new Error('Discarded download response from previous Session or page lease.');
    return result;
  }
  async sceanControl(request,expectedSequence=this.sequence){
    try{return await this.human(this.sendScean,request,expectedSequence,'SCEAN human');}
    catch(error){if(['start','startScript','publish'].includes(request.mode)&&this.connectionError(error)&&!['STALE_LEASE','STALE_WORKSPACE','LEASE','STUDIO_RECONNECTING','SESSION_ARCHIVED','WORKSPACE','SESSION'].includes(error.code))throw this.error({code:request.mode==='publish'?'PUBLICATION_UNCONFIRMED':'HANDOFF_UNCONFIRMED',message:request.mode==='publish'?'尚未收到劇本保存回執。連線恢復不會自動重送；請先核對保存結果，再用原請求重試。':'尚未收到開局回執。連線恢復不會自動重送；請先到舞臺核對，再由你決定是否用相同請求確認。',details:{request_id:request.request_id}});throw error;}
  }
  async setLibraryRoot(path,expectedSequence=this.sequence){
    const sequence=this.sequence,session=this.current,claim=this.claim;
    if(this.disposed||expectedSequence!==sequence||this.phase!=='ready'||!session||!claim||!this.sendLibrary)throw new Error('Human Library control is not ready.');
    const value=await this.human(this.sendLibrary,{path,expected_revision:this.librarySettings?.revision??0},expectedSequence,'Human Library');
    if(this.disposed||sequence!==this.sequence)throw new Error('Discarded Library setting response from previous Session.');
    this.updateLibrary(value);return value;
  }
  async setAuthoringScope(mode,expectedSequence=this.sequence){
    const sequence=this.sequence,session=this.current,claim=this.claim;
    if(expectedSequence!==sequence||this.phase!=='ready'||!session||!claim||!this.sendScope||!this.authoringScope)throw new Error('Human scope control is not ready.');
    const value=await this.human(this.sendScope,{mode,expected_epoch:this.authoringScope.epoch},expectedSequence,'Human scope');
    if(this.disposed||sequence!==this.sequence)throw new Error('Discarded scope response from previous Session.');
    if(claim===this.claim){this.authoringScope=value.authoring_scope;this.scopeChanged?.(this.authoringScope);}return value.authoring_scope;
  }
  async setCharacterMethod(name,expectedSequence=this.sequence){
    const sequence=this.sequence,session=this.current,claim=this.claim;
    if(expectedSequence!==sequence||this.phase!=='ready'||!session||!claim||!this.sendMethod||!this.characterMethod)throw new Error('Human character method control is not ready.');
    const value=await this.human(this.sendMethod,{name,expected_epoch:this.characterMethod.epoch},expectedSequence,'Human character method');
    if(this.disposed||sequence!==this.sequence)throw new Error('Discarded method response from previous Session.');
    if(claim===this.claim){this.characterMethod=value.character_method;this.methodChanged?.(this.characterMethod,value.skills);}return value.character_method;
  }
  async close(){
    this.disposed=true;++this.sequence;++this.discoverySequence;this.discovery?.controller.abort();this.discovery=null;this.observedRow=null;this.cancelFlight();this.clearRetry();this.phase='inactive';this.hide();this.clearTimer(this.timer);this.timer=null;
    const old=this.current,claim=this.claim;this.current=null;this.claim=null;
    if(old&&claim)await this.releaseClaim(old.id,claim);
    await Promise.allSettled([...this.pending]);
  }
  async reviewMaterials(request,expectedSequence=this.sequence){
    const sequence=this.sequence,session=this.current,claim=this.claim;
    if(expectedSequence!==sequence||this.phase!=='ready'||!session||!claim||!this.sendReview||!this.authoringScope)throw new Error('Human review page is not ready.');
    const value=await this.human(this.sendReview,{...request,expected_epoch:this.authoringScope.epoch},expectedSequence,'Human review');
    if(this.disposed||sequence!==this.sequence)throw new Error('Discarded review response from previous Session.');
    return value;
  }
}

    // Binding is authoritative. Optional book/Preset hydration must not delay
// navigation, and a browser-local entry intention can only be consumed once.
class AuthoringNavigation {
  constructor(){this.owner=crypto.randomUUID();this.used=new Set();}
  begin(sessionId,kind){return {owner:this.owner,id:crypto.randomUUID(),sessionId,kind};}
  consume(intent,{currentIntent,sessionId,sequence,currentSequence,claim,currentClaim,ready,live,doc,selection}){
    if(!intent||intent!==currentIntent||intent.owner!==this.owner||this.used.has(intent.id)||intent.sessionId!==sessionId||!['create','picker'].includes(intent.kind))return false;
    if(!live||!ready||sequence!==currentSequence||!claim||claim!==currentClaim||doc?.type!=='card'||selection?.binding_status?.status!=='bound'||selection.document_id!==doc.id||selection.revision!==doc.revision)return false;
    this.used.add(intent.id);return true;
  }
}

    // Public Typert descriptor over the existing authenticated DSH Connection.
// Shared verbatim by Host and generated Client; no command/session-log transport.
const cardstudioRemote = {
  package:'@local/dsh-card-studio-scean-test',
  descriptors:[{
    id:'@local/dsh-card-studio-scean-test#cardstudioScean/request',service:'cardstudioSceanBridge',namespace:'cardstudioScean',method:'request',
    invocation:{kind:'direct'},scope:{context:'agent',wire:'agentId'},
    parameters:[
      {name:'agent',wire:'agentId',source:'lookup',lookup:'agent',codec:{mode:'strict',typeSymbol:'@deepseek-ai/dsh-session/types#SessionId',create:()=>({parse(value){
        if(typeof value!=='string'||!value.trim())throw new TypeError('Expected an agent identity.');return value;
      }})}},
      {name:'request',wire:'request',source:'json',codec:{mode:'strict',typeSymbol:'@local/dsh-card-studio-scean-test#CardStudioRequest',create:()=>({parse(value){
        if(!value||typeof value!=='object'||Array.isArray(value)||typeof value.action!=='string')throw new TypeError('Expected a Card Studio action object.');return value;
      }})}},
    ],cancellation:{parameter:'signal'},result:{mode:'src-json'},
  }],
};

// Human-only immutable panel read. No arbitrary source, path, HTML or Agent
// dispatcher action is accepted; the Host rechecks receipt and live authority.
cardstudioRemote.descriptors.push({
  ...cardstudioRemote.descriptors[0],id:'@local/dsh-card-studio-scean-test#cardstudioScean/savedPanelPreview',method:'savedPanelPreview',
  parameters:[cardstudioRemote.descriptors[0].parameters[0],{
    name:'request',wire:'request',source:'json',codec:{mode:'strict',typeSymbol:'@local/dsh-card-studio-scean-test#HumanSavedPanelPreview',create:()=>({parse(value){
      if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['claim','artifact'].includes(key))||!value.claim||!value.artifact||typeof value.artifact!=='object'||Array.isArray(value.artifact))throw new TypeError('Expected a current human page and saved panel receipt.');return value;
    }})}
  }]
});

cardstudioRemote.descriptors.push({
  ...cardstudioRemote.descriptors[0],id:'@local/dsh-card-studio-scean-test#cardstudioScean/setCharacterMethod',method:'setCharacterMethod',
  parameters:[cardstudioRemote.descriptors[0].parameters[0],{
    name:'request',wire:'request',source:'json',codec:{mode:'strict',typeSymbol:'@local/dsh-card-studio-scean-test#HumanCharacterMethod',create:()=>({parse(value){
      if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['name','expected_epoch','claim'].includes(k))||!['character-authoring'].includes(value.name)||!Number.isSafeInteger(value.expected_epoch)||!value.claim)throw new TypeError('Expected a human Session character method request.');return value;
    }})}
  }]
});

// This is a separate client-side invocation, intentionally absent from the
// generic command dispatcher and all Agent tool action schemas.
cardstudioRemote.descriptors.push({
  ...cardstudioRemote.descriptors[0],
  id:'@local/dsh-card-studio-scean-test#cardstudioScean/setAuthoringScope',method:'setAuthoringScope',
  parameters:[cardstudioRemote.descriptors[0].parameters[0],{
    name:'request',wire:'request',source:'json',codec:{mode:'strict',typeSymbol:'@local/dsh-card-studio-scean-test#HumanScopeRequest',create:()=>({parse(value){
      if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['mode','expected_epoch','claim'].includes(k))||!['content','full'].includes(value.mode)||!Number.isSafeInteger(value.expected_epoch)||!value.claim)throw new TypeError('Expected a human Session scope request.');return value;
    }})}
  }]
});

// Human-only review invocation. Never admitted by generic request/command or Agent schemas.
cardstudioRemote.descriptors.push({
  ...cardstudioRemote.descriptors[0],id:'@local/dsh-card-studio-scean-test#cardstudioScean/reviewMaterials',method:'reviewMaterials',
  parameters:[cardstudioRemote.descriptors[0].parameters[0],{
    name:'request',wire:'request',source:'json',codec:{mode:'strict',typeSymbol:'@local/dsh-card-studio-scean-test#HumanMaterialReview',create:()=>({parse(value){
      const fields=['recycle','restore'].includes(value?.mode)?['mode','material_id','record_sha256','expected_recycle_revision','operation_id','expected_epoch','claim']:['mode','extraction_id','expected_revision','candidate_sha256','accepted_ids','edits','expected_epoch','claim'];
      if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!fields.includes(k))||!['edit','confirm','recycle','restore'].includes(value.mode)||!value.claim||!Number.isSafeInteger(value.expected_epoch))throw new TypeError('Expected a bound human material review.');return value;
    }})}
  }]
});

// Human folder choice is deliberately absent from Agent command/action schemas.
cardstudioRemote.descriptors.push({
  ...cardstudioRemote.descriptors[0],id:'@local/dsh-card-studio-scean-test#cardstudioScean/setLibraryRoot',method:'setLibraryRoot',
  parameters:[cardstudioRemote.descriptors[0].parameters[0],{
    name:'request',wire:'request',source:'json',codec:{mode:'strict',typeSymbol:'@local/dsh-card-studio-scean-test#HumanLibraryRoot',create:()=>({parse(value){
      if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['path','expected_revision','claim'].includes(k))||value.path!==null&&typeof value.path!=='string'||!Number.isSafeInteger(value.expected_revision)||!value.claim)throw new TypeError('Expected a human Library folder request.');return value;
    }})}
  }]
});

// Human-only explicit saved-snapshot handoff and readonly Inspector. Never an Agent tool.
cardstudioRemote.descriptors.push({
  ...cardstudioRemote.descriptors[0],id:'@local/dsh-card-studio-scean-test#cardstudioScean/sceanControl',method:'sceanControl',
  parameters:[cardstudioRemote.descriptors[0].parameters[0],{
    name:'request',wire:'request',source:'json',codec:{mode:'strict',typeSymbol:'@local/dsh-card-studio-scean-test#HumanSceanControl',create:()=>({parse(value){
      if(value?.mode?.startsWith('art_')){
        const modes=['list','subject','preview','status','import','bundle_import','bundle_export','archive','assign','unlink','style','grant','vision_grant'];
        if(!modes.includes(value.mode.slice(4))||!value.claim||!value.args||typeof value.args!=='object'||Array.isArray(value.args)||Object.keys(value).some(k=>!['mode','claim','args'].includes(k)))throw new TypeError('Expected a current human artwork operation.');
        return value;
      }
      if(value?.mode?.startsWith('diagnosis_')){
        const fields={diagnosis_list:['offset'],diagnosis_grant:['runId','ranges','fromTurn','toTurn','ttlMs','acknowledgement'],diagnosis_status:[],diagnosis_consent:['expected_revision'],diagnosis_revoke:[]}[value.mode];
        if(!fields||!value.claim||Object.keys(value).some(k=>!['mode','claim',...fields].includes(k)))throw new TypeError('Expected a human diagnosis selection, bounded consent or revocation.');
        if(value.mode==='diagnosis_grant'&&typeof value.runId!=='string'||value.mode==='diagnosis_consent'&&!Number.isSafeInteger(value.expected_revision))throw new TypeError('Exact Run or saved repair revision is required.');
        return value;
      }
      const fields={portableExport:['format','document_id','script_id','script_hash','cover_base64','acknowledgement'],portableImport:['bytes_base64','name','destination','request_id','asset_id'],portableLibrary:[],architectRead:['document_id','expected_revision'],architectSave:['document_id','expected_revision','changes'],start:['document_id','expected_revision','expected_preset_revision','worldbook_document_id','worldbook_revision','preset','characters','characters_revision','request_id','illustration_manifest_hash'],prepare:['document_id','expected_revision','expected_preset_revision','worldbook_document_id','worldbook_revision','preset','characters','characters_revision'],publish:['document_id','expected_revision','expected_preset_revision','worldbook_document_id','worldbook_revision','preset','characters','characters_revision','request_id','worldbook_acknowledgement','illustration_manifest_hash'],inspectPreparation:['document_id','expected_revision','expected_preset_revision','worldbook_document_id','worldbook_revision','preset','characters','characters_revision'],prepareStatus:['request_id'],worksIndex:[],readiness:['document_id'],startScript:['script_id','script_hash','expected_revision','request_id'],inspect:['runId','binding'],attach:['runId','binding'],presetRead:['document_id'],presetSave:['document_id','expected_revision','expected_preset_revision','preset','operation_id'],presetStatus:['document_id','operation_id']};
      const allowed=fields[value?.mode];
      if(!value||typeof value!=='object'||Array.isArray(value)||!allowed||Object.keys(value).some(k=>!['mode','claim',...allowed].includes(k))||!value.claim)throw new TypeError('Expected a current human SCEAN control request.');
      if(['start','prepare','publish','inspectPreparation','architectRead','architectSave'].includes(value.mode)&&(typeof value.document_id!=='string'||!Number.isSafeInteger(value.expected_revision)))throw new TypeError('Select a saved revision.');
      if(['publish','prepareStatus','startScript'].includes(value.mode)&&(typeof value.request_id!=='string'||!/^[A-Za-z0-9-]{16,100}$/.test(value.request_id)))throw new TypeError('Use a stable publication or operation request identity.');
      if(value.worldbook_acknowledgement!==undefined&&(typeof value.worldbook_acknowledgement!=='string'||!/^[a-f0-9]{64}$/.test(value.worldbook_acknowledgement)))throw new TypeError('Use a current worldbook compatibility acknowledgement.');
      if(value.mode==='startScript'&&(typeof value.script_id!=='string'||!/^[a-f0-9]{64}$/.test(value.script_hash??'')||!Number.isSafeInteger(value.expected_revision)))throw new TypeError('Use an exact saved script receipt.');
      if(['inspect','attach'].includes(value.mode)&&(typeof value.runId!=='string'||!value.binding))throw new TypeError('Explicit inspection binding is required.');
      if(value.mode==='portableExport'&&(!['png','json'].includes(value.format)||typeof value.script_id!=='string'||value.acknowledgement!=='export-private-script-asset'))throw new TypeError('Explicitly confirm a saved-script export.');
      if(value.mode==='portableImport'&&(!['library','working'].includes(value.destination)||typeof value.bytes_base64!=='string'&&typeof value.asset_id!=='string'))throw new TypeError('Choose a portable file or a saved library asset and destination.');
      if(value.mode==='readiness'&&(typeof value.document_id!=='string'||!value.document_id))throw new TypeError('Readiness requires the bound working card.');
      if(value.mode.startsWith('preset')&&(typeof value.document_id!=='string'||!value.document_id))throw new TypeError('Preset requires the bound working card.');
      if(['presetSave','presetStatus'].includes(value.mode)&&(typeof value.operation_id!=='string'||!/^[A-Za-z0-9-]{16,100}$/.test(value.operation_id)))throw new TypeError('Use the original Preset save operation identity.');
      if(value.expected_preset_revision!==undefined&&(!Number.isSafeInteger(value.expected_preset_revision)||value.expected_preset_revision<0))throw new TypeError('Use the saved Preset revision.');
      if(value.mode==='presetSave'&&(!Number.isSafeInteger(value.expected_revision)||value.expected_revision<0||!Number.isSafeInteger(value.expected_preset_revision)||!value.preset||typeof value.preset!=='object'||Array.isArray(value.preset)))throw new TypeError('Save complete Preset JSON with exact card and Preset revisions.');
      return value;
    }})}
  }]
});

// Browser downloads use existing authenticated RPC and exact export receipts.
// No path, URL or generic/model action is admitted.
cardstudioRemote.descriptors.push({
  ...cardstudioRemote.descriptors[0],id:'@local/dsh-card-studio-scean-test#cardstudioScean/downloadExport',method:'downloadExport',
  parameters:[cardstudioRemote.descriptors[0].parameters[0],{
    name:'request',wire:'request',source:'json',codec:{mode:'strict',typeSymbol:'@local/dsh-card-studio-scean-test#HumanExportDownload',create:()=>({parse(value){
      const keys=['mode','receipt_id','document_id','expected_revision','sha256','offset','claim'];
      if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key))||!['chunk','release'].includes(value.mode)||!value.claim||typeof value.receipt_id!=='string'||typeof value.document_id!=='string'||!Number.isSafeInteger(value.expected_revision)||!/^[a-f0-9]{64}$/.test(value.sha256)||value.mode==='chunk'&&!Number.isSafeInteger(value.offset))throw new TypeError('Expected a bound human export download receipt.');return value;
    }})}
  }]
});

    // Embedded by the existing client build; only readonly text/pixel projections.
function createLibraryComponents({React,h,ctx,t,controller,useUpdates,css,viewCache,isDirty,getFolderRemote}) {
  const cache=new Map();let imagesEnabled=false;
  const ref=row=>({item_id:row.item_id,source_sha256:row.source_sha256});
  function ReadonlyDocumentViewer({projection,onMore}){
    if(!projection)return null;
    return h('section',{'data-view':'readonly-document',className:'csscean-box csscean-readonly'},h('p',{className:'csscean-badge csscean-notice','data-coverage':projection.coverage},t('libraryCoverage')+' · '+projection.coverage),
      ...(projection.evidence??[]).map(row=>h('article',{key:row.locator,className:'csscean-section-space'},h('strong',null,t('field_'+row.field)===('field_'+row.field)?row.field:t('field_'+row.field)),h('p',{className:'csscean-muted csscean-path csscean-mono'},row.locator+' · '+row.raw_start+'–'+row.raw_end+' / '+row.total_characters),h('pre',{className:'csscean-prose','data-evidence':row.locator},row.text),onMore&&row.raw_end<row.total_characters?h('button',{className:'csscean-button',onClick:()=>onMore(row)},t('libraryMore')):null)),
      projection.omitted?h('p',{role:'note'},t('libraryOmitted')+' '+projection.omitted):null);
  }
  // Visible consumers own cache entries. Offscreen/unmounted consumers release
  // them; new visible/selected rows can evict LRU entries. Only one RPC runs,
  // and every late reply is guarded by generation, visibility and Session.
  function gallery(){
    const g={items:new Map(),visible:new Map(),listeners:new Set(),epoch:0,running:false,enabled:false};
    g.emit=()=>{for(const fn of g.listeners)fn();};
    g.clear=()=>{g.epoch++;g.items.clear();g.visible.clear();g.emit();};
    g.touch=key=>{const image=g.items.get(key);if(image){g.items.delete(key);g.items.set(key,image);}};
    g.pump=()=>{
      if(!g.enabled||g.running)return;
      const next=[...g.visible.entries()].reverse().find(([,view])=>view.want&&view.valid());
      if(!next)return;const [key,view]=next,epoch=g.epoch;view.want=false;g.running=true;
      (async()=>{
        let result;try{result=await view.call('library_image',ref(view.row));if(typeof result.data_url!=='string'||!result.data_url.startsWith('data:image/png;base64,')||result.bytes>524288||result.width>256||result.height>256)throw new Error(t('libraryImageUnavailable'));}
        catch(error){result={error:error.message};}
        if(g.enabled&&epoch===g.epoch&&g.visible.has(key)&&view.valid()){
          g.items.delete(key);g.items.set(key,result);
          while(g.items.size>4||[...g.items.values()].reduce((n,x)=>n+(x.bytes??0),0)>2097152)g.items.delete(g.items.keys().next().value);
          g.emit();
        }
      })().finally(()=>{g.running=false;g.pump();});
    };
    g.release=(key,token)=>{
      const view=g.visible.get(key);if(!view)return;view.tokens.delete(token);
      if(!view.tokens.size){g.visible.delete(key);if(g.items.delete(key))g.emit();}
      g.pump();
    };
    g.view=(row,token,visible,call,valid)=>{
      const key=row.item_id+':'+row.source_sha256;
      if(!visible){g.release(key,token);return;}
      if(!g.enabled||!valid())return;
      let view=g.visible.get(key);
      if(!view){view={row,call,valid,tokens:new Set(),want:!g.items.has(key)};g.visible.set(key,view);}
      if(!view.tokens.has(token)){view.tokens.add(token);if(!g.items.has(key))view.want=true;else g.touch(key);}
      g.pump();
    };
    return g;
  }
  function SourceImage({row,manager,call,valid,epoch}){
    const node=React.useRef(null),[,update]=React.useReducer(n=>n+1,0),key=row.item_id+':'+row.source_sha256;
    React.useEffect(()=>{let active=true;const token=Symbol('visible-image'),change=()=>{if(active)update();};manager.listeners.add(change);
      const root=node.current.closest('.csscean-panel');
      const measure=()=>{const bounds=node.current.getBoundingClientRect(),clip=root?.getBoundingClientRect();manager.view(row,token,bounds.width>0&&bounds.height>0&&bounds.bottom>Math.max(0,clip?.top??0)&&bounds.top<Math.min(window.innerHeight,clip?.bottom??window.innerHeight)&&bounds.right>Math.max(0,clip?.left??0)&&bounds.left<Math.min(window.innerWidth,clip?.right??window.innerWidth),call,valid);};
      const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(measure,{root}):null;
      if(observer)observer.observe(node.current);root?.addEventListener('scroll',measure,{passive:true});window.addEventListener('resize',measure);measure();
      return()=>{active=false;observer?.disconnect();root?.removeEventListener('scroll',measure);window.removeEventListener('resize',measure);manager.listeners.delete(change);manager.release(key,token);};
    },[key,epoch]);
    const image=manager.items.get(key);
    return h('figure',{ref:node,className:'csscean-library-image','data-image-source':row.item_id},image?.data_url?h('img',{src:image.data_url,alt:row.relative_path,width:128,height:128,decoding:'async',loading:'lazy'}):h('span',{className:'csscean-muted'},image?.error??t('libraryImageWaiting')),h('figcaption',{className:'csscean-muted',title:row.relative_path},row.relative_path));
  }
  function LibraryPanel({sequence}){
    useUpdates();const sessionId=controller.current?.id,ready=controller.phase==='ready',rootEpoch=controller.librarySequence,cacheKey=sessionId+':'+rootEpoch;
    const [v,setView]=React.useState(()=>cache.get(cacheKey)??{list:null,query:'',selected:null,projection:null,versions:null,entries:null,entry:null,error:'',offset:0,sourceStale:false});
    const [busy,setBusy]=React.useState(false),[scanBusy,setScanBusy]=React.useState(false),[folderAvailable,setFolderAvailable]=React.useState(false),[showImages,setShowImages]=React.useState(imagesEnabled),[imageEpoch,setImageEpoch]=React.useState(0);
    const [libraryPath,setLibraryPath]=React.useState(controller.librarySettings?.path??controller.root+'/library');
    const state=React.useRef(v),live=React.useRef(true),lock=React.useRef(false),scanLock=React.useRef(false),selection=React.useRef(0),listing=React.useRef(0),images=React.useRef(null);state.current=v;
    if(!images.current)images.current=gallery();images.current.enabled=showImages;
    const call=controller.bind(sequence),valid=()=>live.current&&controller.sequence===sequence&&controller.librarySequence===rootEpoch;
    const setV=change=>{if(!valid())return;const next={...state.current,...change};state.current=next;cache.set(cacheKey,next);setView(next);};
    const run=async fn=>{if(!valid()||lock.current)return;lock.current=true;setBusy(true);setV({error:''});try{await fn();}catch(error){if(valid())setV({error:error.message});}finally{lock.current=false;if(valid())setBusy(false);}};
    const source=()=>ref(state.current.selected);
    const list=async(offset=0)=>{const ticket=++listing.current,query=state.current.query,value=await call('library',{action:query.trim()?'search':'list',...query.trim()?{query,limit:20}:{offset,limit:20}});if(ticket===listing.current&&query===state.current.query)setV({list:value,offset});};
    const open=async row=>{
      const ticket=++selection.current,args=ref(row),projection=await call('library',{action:'read',...args,budget:12000}),entries=await call('library',{action:'entries',...args,limit:20});
      if(ticket===selection.current)setV({selected:row,projection,entries,entry:null,versions:null,sourceStale:false,error:''});
    };
    const refresh=async(rebuild=false)=>{
      if(!valid()||scanLock.current)return;scanLock.current=true;setScanBusy(true);setV({error:''});
      try{
        await call('library',{action:rebuild?'rebuild':'refresh'});await list(state.current.offset);
        images.current.clear();if(valid())setImageEpoch(n=>n+1);
        const ticket=selection.current,row=state.current.selected;
        if(row)try{await call('library',{action:'read',...ref(row),fields:['name'],budget:256});if(ticket===selection.current)setV({sourceStale:false});}
        catch(error){if(ticket===selection.current&&!lock.current&&state.current.selected?.item_id===row.item_id&&state.current.selected?.source_sha256===row.source_sha256){setV({projection:null,entry:null,versions:null,entries:null,sourceStale:true});throw error;}}
      }catch(error){if(valid())setV({error:error.message});}
      finally{scanLock.current=false;if(valid())setScanBusy(false);}
    };
    React.useEffect(()=>{live.current=true;if(ready)refresh();return()=>{live.current=false;images.current.enabled=false;images.current.clear();};},[ready]);
    const remote=getFolderRemote?.();
    React.useEffect(()=>{let active=true;setFolderAvailable(false);if(remote?.canOpenWorkspacePath&&remote?.openWorkspacePath)remote.canOpenWorkspacePath().then(result=>{if(active)setFolderAvailable(result?.ok===true&&result.value===true);}).catch(()=>{});return()=>{active=false;};},[remote]);
    const button=(label,fn,disabled=false,className='')=>h('button',{className:'csscean-button '+className,disabled:busy||!ready||disabled,onClick:()=>run(fn)},t(label));
    const scanButton=(label,rebuild=false)=>h('button',{className:'csscean-button '+(rebuild?'csscean-maintenance':''),disabled:scanBusy||!ready,onClick:()=>refresh(rebuild)},t(label));
    const pages=(rows,load)=>rows?h('div',{className:'csscean-row'},h('span',null,rows.total??rows.items.length),button('previous',()=>load(Math.max(0,(rows.offset??0)-20)),!(rows.offset>0)),button('next',()=>load((rows.offset??0)+20),!(rows.total>(rows.offset??0)+20))):null;
    const image=row=>showImages&&row?.format==='png'?h(SourceImage,{row,manager:images.current,call,valid,epoch:imageEpoch}):null;
    return h('div',{className:'csscean-panel','data-page':'library'},h('style',null,css),h('div',{className:'csscean-shell'},
      h('div',{className:'csscean-row csscean-head csscean-toolbar'},h('h2',null,t('library')+' 1.2.0'),h('span',{className:'csscean-spacer'}),h('button',{className:'csscean-button',disabled:busy,onClick:()=>ctx.layout.selectPanel('local-cardstudio-scean-materials')},t('materials')),h('button',{className:'csscean-button',disabled:busy,onClick:()=>ctx.layout.selectPanel('local-cardstudio-scean')},t('title')),h('button',{className:'csscean-button',disabled:busy,onClick:()=>ctx.layout.selectPanel(null)},t('back'))),
      h('p',{className:'csscean-path csscean-mono'},controller.librarySettings?.path??controller.root+'/library/'),h('p',{role:'note',className:'csscean-notice csscean-readonly'},t('libraryHint')),
      h('p',{className:'csscean-muted'},t('libraryFolderHint')),h('div',{className:'csscean-row'},h('input',{'aria-label':t('libraryChooseFolder'),value:libraryPath,maxLength:1024,onChange:event=>setLibraryPath(event.target.value)}),button('libraryChooseFolder',()=>controller.setLibraryRoot(libraryPath,sequence),!libraryPath.trim()),button('libraryDefaultFolder',()=>controller.setLibraryRoot(null,sequence),!controller.librarySettings?.custom)),
      controller.librarySettings?.error?h('p',{role:'alert',className:'csscean-error'},controller.librarySettings.error.code+': '+controller.librarySettings.error.message):null,
      h('details',null,h('summary',null,t('libraryAgent')),h('p',null,t('libraryAgentHint')),h('code',null,'cardstudio_scean_library · search → read / entries / entry')),
      h('div',{className:'csscean-row'},h('input',{'aria-label':t('librarySearch'),placeholder:t('librarySearch'),value:v.query,onChange:e=>setV({query:e.target.value}),onKeyDown:e=>{if(e.key==='Enter')run(()=>list());}}),button('search',()=>list()),scanButton('refresh'),scanButton('libraryRebuild',true),button('libraryOpenFolder',async()=>{const folder=await call('library_folder',{});if(typeof folder.path!=='string'||!remote?.openWorkspacePath)throw new Error(t('folderUnavailable'));const result=await remote.openWorkspacePath({path:folder.path});if(result?.ok!==true)throw new Error(result?.error?.message??t('folderUnavailable'));},!folderAvailable)),
      h('label',{className:'csscean-library-toggle'},h('input',{type:'checkbox',checked:showImages,onChange:e=>{imagesEnabled=e.target.checked;images.current.clear();setShowImages(imagesEnabled);setImageEpoch(n=>n+1);}}),' '+t('libraryImages')),
      showImages?h('p',{className:'csscean-muted'},t('libraryImageHint')):null,
      h('p',{role:v.error?'alert':'status','aria-live':'polite','aria-busy':busy||scanBusy,className:'csscean-muted csscean-library-status'+(v.error?' csscean-error':''),'data-error':!!v.error,title:v.error||undefined},v.error||(busy?t('working'):scanBusy?t('libraryScanning'):t('libraryIdle'))),
      v.list?h('p',{className:'csscean-notice','data-complete':v.list.complete},t(v.list.complete?'libraryComplete':'libraryIncomplete')+' · '+v.list.source_count+' · '+v.list.index_generation):null,
      v.list?.diagnostics?.length?h('details',null,h('summary',null,t('diagnostics')),h('pre',null,JSON.stringify(v.list.diagnostics,null,2))):null,
      h('div',{className:'csscean-grid'},h('aside',{className:'csscean-side'},h('section',{className:'csscean-box'},h('div',{className:'csscean-list'},...(v.list?.items??[]).map(row=>h('article',{key:row.item_id},image(row.image_source?{...row.image_source,format:'png'}:row),buttonRow(row),...(row.evidence??[]).map(e=>h('p',{key:e.locator,className:'csscean-summary'},e.field+' · '+e.text))))),!v.query.trim()?pages(v.list,list):null)),
        v.selected?h('section',{className:'csscean-view csscean-box csscean-library-selection','data-stale':v.sourceStale},h('h3',null,v.selected.name),h('p',{className:'csscean-muted csscean-path csscean-mono'},v.selected.relative_path+' · '+v.selected.source_sha256),h('p',{className:'csscean-notice csscean-readonly'},t('libraryReadonly')),!v.sourceStale?image(v.selected):null,
          h('div',{className:'csscean-row'},button('libraryCopy',async()=>{
            if(isDirty(viewCache.get(sessionId)??{}))throw new Error(t('libraryDraft'));
            await call('library_copy',source());viewCache.delete(sessionId);ctx.layout.selectPanel('local-cardstudio-scean');
          },v.sourceStale,'csscean-primary'),button('libraryVersions',async()=>setV({versions:await call('library',{action:'variants',...source(),limit:20})}),v.sourceStale)),
          v.versions?h('section',{className:'csscean-box'},h('p',null,t('libraryIdentity')),h('div',{className:'csscean-list'},...v.versions.items.map(buttonRow)),pages(v.versions,async offset=>setV({versions:await call('library',{action:'variants',...source(),offset,limit:20})}))):null,
          v.projection?.warnings?.length?h('details',null,h('summary',null,t('diagnostics')),h('pre',null,JSON.stringify(v.projection.warnings,null,2))):null,
          h('div',{className:'csscean-row'},...['description','personality','scenario','first_mes','alternate_greetings','mes_example','creator_notes','system_prompt','post_history_instructions','tags','creator'].map(field=>button('field_'+field,async()=>setV({projection:await call('library',{action:'read',...source(),fields:[field],budget:12000}),entry:null}),v.sourceStale))),
          h(ReadonlyDocumentViewer,{projection:v.entry??v.projection,onMore:row=>run(async()=>setV({entry:null,projection:await call('library',{action:'read',...source(),locators:[row.locator],offset:row.raw_end,budget:12000})}))}),
          h('section',{className:'csscean-box csscean-section-space'},h('h3',null,t('book')),h('div',{className:'csscean-list'},...(v.entries?.items??[]).map(entry=>h('button',{key:entry.index,className:'csscean-button',disabled:busy||v.sourceStale,onClick:()=>run(async()=>setV({entry:await call('library',{action:'entry',...source(),entry_index:entry.index,budget:12000})}))},entry.comment||entry.keys.join(', ')||String(entry.index),h('small',{className:'csscean-muted'},' · '+t(entry.enabled?'enabled':'disabled'))))),pages(v.entries,async offset=>setV({entries:await call('library',{action:'entries',...source(),offset,limit:20})})))):h('p',null,t('libraryChoose')))));
    function buttonRow(row){return h('button',{key:row.item_id,className:'csscean-button csscean-tile','data-selected':v.selected?.item_id===row.item_id&&v.selected?.source_sha256===row.source_sha256,disabled:busy||!ready||row.state!=='ready'||row.freshness&&row.freshness!=='verified',onClick:()=>run(()=>open(row))},h('strong',null,row.name),h('span',{className:'csscean-muted csscean-path'},(row.format??row.relative_path?.split('.').pop()?.toLowerCase()??'')+' · '+row.relative_path),h('span',{className:'csscean-muted'},(row.tags??[]).join(' · ')),h('small',null,row.error?.code??row.freshness??row.coverage),row.source_count>1?h('small',null,t('libraryVersions')+' · '+row.source_count):null);}
  }
  return {LibraryPanel,ReadonlyDocumentViewer};
}

    // Embedded by the existing client builder. Plain text only; no source/card execution.
function createMaterialComponents({React,h,ctx,t,controller,useUpdates,css,ScopeControl}){
  const views=new Map();
  const ref=r=>({material_id:r.material_id,record_sha256:r.record_sha256});
  function MaterialPanel({sequence}){
    useUpdates();const valid=()=>sequence===controller.sequence&&!controller.disposed,call=controller.bind(sequence),key=sequence;
    const initial=()=>{for(const old of views.keys())if(old!==key)views.delete(old);return views.get(key)??{tab:'catalog',catalog:{items:[],total:0,offset:0,limit:20},recycle:{items:[],total:0,offset:0,limit:20},sources:{items:[],total:0,offset:0,limit:20},candidates:{items:[],total:0,offset:0,limit:20},selected:[],accepted:[],intent:'',query:'',batch:null,edits:{},material:null,projection:null,confirm:null};};
    const [v,update]=React.useState(initial),[busy,setBusy]=React.useState(false),[notice,setNotice]=React.useState(''),[done,setDone]=React.useState('');const state=React.useRef(v),lock=React.useRef(false),mounted=React.useRef(true),dialogRef=React.useRef(null),returnFocus=React.useRef(null);
    const setV=patch=>{if(!mounted.current||!valid())return;update(previous=>{const next={...previous,...(typeof patch==='function'?patch(previous):patch)};state.current=next;views.set(key,next);return next;});};
    React.useEffect(()=>()=>{mounted.current=false;},[]);
    const run=async(fn)=>{if(lock.current||!valid()||controller.phase!=='ready')return;lock.current=true;setBusy(true);setNotice('');setDone('');try{await fn();}catch(e){if(mounted.current&&valid()){const code=/^([A-Z_]+):/.exec(e.message??'')?.[1],key={MATERIAL_RECYCLED:'materialRecycledError',MATERIAL_RECYCLE_CHANGED:'materialRecycleChanged',MATERIAL_NOT_FOUND:'materialMissing',MATERIAL_RECYCLE_IO:'materialRecycleError',MATERIAL_RECYCLE_STATE:'materialRecycleError'}[code];if(code==='MATERIAL_RECYCLED')setV({selected:[],pinned:null});setNotice(key?t(key):e.message);}}finally{lock.current=false;if(mounted.current&&valid())setBusy(false);}};
    const load=async(tab=state.current.tab,offset=0)=>{
      if(tab==='sources'){await call('library',{action:'refresh'});setV({sources:await call('material',{action:'source_status',offset,limit:20})});}
      else if(tab==='candidates')setV({candidates:await call('material',{action:'candidates',offset,limit:20})});
      else if(tab==='recycle'){let recycle=await call('material',{action:'recycle_bin',offset,limit:20});if(offset>0&&offset>=recycle.total)recycle=await call('material',{action:'recycle_bin',offset:Math.max(0,Math.floor((recycle.total-1)/20)*20),limit:20});setV({recycle});}
      else {let catalog=await call('material',{action:'catalog',offset,limit:20});if(offset>0&&offset>=catalog.total)catalog=await call('material',{action:'catalog',offset:Math.max(0,Math.floor((catalog.total-1)/20)*20),limit:20});setV({catalog});}
    };
    React.useEffect(()=>{if(controller.phase==='ready')run(()=>load());},[controller.phase]);
    const btn=(label,fn,disabled=false,props={})=>h('button',{...props,className:'csscean-button '+(props.className??''),disabled:busy||disabled||controller.phase!=='ready',onClick:()=>run(fn)},t(label));
    const pagination=(list,tab)=>h('div',{className:'csscean-row'},btn('previous',()=>load(tab,Math.max(0,list.offset-20)),list.offset===0),h('span',null,list.offset+' / '+list.total),btn('next',()=>load(tab,list.offset+20),list.offset+20>=list.total));
    const openBatch=async(id)=>{const b=await call('material',{action:'candidate',extraction_id:id});setV({batch:b,edits:{},accepted:b.candidates.map(c=>c.candidate_id),receipt:null});};
    const edit=(id,field,value)=>setV(previous=>({edits:{...previous.edits,[id]:{...(previous.edits[id]??{}),[field]:value}}}));
    const humanRequest=mode=>({mode,extraction_id:state.current.batch.extraction_id,expected_revision:state.current.batch.revision,candidate_sha256:state.current.batch.candidate_sha256});
    const review=async()=>{const result=await controller.reviewMaterials({...humanRequest('confirm'),accepted_ids:state.current.accepted},sequence);setV({receipt:result.receipt,batch:null,edits:{},accepted:[]});await load('candidates');};
    const askRecycle=(mode,row)=>{returnFocus.current=document.activeElement;setV({confirm:{mode,row,operation_id:crypto.randomUUID()}});};
    React.useEffect(()=>{if(v.confirm){if(!busy)dialogRef.current?.querySelector('button')?.focus();}else if(returnFocus.current?.isConnected){returnFocus.current.focus();returnFocus.current=null;}},[v.confirm,busy]);
    const changeRecycle=async()=>{
      const {mode,row,operation_id}=state.current.confirm;
      await controller.reviewMaterials({mode,...ref(row),expected_recycle_revision:row.recycle_revision,operation_id},sequence);
      setV({confirm:null,selected:state.current.selected.filter(r=>r.material_id!==row.material_id),pinned:null,material:null,projection:null,query:''});
      await load(state.current.tab,state.current[state.current.tab]?.offset??0);setDone(t(mode==='recycle'?'materialRecycledDone':'materialRestoredDone'));
    };
    const recycleList=h('section',{'data-material-tab':'recycle'},h('p',{className:'csscean-notice'},t('materialRecycleHint')),...v.recycle.items.map(r=>h('article',{key:r.material_id,className:'csscean-box csscean-section-space csscean-material-card','data-recycled-material':r.material_id},h('h3',{className:'csscean-material-title'},r.title),h('p',{className:'csscean-path csscean-mono'},r.material_id+'.json'),h('p',{className:'csscean-summary'},r.summary),btn('materialRestore',async()=>askRecycle('restore',r),r.state==='changed',{'aria-label':t('materialRestore')+': '+r.title,'data-action':'material-restore'}))),!v.recycle.items.length?h('p',null,t('materialRecycleEmpty')):null,pagination(v.recycle,'recycle'));
    const confirmation=v.confirm?h('div',{className:'csscean-overlay'},h('section',{ref:dialogRef,role:'dialog','aria-modal':true,'aria-labelledby':'csscean-material-confirm-title',className:'csscean-dialog csscean-box',onKeyDown:e=>{if(e.key==='Escape'&&!busy){e.preventDefault();setV({confirm:null});}if(e.key==='Tab'){const buttons=[...dialogRef.current.querySelectorAll('button:not(:disabled)')],index=buttons.indexOf(document.activeElement);if(buttons.length){e.preventDefault();buttons[(index+(e.shiftKey?-1:1)+buttons.length)%buttons.length].focus();}}}},h('h3',{id:'csscean-material-confirm-title'},t(v.confirm.mode==='recycle'?'materialRecycle':'materialRestore')),h('strong',{className:'csscean-material-title'},v.confirm.row.title),h('p',{className:'csscean-path csscean-mono'},t('materialFile')+': '+v.confirm.row.material_id+'.json'),h('p',null,t(v.confirm.mode==='recycle'?'materialRecycleConfirm':'materialRestoreConfirm')),notice?h('p',{role:'alert',className:'csscean-error'},notice):null,h('div',{className:'csscean-row'},btn('cancel',async()=>setV({confirm:null})),btn(v.confirm.mode==='recycle'?'materialRecycle':'materialRestore',changeRecycle,false,{'data-action':'material-recycle-confirm',className:'csscean-primary'})),busy?h('p',{role:'status'},t('working')):null)):null;
    const candidateView=v.batch?h('section',{className:'csscean-box csscean-review','data-material-review':v.batch.extraction_id},h('h3',null,t('materialReview')),h('p',null,v.batch.intent),h('p',{className:'csscean-notice'},t('materialReviewHint')),h('pre',null,JSON.stringify(v.batch.sources,null,2)),
      ...v.batch.candidates.map(c=>h('article',{key:c.candidate_id,className:'csscean-box csscean-section-space csscean-candidate','data-selected':v.accepted.includes(c.candidate_id),'data-material-candidate':c.candidate_id},h('label',null,h('input',{type:'checkbox',checked:v.accepted.includes(c.candidate_id),disabled:busy,onChange:e=>setV(previous=>({accepted:e.target.checked?[...previous.accepted,c.candidate_id]:previous.accepted.filter(id=>id!==c.candidate_id)}))}),c.kind==='character'?t('materialCharacter'):t('materialWorldbook')),
        ...['title','summary','body','use_notes'].map(field=>h('label',{key:field},t('material_'+field),field==='title'?h('input',{'data-material-editor':field,value:v.edits[c.candidate_id]?.[field]??c[field],disabled:busy,onChange:e=>edit(c.candidate_id,field,e.target.value)}):h('textarea',{'data-material-editor':field,className:field==='body'?'csscean-body':undefined,value:v.edits[c.candidate_id]?.[field]??c[field],disabled:busy,onChange:e=>edit(c.candidate_id,field,e.target.value)}))),h('details',null,h('summary',null,t('materialProvenance')),h('pre',null,JSON.stringify(c.provenance,null,2))))),
      h('div',{className:'csscean-row'},btn('materialSaveEdits',async()=>{const edits=Object.entries(state.current.edits).map(([candidate_id,fields])=>({candidate_id,...fields}));const b=await controller.reviewMaterials({...humanRequest('edit'),edits},sequence);setV({batch:b,edits:{}});},!Object.keys(v.edits).length,{className:Object.keys(v.edits).length?'csscean-primary':''}),btn(v.accepted.length?'materialConfirm':'materialZero',review,Object.keys(v.edits).length>0,{className:Object.keys(v.edits).length?'':'csscean-primary','data-action':'material-human-confirm'}),btn('materialCloseReview',async()=>setV({batch:null,edits:{}})))):null;
    const sources=h('section',{'data-material-tab':'sources'},h('p',{className:'csscean-muted'},t('materialSourceHint')),...v.sources.items.map(row=>h('article',{className:'csscean-box csscean-section-space csscean-material-source',key:row.item_id},h('strong',null,row.name),h('p',{'data-extraction-state':row.extraction_status},row.extraction_label+' · '+row.relative_path),h('small',{className:'csscean-mono'},row.extraction_receipt?JSON.stringify(row.extraction_receipt):row.freshness),h('label',null,t('materialIntent'),h('input',{value:v.intent,maxLength:2000,onChange:e=>setV({intent:e.target.value})})),btn('materialBegin',async()=>{const b=await call('material',{action:'begin',intent:state.current.intent,sources:[{type:'library',item_id:row.item_id,source_sha256:row.source_sha256}]});setV({tab:'candidates',batch:b,edits:{},accepted:[],receipt:null});await load('candidates');},!v.intent.trim()||row.freshness!=='verified'))),pagination(v.sources,'sources'));
    const candidates=h('section',{'data-material-tab':'candidates'},h('p',{className:'csscean-muted'},t('materialAgentHint')),...v.candidates.items.map(b=>btn('materialOpenCandidate',()=>openBatch(b.extraction_id),false,{key:b.extraction_id,title:b.intent})),!v.candidates.items.length?h('p',null,t('materialNoCandidates')):null,pagination(v.candidates,'candidates'),candidateView,v.receipt?h('pre',{'data-extraction-receipt':v.receipt.extraction_id},JSON.stringify(v.receipt,null,2)):null);
    const catalog=h('section',{'data-material-tab':'catalog'},h('p',{className:'csscean-muted'},t('materialCatalogHint')),h('div',{className:'csscean-row'},h('input',{'aria-label':t('search'),value:v.query,onChange:e=>setV({query:e.target.value})}),btn('search',async()=>setV({catalog:{...(await call('material',{action:'search',query:state.current.query})),offset:0,limit:20}}),!v.query.trim()),btn('materialCatalog',()=>load('catalog'))),h('p',{className:'csscean-badge csscean-notice','data-material-coverage':v.catalog.coverage},v.catalog.coverage+' · '+String(v.catalog.complete)),...v.catalog.items.map(r=>h('article',{key:r.material_id,className:'csscean-box csscean-section-space csscean-material-card','data-selected':v.selected.some(p=>p.material_id===r.material_id)},h('label',null,h('input',{type:'checkbox',disabled:busy,checked:v.selected.some(p=>p.material_id===r.material_id),onChange:e=>setV(previous=>({selected:e.target.checked?[...previous.selected,ref(r)]:previous.selected.filter(p=>p.material_id!==r.material_id)}))}),h('span',{className:'csscean-material-title'},r.title),h('span',{className:'csscean-mono'},' · '+r.kind)),h('p',{className:'csscean-summary'},r.summary),h('div',{className:'csscean-row csscean-material-actions'},btn('materialRead',async()=>setV({material:r,projection:await call('material',{action:'read',...ref(r),field:'body',budget:12000})})),btn('materialTrace',async()=>setV({material:r,projection:await call('material',{action:'trace',...ref(r)})})),btn('materialRecycle',async()=>askRecycle('recycle',r),r.state==='changed',{'aria-label':t('materialRecycle')+': '+r.title,'data-action':'material-recycle'})))),pagination(v.catalog,'catalog'),
      h('div',{className:'csscean-row'},btn('materialPin',async()=>{const result=await call('material',{action:'select',materials:state.current.selected});setV({pinned:result});},!v.selected.length,{className:'csscean-primary'}),btn('materialRebuild',async()=>{await call('material',{action:'rebuild'});await load('catalog');},false,{className:'csscean-maintenance'})),v.pinned?h('p',{className:'csscean-notice','data-material-pinned':true},t('materialPinned')+' '+v.pinned.items.map(i=>i.title).join('、')):null,
      v.projection?h('section',{className:'csscean-box','data-material-reader':true},h('h3',null,v.material?.title),h('p',{className:'csscean-badge csscean-notice','data-coverage':v.projection.coverage},v.projection.coverage),h('pre',{className:v.projection.text!=null?'csscean-prose':'csscean-mono'},v.projection.text??JSON.stringify(v.projection.sources,null,2)),v.projection.next_offset!==null&&v.projection.next_offset!==undefined?btn('libraryMore',async()=>setV({projection:await call('material',{action:'read',...ref(state.current.material),field:'body',offset:state.current.projection.next_offset,budget:12000})})):null,v.projection.use_notes?h('p',null,v.projection.use_notes):null,v.projection.provenance?h('details',null,h('summary',null,t('materialProvenance')),h('pre',null,JSON.stringify(v.projection.provenance,null,2))):null):null);
    return h('div',{className:'csscean-panel','data-view':'materials'},h('style',null,css),h('div',{className:'csscean-shell'},h('div',{className:'csscean-row csscean-toolbar'},h('h2',null,t('materials')+' · V1 candidate'),btn('library',async()=>ctx.layout.selectPanel('local-cardstudio-scean-library')),btn('title',async()=>ctx.layout.selectPanel('local-cardstudio-scean')),btn('back',async()=>ctx.layout.selectPanel(null))),h(ScopeControl,{sequence}),notice&&!v.confirm?h('p',{role:'alert',className:'csscean-error'},notice):null,done?h('p',{role:'status','aria-live':'polite'},done):null,h('div',{className:'csscean-row csscean-material-tabs'},...['catalog','candidates','sources','recycle'].map(tab=>btn('materialTab_'+tab,async()=>{setV({tab});await load(tab);},false,{'aria-pressed':v.tab===tab})),btn('refresh',()=>load(state.current.tab))),v.tab==='sources'?sources:v.tab==='candidates'?candidates:v.tab==='recycle'?recycleList:catalog,confirmation));
  }
  return {MaterialPanel};
}

    // Browser-safe functions, embedded by the canonical Client builder. No global
// chat scan, model output parsing, filesystem access or additional model call.
function validSavedPanelArtifact(value){
  const keys=['schemaVersion','kind','document_id','revision','card_sha256','frontend_hash','receipt_id'];
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&Object.keys(value).every(key=>keys.includes(key))&&value.schemaVersion===1&&value.kind==='cardstudio-saved-panel'&&/^[a-f0-9-]{36}$/i.test(value.document_id)&&Number.isSafeInteger(value.revision)&&value.revision>0&&/^[a-f0-9]{64}$/.test(value.card_sha256)&&/^[a-f0-9]{64}$/.test(value.frontend_hash)&&/^[a-f0-9-]{36}$/i.test(value.receipt_id);
}

function savedPanelFromTool(block){
  if(block?.kind!=='tool-result'||block.isError||block.error||block.call?.name!=='cardstudio_scean_frontend'||!Array.isArray(block.content))return null;
  let args,result;
  try{args=JSON.parse(block.call.argsRaw);const texts=block.content.filter(part=>part.type==='text');if(texts.length!==1||texts[0].text.length>8192)return null;result=JSON.parse(texts[0].text);}catch{return null;}
  if(!['dynamic_save','dynamic_patch'].includes(args?.action)||result?.ok!==true)return null;
  const receipt=result.value,artifact=receipt?.panelPreview;
  if(!validSavedPanelArtifact(artifact)||receipt.id!==artifact.document_id||receipt.revision!==artifact.revision||receipt.sha256!==artifact.card_sha256||args.document_id!==artifact.document_id||args.expected_revision+1!==artifact.revision)return null;
  return artifact;
}

function savedPanelResponseError(value,artifact){
  if(value?.source!=='authoring-initial-state-not-runtime')return 'PANEL_PREVIEW_SOURCE';
  if(!validSavedPanelArtifact(value.artifact))return 'PANEL_PREVIEW_ARTIFACT';
  if(Object.keys(artifact).some(key=>artifact[key]!==value.artifact[key]))return 'PANEL_PREVIEW_IDENTITY';
  if(typeof value.html!=='string'||value.html.length>262144)return 'PANEL_PREVIEW_CONTENT';
  return null;
}

// Native Typert wraps the Host's business Result in its RPC Result. Both must
// succeed: neither a transport error nor a business denial is preview content.
function decodeSavedPanelResponse(result){
  const error=value=>Object.assign(new Error('Saved panel preview is unavailable.'),{code:/^[A-Z_]{1,64}$/.test(value?.code??'')?value.code:'PANEL_PREVIEW_RPC'});
  if(result?.ok!==true)throw error(result?.error);
  const business=result.value;if(business?.ok!==true)throw error(business?.error);
  return business.value;
}

const panelTurnCache=new WeakMap(),emptyPanelList=Object.freeze([]);
function savedPanelsInTurn(snapshot,turn){
  if(!snapshot||!snapshot.locations?.getTurn||!snapshot.nodes?.get)return emptyPanelList;
  // The native tail passes the Turn location descriptor, whereas the Location
  // index is keyed by its numeric turn identity.
  const turnId=turn&&typeof turn==='object'?turn.turn:turn;
  if(!Number.isSafeInteger(turnId))return emptyPanelList;
  let cache=panelTurnCache.get(snapshot);if(!cache){cache=new Map();panelTurnCache.set(snapshot,cache);}if(cache.has(turnId))return cache.get(turnId);
  const result=[],seen=new Set();
  const visit=block=>{if(!block)return;const artifact=savedPanelFromTool(block);if(artifact&&!seen.has(artifact.receipt_id)&&result.length<8){seen.add(artifact.receipt_id);result.push(artifact);}for(const child of block.subCalls??[])visit(child);};
  // DSH's Location index contains this turn's nodes only; it also follows
  // compaction/replacement projection instead of replaying raw event history.
  for(const key of snapshot.locations.getTurn(turnId)??[]){const node=snapshot.nodes.get(key);if(node?.kind==='tool-call')visit(node.data?.root);}
  const value=result.length?Object.freeze(result):emptyPanelList;cache.set(turnId,value);return value;
}

function createChatPanelPreviewComponents({React,h,controller,useConnection,resolve}){
  function SavedPanelPreview({artifact,panelSessionId}){
    useConnection();
    const box=React.useRef(null),[expanded,setExpanded]=React.useState(false),[visible,setVisible]=React.useState(false),[retry,setRetry]=React.useState(0),[view,setView]=React.useState({phase:'idle'});
    const sessionId=controller.current?.id,lease=controller.claim?.lease_id,scopeEpoch=controller.authoringScope?.epoch,ready=controller.phase==='ready'&&!!controller.claim&&sessionId===panelSessionId;
    React.useEffect(()=>{const element=box.current;if(!element)return;const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(rows=>setVisible(rows.some(row=>row.isIntersecting)),{rootMargin:'80px'}):null;if(observer)observer.observe(element);else setVisible(true);return()=>observer?.disconnect();},[]);
    React.useEffect(()=>{
      if(!expanded||!visible||!ready){setView({phase:'idle'});return;}
      const abort=new AbortController();let active=true;const claim=controller.claim,sequence=controller.sequence;
      setView({phase:'loading'});
      resolve(sessionId,{artifact,claim},abort.signal).then(value=>{
        if(!active||abort.signal.aborted||controller.current?.id!==sessionId||controller.claim?.lease_id!==claim.lease_id||controller.sequence!==sequence)return;
        const problem=savedPanelResponseError(value,artifact);if(problem)throw Object.assign(new Error('Invalid preview response.'),{code:problem});
        setView({phase:'ready',html:value.html});
      }).catch(error=>{if(active&&!abort.signal.aborted)setView({phase:'error',code:/^[A-Z_]{1,64}$/.test(error?.code??'')?error.code:'PANEL_PREVIEW_UNAVAILABLE'});});
      return()=>{active=false;abort.abort();};
    },[expanded,visible,ready,sessionId,lease,scopeEpoch,artifact.receipt_id,retry]);
    return h('details',{ref:box,'data-cardstudio-saved-panel':true,open:expanded,onToggle:event=>setExpanded(event.currentTarget.open),style:{margin:'8px 0',border:'1px solid var(--dsw-alias-border-primary,#687385)',borderRadius:8,padding:'8px 10px',maxWidth:'100%',overflow:'hidden'}},
      h('summary',{style:{cursor:'pointer'}},'已保存的面板 · r'+artifact.revision),
      expanded&&h('div',null,h('p',{style:{fontSize:12,margin:'8px 0'}},'作者設定初值（非遊玩狀態） · 固定此訊息保存的版本'),
        !ready?h('p',{role:'status'},'編輯室連線恢復後，即可讀取這份預覽。'):view.phase==='error'?h('div',{role:'status'},h('p',null,'卡片已保存；此預覽暫時不可用。 ('+view.code+')'),h('button',{type:'button',onClick:()=>setRetry(value=>value+1)},'重新讀取預覽')):view.phase==='ready'?h('iframe',{title:'已保存的面板 r'+artifact.revision,sandbox:'',referrerPolicy:'no-referrer',srcDoc:view.html,style:{width:'100%',height:320,maxHeight:'55vh',border:0,display:'block',background:'#10151d'}}):h('p',{role:'status'},visible?'正在讀取已保存版本…':'展開並移至此處後讀取預覽。')));
  }
  function ToolPreview(props){
    const artifact=props.phase==='result'?savedPanelFromTool(props.block):null;
    const text=props.phase==='result'?(props.block?.content??[]).filter(part=>part.type==='text').map(part=>part.text).join('\n'):null;
    // The turn tail is the sole iframe owner, including Compact mode. The keyed
    // tool card preserves its receipt/Inspect without duplicating the preview
    // when the user expands the process in Detailed mode.
    return h('div',{'data-cardstudio-panel-tool':true},artifact&&h('p',{'data-cardstudio-panel-saved':true},'面板已保存 · r'+artifact.revision+'；可在本輪對話下方展開預覽。'),
      h('details',null,h('summary',null,props.phase==='result'?(props.block?.isError?'面板工具未完成':'面板工具回執'):'面板工具處理中…'),text&&h('pre',{style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:240,overflow:'auto'}},text),props.inspect&&h('button',{type:'button',onClick:props.inspect},'查看工具紀錄')));
  }
  function TurnPreview({turn,useChat,panelSessionId}){
    const select=React.useCallback(snapshot=>savedPanelsInTurn(snapshot,turn),[turn]);
    const panels=useChat(select);return panels.length?h('div',{'data-cardstudio-panel-turn':true},...panels.map(artifact=>h(SavedPanelPreview,{key:artifact.receipt_id,artifact,panelSessionId}))):null;
  }
  return {SavedPanelPreview,ToolPreview,TurnPreview};
}

    const sceanPresentation=(()=>{
// Additive v1 presentation preferences only. Never persist story or credentials.
const presentationKey='scean.presentation.v1';
function normalizePresentation(value){
  if(value?.schemaVersion!==undefined&&value.schemaVersion!==1)value=null;
  return {schemaVersion:1,theme:['light','dark','system'].includes(value?.theme)?value.theme:'system',readingSize:['normal','large'].includes(value?.readingSize)?value.readingSize:'normal',darkPalette:['forest','black','wine'].includes(value?.darkPalette)?value.darkPalette:'forest',readingWidth:['comfortable','wide'].includes(value?.readingWidth)?value.readingWidth:'wide',leftCollapsed:value?.leftCollapsed===true,rightCollapsed:value?.rightCollapsed===true};
}
function presentationTheme(choice,dark){return choice==='system'?(dark?'dark':'light'):choice;}
async function loadPresentation({native,storage}={}){
  if(native){const result=await native.request('native.presentationGet');return {...normalizePresentation(result),persistence:result?.persistence};}
  try{if(!storage)throw Error('Storage unavailable');const raw=storage.getItem(presentationKey);return {...normalizePresentation(raw&&raw.length<=1024?JSON.parse(raw):null),persistence:raw?'saved':'default'};}catch{return {...normalizePresentation(null),persistence:'unavailable'};}
}
async function savePresentation(value,{native,storage}={}){
  const safe=normalizePresentation(value);
  if(native)return native.request('native.presentationSave',safe);
  try{if(!storage)throw Error('Storage unavailable');storage.setItem(presentationKey,JSON.stringify(safe));globalThis.dispatchEvent?.(new CustomEvent('scean:presentation',{detail:safe}));return {...safe,persistence:'saved'};}
  catch{return {...safe,persistence:'unavailable'};}
}
function mountPresentation({font,theme,palette,width,left,right,status,beforeLayoutChange,root=document.documentElement,body=document.body,native=globalThis.__SCEAN_NATIVE__,media=globalThis.matchMedia?.('(prefers-color-scheme: dark)'),storage}={}){
  if(!native&&!storage){try{storage=globalThis.localStorage;}catch{}}
  let value=normalizePresentation(null),changed=0,queue=Promise.resolve(),systemDark=media?.matches===true;
  const apply=()=>{
    const restore=beforeLayoutChange?.(value);
    root.dataset.theme=presentationTheme(value.theme,systemDark);root.style.colorScheme=root.dataset.theme;root.dataset.darkPalette=value.darkPalette;
    body.dataset.readingSize=value.readingSize;body.dataset.readingWidth=value.readingWidth;body.dataset.leftCollapsed=String(value.leftCollapsed);body.dataset.rightCollapsed=String(value.rightCollapsed);
    font.value=value.readingSize;theme.value=value.theme;if(palette)palette.value=value.darkPalette;if(width)width.value=value.readingWidth;
    for(const [button,collapsed,label] of [[left,value.leftCollapsed,'書架'],[right,value.rightCollapsed,'此刻']])if(button){button.textContent=label;button.setAttribute('aria-label',(collapsed?'展開':'收合')+label);button.setAttribute('aria-expanded',String(!collapsed));}
    restore?.();
  };
  const update=(patch={})=>{
    changed++;value=normalizePresentation({...value,theme:theme.value,readingSize:font.value,...(palette?{darkPalette:palette.value}:{}),...(width?{readingWidth:width.value}:{}),...patch});apply();
    status.textContent='正在保存顯示偏好…';
    const serial=changed,copy={...value};queue=queue.catch(()=>{}).then(()=>savePresentation(copy,{native,storage}));
    queue.then(result=>{if(serial===changed)status.textContent=result.persistence==='unavailable'?'本次已套用；無法保存此入口的偏好。':'已保存此裝置、此入口的顯示偏好。';}).catch(()=>{if(serial===changed)status.textContent='本次已套用；偏好尚未保存。';});
  };
  const change=()=>update(),toggleLeft=()=>update({leftCollapsed:!value.leftCollapsed}),toggleRight=()=>update({rightCollapsed:!value.rightCollapsed});
  for(const control of [font,theme,palette,width])control?.addEventListener('change',change);
  left?.addEventListener('click',toggleLeft);right?.addEventListener('click',toggleRight);
  const systemChange=()=>{if(!native){systemDark=media?.matches===true;if(value.theme==='system')apply();}};if(!native)media?.addEventListener?.('change',systemChange);
  const environment=next=>{if(typeof next?.dark==='boolean')systemDark=next.dark;if(next?.preferences){value=normalizePresentation(next.preferences);apply();}else if(value.theme==='system')apply();};
  const unsubscribe=native?.onPresentation?.(environment);
  if(native)native.request('native.presentationEnvironment').then(environment).catch(()=>{});
  apply();
  const ready=loadPresentation({native,storage}).then(saved=>{if(changed===0){value=normalizePresentation(saved);apply();status.textContent=saved.persistence==='unavailable'?'本次已套用；無法保存此入口的偏好。':'偏好只保存於此裝置、此入口；其他瀏覽器或裝置需另外設定。';}}).catch(()=>{if(changed===0)status.textContent='無法讀取偏好；已套用跟隨系統與預設配色。';});
  return {ready,dispose(){for(const control of [font,theme,palette,width])control?.removeEventListener('change',change);left?.removeEventListener('click',toggleLeft);right?.removeEventListener('click',toggleRight);media?.removeEventListener?.('change',systemChange);unsubscribe?.();}};
}

return {normalizePresentation,loadPresentation,savePresentation,presentationTheme,presentationKey};})();
// Local SCEAN presentation only. No Host/card/Session RPC or global DSH theme.
function createSceanAppearance({React,h,presentation}){
  const {normalizePresentation,loadPresentation,savePresentation,presentationTheme,presentationKey}=presentation;
  function useAppearance(){
    const [value,setValue]=React.useState(()=>normalizePresentation(null)),[dark,setDark]=React.useState(()=>matchMedia('(prefers-color-scheme: dark)').matches),[status,setStatus]=React.useState('正在讀取 SCEAN 顯示偏好…');
    const queue=React.useRef(Promise.resolve()),serial=React.useRef(0),live=React.useRef(true);
    const storage=()=>{try{return window.localStorage;}catch{return undefined;}};
    React.useEffect(()=>{
      live.current=true;let revision=0;
      const read=async event=>{if(event?.type==='storage'&&event.key!==presentationKey&&event.key!==null)return;const token=++revision;const next=await loadPresentation({storage:storage()});if(!live.current||token!==revision)return;setValue(normalizePresentation(next));setStatus(next.persistence==='unavailable'?'本次可預覽；此瀏覽器無法保存偏好。':'底色共用於此瀏覽器的 SCEAN 創作入口、創作對話與舞台。');};
      const media=matchMedia('(prefers-color-scheme: dark)'),environment=()=>setDark(media.matches);
      window.addEventListener('scean:presentation',read);window.addEventListener('storage',read);media.addEventListener('change',environment);void read();
      return()=>{live.current=false;revision++;window.removeEventListener('scean:presentation',read);window.removeEventListener('storage',read);media.removeEventListener('change',environment);};
    },[]);
    const choose=choice=>{
      const patch=choice==='system'?{theme:'system'}:choice==='light'?{theme:'light'}:{theme:'dark',darkPalette:choice};
      const token=++serial.current;setValue(current=>normalizePresentation({...current,...patch}));setStatus('正在保存 SCEAN 底色…');
      // Merge only the requested appearance fields into the latest existing
      // preference; reading width/font and sidebar choices must survive.
      queue.current=queue.current.catch(()=>{}).then(async()=>{
        const latest=await loadPresentation({storage:storage()});return savePresentation({...latest,...patch},{storage:storage()});
      });
      queue.current.then(saved=>{if(live.current&&token===serial.current){setValue(normalizePresentation(saved));setStatus(saved.persistence==='unavailable'?'本次已套用；底色尚未保存。':'已保存；三個 SCEAN 頁面會使用相同底色。');}}).catch(()=>{if(live.current&&token===serial.current)setStatus('本次已套用；底色尚未保存。');});
    };
    return {value,status,choose,attributes:{'data-theme':presentationTheme(value.theme,dark),'data-dark-palette':value.darkPalette},choice:value.theme==='dark'?value.darkPalette:value.theme};
  }
  function Settings({open,onClose,appearance}){
    const dialog=React.useRef(null),close=React.useRef(onClose);close.current=onClose;
    React.useEffect(()=>{if(!open)return;const node=dialog.current,previous=document.activeElement;node.showModal();return()=>{if(node.open)node.close();if(previous?.isConnected)previous.focus({preventScroll:true});};},[open]);
    return h('dialog',{ref:dialog,className:'scean-settings-dialog','aria-labelledby':'scean-settings-title',onCancel:e=>{e.preventDefault();close.current();},onClose:()=>close.current()},
      h('header',null,h('h2',{id:'scean-settings-title'},'SCEAN 設定'),h('button',{type:'button',className:'sw-button',onClick:()=>close.current(),'data-scean-settings-close':true},'關閉')),
      h('section',null,h('h3',null,'外觀'),h('label',{htmlFor:'scean-background'},'SCEAN 整體底色'),h('select',{id:'scean-background',value:appearance.choice,onChange:e=>appearance.choose(e.target.value)},...Object.entries({system:'跟隨系統',light:'柔光綠',forest:'森林綠',black:'深黑',wine:'酒紅'}).map(([value,label])=>h('option',{key:value,value},label))),
      h('p',{role:'status','data-scean-appearance-status':true},appearance.status),h('p',{className:'muted'},'只調整 SCEAN 的頁面外觀，不改變原生 DSH 對話、其他插件或故事內容。其他瀏覽器與裝置可另外設定。')));
  }
  return {useAppearance,Settings};
}

const productAppearance=createSceanAppearance({React,h,presentation:sceanPresentation});
const productAppearanceCss=".scean-workspace{--page:#e9ece4;--ink:#263b39;--body-ink:#2a3d37;--surface:#fffdf8;--soft:#eeeee6;--line:#c2ccbe;--muted:#53665a;--accent:#315d58;--on-accent:#fff;--gold:#806037;--focus:#846019;--header:#f7f7ef;--selected:#dce5d7;--selected-line:#85977b;--hover:#e4e9df;--bubble:#edf0e7;--field:#f5f6ee;--state:#f3f5ec;--error:#a13e32;--error-bg:#fff2ef;--warning:#705522;--warning-bg:#fff6df;--banner:#e0e6d8;--banner-ink:#405c36;--scripted:#eee9db;--scripted-ink:#6e5838;--backdrop:#203a35a3;--composer-shadow:#fffdf8cc;color:var(--ink);background:var(--page);color-scheme:light}\n.scean-workspace[data-theme=dark]{--page:#101916;--ink:#e1ece5;--body-ink:#e1ece5;--surface:#18241f;--soft:#26382d;--line:#607568;--muted:#adbcaf;--accent:#9cccb5;--on-accent:#14231b;--gold:#dfbd83;--focus:#e7c778;--header:#141f1a;--selected:#2e4939;--selected-line:#8eae95;--hover:#304737;--bubble:#22382b;--field:#1d2e25;--state:#1c2d23;--error:#ffb4a5;--error-bg:#3c221f;--warning:#e9cb8b;--warning-bg:#332e1b;--banner:#233629;--banner-ink:#c0d5b8;--scripted:#342f21;--scripted-ink:#e0c994;--backdrop:#030806c9;--composer-shadow:#101916cc;color-scheme:dark}\n.scean-workspace[data-theme=dark]{--control-line:#7f9788}\n.scean-workspace{--cover-light:#b1baa1;--cover-from:#2e4d48;--cover-to:#60776a;--cover-ink:#e5dfc8;--cover-orbit:#e7dfc64d}\n.scean-workspace[data-theme=dark][data-dark-palette=black]{--page:#0b0b0d;--ink:#ececf0;--body-ink:#ececf0;--surface:#151518;--soft:#29292f;--line:#656670;--muted:#b3b5bd;--accent:#c9cbd1;--on-accent:#16171a;--header:#101013;--selected:#33343c;--selected-line:#999ca7;--hover:#303139;--bubble:#25252c;--field:#1c1c21;--state:#202026;--banner:#292a31;--banner-ink:#d0d2db;--backdrop:#030305c9;--composer-shadow:#0b0b0dcc;--control-line:#7c7e87;--cover-light:#72737e;--cover-from:#26262d;--cover-to:#555761;--cover-ink:#ececf0;--cover-orbit:#d1d3de4d}\n.scean-workspace[data-theme=dark][data-dark-palette=wine]{--page:#151013;--ink:#f0e8eb;--body-ink:#f0e8eb;--surface:#21181c;--soft:#392830;--line:#80616d;--muted:#c4b1b7;--accent:#f4a0ae;--on-accent:#32151d;--header:#1a1116;--selected:#4c2b36;--selected-line:#c28e9c;--hover:#472d37;--bubble:#39232c;--field:#2a1e24;--state:#2d1e25;--banner:#3c2630;--banner-ink:#edc4ce;--backdrop:#0a0307c9;--composer-shadow:#151013cc;--control-line:#9b7d86;--cover-light:#ac6f82;--cover-from:#472633;--cover-to:#824958;--cover-ink:#f0e8eb;--cover-orbit:#ecc4cf4d}";
    const translations={
      zh:{title:'Card Studio',workspace:'工作目錄',archiveError:'封存回收需要恢復。請稍後更新能力清單；若仍失敗，依恢復說明處理。',archiveUnavailable:'封存回收尚未就緒；目前不會自動搬移工作副本。',connecting:'連線中',connectionError:'連線失敗',retry:'重試連線',refresh:'重新整理',back:'回到對話',import:'匯入副本',card:'角色卡',worldbook:'獨立世界書',files:'imports 內的檔案',documents:'目前對話的工作副本',allDocuments:'全部工作副本',noDocuments:'目前對話尚無工作副本。',legacy:'舊版／未建立來源關聯',shared:'多個對話共用',previous:'上一頁',next:'下一頁',fields:'卡片欄位',save:'儲存局部修改',book:'世界書',search:'搜尋',newEntry:'新增條目',patchEntry:'儲存條目修改',deleteEntry:'刪除條目',config:'世界書設定',saveConfig:'儲存設定',history:'快照紀錄',diff:'比較快照',rollback:'回退至快照',export:'匯出新檔',skills:'可用技能',skillHint:'在下一則訊息以 /技能名稱 呼叫；創作深化與 Palette 重建請分開選擇。',empty:'將選定的 JSON/PNG 副本放入工作目錄 imports 後重新整理。',entry:'條目內容（JSON）',revision:'目前 revision',target:'目標快照 revision',exportName:'匯出檔名',capabilities:'更新能力清單',error:'操作失敗',draft:'HTML/CSS 僅作文字草稿；此頁不執行卡片 HTML、JS、macro 或遠端腳本。'},
      en:{title:'Card Studio',workspace:'Workspace',archiveError:'Archive recycling needs recovery. Refresh capabilities; if the error persists, follow the recovery guide.',archiveUnavailable:'Archive recycling is unavailable. Working copies are not being moved automatically.',connecting:'Connecting',connectionError:'Connection failed',retry:'Retry connection',refresh:'Refresh',back:'Conversation',import:'Import copy',card:'Character card',worldbook:'Standalone worldbook',files:'Files in imports',documents:'Working copies in this conversation',allDocuments:'All working copies',noDocuments:'No working copies in this conversation.',legacy:'Legacy / original association unknown',shared:'Shared across conversations',previous:'Previous',next:'Next',fields:'Card fields',save:'Save local edit',book:'Worldbook',search:'Search',newEntry:'Create entry',patchEntry:'Save entry changes',deleteEntry:'Delete entry',config:'Worldbook configuration',saveConfig:'Save configuration',history:'Snapshots',diff:'Compare snapshots',rollback:'Rollback to snapshot',export:'Export new file',skills:'Available skills',skillHint:'Invoke /skill-name in your next message. Choose creative deepening and Palette reconstruction separately.',empty:'Copy a chosen JSON/PNG into workspace imports and refresh.',entry:'Entry content (JSON)',revision:'Current revision',target:'Target snapshot revision',exportName:'Export filename',capabilities:'Refresh capabilities',error:'Operation failed',draft:'HTML/CSS are text drafts. This page never executes card HTML, JS, macros or remote scripts.'}
    };
    Object.assign(translations.zh,{scopeContent:'內容模式 / Content',scopeFull:'完整模式 / Full',scopeBoundary:'限制 Card Studio 工具與受控 UI 寫入；完整 runtime 可讀。內容模式只改 RP 正文與普通世界書正文，混合 executable 保持唯讀。一般 DSH filesystem/shell 不在此限制內。'});
    Object.assign(translations.en,{scopeContent:'Content',scopeFull:'Full',scopeBoundary:'Applies to Card Studio tools and controlled UI writes. Runtime remains readable. Content edits narrative and ordinary worldbook bodies only; mixed executable source stays readonly. General DSH filesystem/shell is outside this policy.'});
    Object.assign(translations.zh,{"working": "處理中…", "done": "已完成", "failed": "操作失敗，請查看上方訊息", "refreshing": "重新整理中…", "uploading": "正在匯入…", "cancelled": "已取消匯入", "cancel": "取消／返回", "overview": "總覽", "unsaved": "尚未儲存", "discardPrompt": "這裡有尚未儲存的修改。繼續會捨棄這些修改；也可以留在這裡繼續編輯。", "deletePrompt": "要刪除這個條目嗎？這會建立新版本；可從快照回退。", "rollbackPrompt": "要將工作副本回退至指定快照嗎？這會建立新版本。", "confirmTitle": "確認操作", "keepEditing": "留在這裡", "continue": "繼續", "uploadLimit": "請選擇 1 byte 至 32 MiB 的 JSON 或 PNG 檔案。", "oneFile": "一次請拖入一個 JSON 或 PNG。", "dropHint": "拖放 JSON／PNG，或點此選檔（最多 32 MiB）", "openExports": "開啟成品資料夾", "folderUnavailable": "目前 DSH 未提供本機資料夾開啟能力。", "importType": "匯入類型", "selectionHint": "已選為目前對話的工作副本；後續指令可直接說「這張卡」。", "entries": "個條目", "emptyField": "尚無內容", "welcome": "開始編輯工作副本", "searchHint": "搜尋關鍵字或條目內容", "noKeywords": "無關鍵字", "noEntries": "沒有符合的條目", "enabled": "啟用", "disabled": "停用", "editEntry": "編輯世界書條目", "newEntryHint": "儲存後自動配置穩定 ID", "entryName": "名稱", "comment": "註解／列表標題", "keywords": "主要關鍵字（每行一個）", "secondaryKeywords": "次要關鍵字（每行一個）", "content": "條目內文", "advanced": "進階欄位（JSON）", "originalJSON": "原始條目 JSON（唯讀）", "mergeHint": "只更新有修改的欄位；省略的未知欄位不會刪除。既有 null、extensions 及 ID 會保留。", "lastResult": "最近操作結果", "staleEntry": "此工作副本已有較新版本。請重新整理後再編輯。", "field_name": "角色名稱", "field_description": "角色描述", "field_personality": "人格", "field_scenario": "情境", "field_first_mes": "開場白", "field_mes_example": "對話範例", "field_creator_notes": "作者備註", "field_system_prompt": "系統提示", "field_post_history_instructions": "歷史後指令"});
    Object.assign(translations.en,{"working": "Working…", "done": "Completed", "failed": "Failed; see the message above", "refreshing": "Refreshing…", "uploading": "Importing…", "cancelled": "Import cancelled", "cancel": "Cancel / back", "overview": "Overview", "unsaved": "Unsaved changes", "discardPrompt": "There are unsaved changes. Continue to discard them, or stay here to keep editing.", "deletePrompt": "Delete this entry? A new revision is created; snapshots allow rollback.", "rollbackPrompt": "Restore the chosen snapshot as a new revision?", "confirmTitle": "Confirm action", "keepEditing": "Keep editing", "continue": "Continue", "uploadLimit": "Choose a JSON or PNG file between 1 byte and 32 MiB.", "oneFile": "Drop one JSON or PNG at a time.", "dropHint": "Drop JSON / PNG, or click to choose (up to 32 MiB)", "openExports": "Open finished files folder", "folderUnavailable": "This DSH connection cannot open local folders.", "importType": "Import type", "selectionHint": "Selected for this conversation. You can refer to this working copy in your next message.", "entries": "entries", "emptyField": "No content yet", "welcome": "Start editing a working copy", "searchHint": "Search keywords or content", "noKeywords": "No keywords", "noEntries": "No matching entries", "enabled": "Enabled", "disabled": "Disabled", "editEntry": "Edit worldbook entry", "newEntryHint": "A stable ID is assigned on save", "entryName": "Name", "comment": "Comment / list title", "keywords": "Primary keywords (one per line)", "secondaryKeywords": "Secondary keywords (one per line)", "content": "Entry content", "advanced": "Advanced fields (JSON)", "originalJSON": "Original entry JSON (read only)", "mergeHint": "Only changed fields are updated. Omitted unknown fields are retained, including existing null values, extensions and IDs.", "lastResult": "Last operation result", "staleEntry": "This working copy has a newer revision. Refresh before editing.", "field_name": "Name", "field_description": "Description", "field_personality": "Personality", "field_scenario": "Scenario", "field_first_mes": "First message", "field_mes_example": "Example dialogue", "field_creator_notes": "Creator notes", "field_system_prompt": "System prompt", "field_post_history_instructions": "Post-history instructions"});
    Object.assign(translations.zh,{"materials": "素材中途站", "materialReview": "候選人工審閱", "materialReviewHint": "請檢閱完整內容、來源範圍與條件。修改後先儲存，再確認；未勾選的候選視為不接受。", "materialCharacter": "完整角色", "materialWorldbook": "世界書／設定", "material_title": "名稱", "material_summary": "摘要與用途", "material_body": "完整正文", "material_use_notes": "適用條件／排除與不確定處", "materialProvenance": "來源證據與讀取範圍", "materialSaveEdits": "儲存候選修改", "materialConfirm": "確認勾選素材入庫", "materialZero": "確認本次零接受並完成整理", "materialCloseReview": "關閉審閱", "materialSourceHint": "來源保持唯讀；掃描只更新索引及整理狀態，不呼叫 Agent。來源變更不自動重抽。", "materialIntent": "抽取要求（下一則訊息交給 Agent）", "materialBegin": "指定來源並準備抽取", "materialAgentHint": "明確要求 Agent 抽取後，Agent 讀來源並提出候選。此頁僅供人類確認；準備抽取不觸發模型。", "materialOpenCandidate": "開啟候選完整內容", "materialNoCandidates": "目前無待審候選；可先指定來源並要求 Agent 抽取。", "materialCatalogHint": "整批瀏覽摘要後選擇素材；組卡前讀完正文及 use notes。角色整體保存，設定可自由合併／拆分。Opening 在組卡最後重寫。", "materialCatalog": "素材目錄", "materialRead": "讀完整素材／續讀", "materialTrace": "核驗來源快照", "materialPin": "固定 ID＋hash 供組卡", "materialRebuild": "重建素材索引", "materialPinned": "已固定供目前對話組卡；請告訴 Agent 組卡意圖。新增世界書 entry 需人類選 Full。", "materialTab_catalog": "正式素材", "materialTab_candidates": "候選審閱", "materialTab_sources": "來源整理狀態"});
    Object.assign(translations.en,{"materials": "Material station", "materialReview": "Human candidate review", "materialReviewHint": "Review full narratives, source ranges and conditions. Save edits before confirmation. Unchecked candidates are declined.", "materialCharacter": "Whole character", "materialWorldbook": "World setting", "material_title": "Title", "material_summary": "Summary", "material_body": "Body", "material_use_notes": "Use notes", "materialProvenance": "Source evidence and read ranges", "materialSaveEdits": "Save candidate edits", "materialConfirm": "Confirm selected materials", "materialZero": "Confirm zero acceptance", "materialCloseReview": "Close review", "materialSourceHint": "Sources remain readonly. Scan updates indexes/status only and never calls the Agent or automatically re-extracts.", "materialIntent": "Extraction intent (send to Agent next)", "materialBegin": "Prepare selected extraction", "materialAgentHint": "After an explicit extraction request, the Agent reads sources and proposes candidates. This page is human review. Preparation does not trigger inference.", "materialOpenCandidate": "Open candidate review", "materialNoCandidates": "No pending candidates. Select a source and request extraction.", "materialCatalogHint": "Browse summaries before choosing, then read complete body/use notes. Characters remain whole; settings may combine/split. Rewrite Opening last.", "materialCatalog": "Catalog", "materialRead": "Read material", "materialTrace": "Verify source snapshot", "materialPin": "Pin IDs + hashes", "materialRebuild": "Rebuild material index", "materialPinned": "Pinned for this conversation. Tell the Agent your composition intent. Adding worldbook entries requires human Full scope.", "materialTab_catalog": "Accepted materials", "materialTab_candidates": "Candidate review", "materialTab_sources": "Source extraction status"});
    Object.assign(translations.zh,{libraryChooseFolder:'選擇 Library 資料夾',libraryDefaultFolder:'使用預設資料夾',libraryFolderHint:'PNG／JSON 原始卡片來源。切換不搬移、合併或刪除原檔；設定於本工作區保存。'});
    Object.assign(translations.en,{libraryChooseFolder:'Choose Library folder',libraryDefaultFolder:'Use default folder',libraryFolderHint:'Original PNG/JSON cards. Switching never moves, merges or deletes sources. Saved for this workspace.'});
    translations.zh.exportFolderHint='優先開啟目前對話／工作副本已存在的成品目錄；尚未匯出則開啟 exports。';
    translations.en.exportFolderHint='Open the existing export folder for this Session and copy, or exports before the first export.';
    Object.assign(translations.zh,{pngCompatibility:'這張 PNG 含有其他不同或無法解析的角色資料。已依酒館規則選用主資料；編輯只更新這一份，其他區塊與圖片保留在 PNG 中。',compatibilityDismiss:'知道了',pngExportHint:'使用 .png 保留圖片與所有資料區塊；使用 .json 匯出目前主資料。'});
    Object.assign(translations.en,{pngCompatibility:'This PNG contains other different or unreadable character data. The main data follows SillyTavern selection. Edits update only that version; other chunks and the image remain in the PNG.',compatibilityDismiss:'Got it',pngExportHint:'Use .png to retain the image and all metadata chunks, or .json to export the selected main data.'});
    Object.assign(translations.en,{createCard:'Create a new card',createName:'Character name',createFormat:'Card format',createNow:'Create working copy',authoring:'Frontend and Visual State',source:'Frontend fragment',fixture:'Authoring fixture',visual:'Visual contract',assets:'Local image assets',preview:'Isolated preview',inspectFrontend:'Inspect fragments',readComponent:'Read fragment',createFrontend:'Create fragment',patchFrontend:'Save fragment edit',sourceTarget:'Host source target',sourceCode:'HTML / CSS fragment',localPatch:'Apply exact local replacement',oldText:'Exact text to replace',newText:'Replacement text',saveFixture:'Save fixture',fixtureJSON:'Typed fixture JSON',sample:'Use sample fixture',readContract:'Read contract',createContract:'Create contract',saveContract:'Save contract',validateState:'Validate sample state',contractJSON:'Visual contract JSON',stateJSON:'State update JSON',characterId:'Stable character ID',expression:'Expression',uploadAsset:'Import raster image',linkAsset:'Link selected expression',unlinkAsset:'Unlink selected expression',renderPreview:'Refresh preview',bundleExport:'Export card + authoring bundle',authoringHint:'Design samples only. Card JavaScript, EJS, MVU and remote scripts are not executed. Preview does not certify SillyTavern runtime compatibility.',assetHint:'Choose a local PNG, JPEG or WebP. Imported bytes are validated by the host; cards and images are not sent to a provider.',noComponents:'No safely identified frontend fragments. Create an explicit fragment in a host-supported target.',previewHint:'Opaque-origin frame; no scripts, host bridge or network. Viewport changes require refresh with the same fixture.',discardAuthoring:'Discard unsaved authoring edits',previewWarnings:'Preview omitted unsupported content; review diagnostics below.',diagnostics:'Unsupported features and diagnostics',entryId:'Worldbook entry ID / regex ID',variant:'Selected visual state',resetVisual:'Reset sample to neutral',newFragment:'New fragment draft',contractSample:'Six-expression contract draft',highAffection:'High affection',longInventory:'Long inventory',hideNumbers:'Labels without numbers'});
    Object.assign(translations.zh,{createCard:'開始新故事',createName:'故事名稱',createFormat:'角色卡格式',createNow:'建立並開始創作',authoring:'前端與視覺狀態',source:'前端片段',fixture:'製卡樣本狀態',visual:'視覺契約',assets:'本地圖片素材',preview:'隔離預覽',inspectFrontend:'檢查前端片段',readComponent:'讀取片段',createFrontend:'新增片段',patchFrontend:'儲存片段修改',sourceTarget:'宿主定位目標',sourceCode:'HTML / CSS 片段',localPatch:'套用精確局部替換',oldText:'要替換的精確文字',newText:'替換文字',saveFixture:'儲存樣本狀態',fixtureJSON:'型別樣本 JSON',sample:'載入樣本草稿',readContract:'讀取契約',createContract:'建立契約',saveContract:'儲存契約',validateState:'驗證樣本狀態',contractJSON:'視覺契約 JSON',stateJSON:'狀態更新 JSON',characterId:'角色穩定 ID',expression:'表情',uploadAsset:'匯入點陣圖片',linkAsset:'連結至所選表情',unlinkAsset:'取消所選表情連結',renderPreview:'更新預覽',bundleExport:'匯出角色卡與製卡套件',authoringHint:'這裡使用製卡樣本。卡內 JavaScript、EJS、MVU 和遠端腳本不執行；預覽不等於酒館 runtime 相容性驗證。',assetHint:'選擇本地 PNG、JPEG 或 WebP；宿主驗證圖片內容，不傳送至生圖供應商。',noComponents:'尚無可安全識別的前端片段；可在宿主支援的目標新增明確片段。',previewHint:'不透明來源 iframe，禁止腳本、宿主橋接及網路；修改寬度後以同一樣本更新預覽。',discardAuthoring:'捨棄尚未儲存的製卡修改',previewWarnings:'預覽已略過不支援的內容；請查看下方診斷。',diagnostics:'不支援項目與診斷',entryId:'世界書條目 ID／regex ID',variant:'所選視覺狀態',resetVisual:'樣本回到 neutral',newFragment:'新增片段草稿',contractSample:'六表情契約草稿',highAffection:'高好感樣本',longInventory:'長物品清單',hideNumbers:'以文字取代數字'});
    Object.assign(translations.zh,{targetCheck:'檢查酒館目標',targetExport:'匯出酒館可交付套件',targetPreview:'預覽目標版型',targetRebuild:'重建目標內容',generatedArm:'接收下一張生圖並連結',generatedStatus:'查看自動入卡結果',generatedCancel:'取消等待生圖',viewportLabel:'預覽寬度',mobile:'手機',desktop:'桌面',previewTitle:'Card Studio 隔離製卡預覽',source_first_mes:'開場白',source_worldbook_entry:'世界書條目',source_regex:'正規表示式替換',expr_neutral:'平靜',expr_happy:'開心',expr_angry:'生氣',expr_sad:'難過',expr_embarrassed:'害羞',expr_surprised:'驚訝',scene_locations:'場景地點',scene_lighting:'場景光線',sceneDefault:'預設',diagnosticGeneric:'此項目無法完成；請依代碼檢查來源或重新整理工作副本。',diagnosticPreview:'隔離預覽已略過此功能；原卡內容仍保留。',diagnosticTarget:'酒館目標尚未完成；請檢查狀態脚本、未轉換標記、圖片和目標設定。',diagnosticRevision:'工作副本已變更，請重新讀取後再修改。',diagnosticAsset:'圖片未通過驗證或找不到，請檢查素材與連結。',diagnosticSession:'編輯室連線暫時無法使用；正在自動恢復，未保存文字仍保留。恢復連線不會重送修改或開局。'});
    Object.assign(translations.en,{targetCheck:'Check target',targetExport:'Export target bundle',targetPreview:'Preview target template',targetRebuild:'Rebuild target content',generatedArm:'Link the next generated image',generatedStatus:'Generated image receipt',generatedCancel:'Cancel image waiting',viewportLabel:'Preview viewport',mobile:'mobile',desktop:'desktop',previewTitle:'Card Studio isolated authoring preview',source_first_mes:'First message',source_worldbook_entry:'Worldbook entry',source_regex:'Regex replacement',expr_neutral:'Neutral',expr_happy:'Happy',expr_angry:'Angry',expr_sad:'Sad',expr_embarrassed:'Embarrassed',expr_surprised:'Surprised',scene_locations:'Location',scene_lighting:'Lighting',sceneDefault:'Default',diagnosticGeneric:'Check this diagnostic and refresh the working copy.',diagnosticPreview:'Unsupported preview feature was omitted; source is preserved.',diagnosticTarget:'Review the target writer, bindings, images and configuration.',diagnosticRevision:'Read the changed working copy before editing.',diagnosticAsset:'Review image validation and links.',diagnosticSession:'Reopen the workspace in this Session.'});
    Object.assign(translations.zh,{backupOptions:'製卡備份（不供直接遊玩）',rawBackup:'匯出原始卡備份',bundleExport:'匯出製卡備份套件',targetExport:'匯出酒館遊玩套件',targetDeliveryHint:'主要交付：酒館目標套件。請依套件步驟安裝圖片並在酒館驗收。',prepareTargetHint:'這張卡仍有製卡標記；請先建立酒館目標，再交付遊玩。'});
    Object.assign(translations.en,{backupOptions:'Authoring backups (not for play)',rawBackup:'Export raw card backup',bundleExport:'Export authoring backup bundle',targetExport:'Export Tavern play package',targetDeliveryHint:'Primary delivery: the Tavern target package. Follow its image installation steps and verify in Tavern.',prepareTargetHint:'This card still has authoring bindings. Prepare a Tavern target before delivering it for play.'});
    // The installed language pack registers zh-tw with fallback en, not zh.
    // Register our complete dictionary at that exact locale; do not alter the pack.
    Object.assign(translations.zh,{preflight:'匯出前檢查',checkStale:'檢查已過期，請重新檢查。',checkScope:'僅檢查已儲存版本；實際酒館執行未驗證。',checkNext:'下一步',checkObject:'查看條目'});
    Object.assign(translations.en,{preflight:'Preflight check',checkStale:'This check is stale; check again.',checkScope:'Stored revision only; Tavern runtime is untested.',checkNext:'Next action',checkObject:'Open entry'});
    Object.assign(translations.zh,{checkDetails:'技術診斷',checkBlocked:'暫停匯出',checkReady:'檢查完成；匯出時會重新核對。',checkPending:'檢查中…',checkRaw:'完整檢查紀錄'});
    Object.assign(translations.en,{checkDetails:'Technical diagnostics',checkBlocked:'Export paused',checkReady:'Check complete; export will check again.',checkPending:'Checking…',checkRaw:'Full check record'});
    Object.assign(translations.zh,{"library": "角色卡管理庫", "librarySearch": "搜尋卡片文字", "libraryHint": "讀取所選資料夾的 PNG／JSON，最多 4 層子資料夾。來源永遠唯讀；不執行卡片 HTML、JS、EJS 或 regex。", "libraryAgent": "模糊自然語言：使用 DSH 對話 Agent", "libraryAgentHint": "在原對話輸入需求，例如「四個人在魔法塔裡」，請 Agent 使用 Library 工具展開查詢並讀少量候選原文判讀。查詢、候選片段和按需欄位會進入目前 DSH provider，可能產生 token 費用。本機搜尋／瀏覽不呼叫模型。數量、同場、否定與前提需逐項證據；證據不足應標存疑。", "libraryRebuild": "重建索引", "libraryComplete": "掃描完成（已排除項目見診斷）", "libraryIncomplete": "掃描不完整，未驗證來源保留；請看診斷", "libraryReadonly": "來源唯讀。來源與工作副本建立後不自動同步。", "libraryCopy": "在 Card Studio 編輯", "libraryDraft": "Card Studio 有未儲存草稿。請先返回儲存或處理草稿，再建立編輯副本。", "libraryVersions": "展開來源版本", "libraryIdentity": "僅完整主卡資料完全一致才合併；PNG 圖片、次要 metadata 與原始 bytes 仍各自保留。相似或修改過的卡分列。", "libraryCoverage": "有界原文；未讀欄位與執行條件未驗證", "libraryMore": "讀取後續原文", "libraryOmitted": "預算略過欄位數：", "libraryChoose": "選擇一張卡唯讀查看。", "field_alternate_greetings": "其他開場", "field_tags": "標籤", "field_creator": "作者"});
    Object.assign(translations.en,{"library": "Character Library", "librarySearch": "Search card text", "libraryHint": "Read PNG/JSON from the selected folder, up to 4 subfolder levels. Sources are always readonly; card HTML, JS, EJS and regex are never executed.", "libraryAgent": "Natural language: use the DSH conversation Agent", "libraryAgentHint": "Ask the current conversation Agent to use Library tools, expand the query and judge a few candidates with original evidence. Query, candidate excerpts and requested fields enter the current DSH provider and may incur token costs. Local search and browsing make no model calls. Counts, same-scene relations, negation and prerequisites require evidence; insufficient evidence stays uncertain.", "libraryRebuild": "Rebuild index", "libraryComplete": "Scan complete (excluded items are diagnosed)", "libraryIncomplete": "Incomplete scan; unverified sources retained. See diagnostics.", "libraryReadonly": "Readonly source. Working copies never auto-sync with sources.", "libraryCopy": "Edit in Card Studio", "libraryDraft": "Card Studio has unsaved drafts. Return to save or handle them before creating an editing copy.", "libraryVersions": "Source versions", "libraryIdentity": "Groups require exact complete selected main card data. PNG images, inactive metadata and original bytes stay distinct. Similar or modified cards stay separate.", "libraryCoverage": "Bounded raw evidence; unread fields and runtime conditions are unverified", "libraryMore": "Read following text", "libraryOmitted": "Fields omitted by budget:", "libraryChoose": "Choose a card to view readonly.", "field_alternate_greetings": "Alternate greetings", "field_tags": "Tags", "field_creator": "Creator"});
    Object.assign(translations.zh,{libraryOpenFolder:'開啟 Library 資料夾',libraryImages:'顯示 PNG 圖片（預設關閉）',libraryImageWaiting:'等待可見圖片',libraryImageUnavailable:'圖片預覽無法使用',libraryImageHint:'只讀取可見 PNG；離屏與換頁自動釋放，有界快取最多 4 張，本地縮圖最多 512 KiB／256 邊長；來源限 4096 邊長／16M pixels，8-bit 非交錯靜態 PNG。預覽移除 metadata／色彩描述檔；原卡不改。',libraryScanning:'正在掃描；已列出的卡片仍可選閱。',libraryIdle:'開啟頁面掃描；新增／移除來源後請手動刷新。'});
    Object.assign(translations.en,{libraryOpenFolder:'Open Library folder',libraryImages:'Show PNG images (off by default)',libraryImageWaiting:'Waiting for visible image',libraryImageUnavailable:'Image preview unavailable',libraryImageHint:'Visible PNG only; offscreen/page changes release images, at most 4 cached, local thumbnails at most 512 KiB / 256 per side; source at most 4096 per side / 16M pixels, static noninterlaced 8-bit PNG. Metadata/profiles are removed from previews; originals are unchanged.',libraryScanning:'Scanning; listed cards remain selectable.',libraryIdle:'Scans on opening. Refresh after adding/removing sources.'});
    Object.assign(translations.zh,{verifiedDownload:'下載已驗證檔案',verifiedDownloadReady:'檔案已驗證，請點選下載。連結將於兩分鐘內到期。',verifiedDownloadRequested:'瀏覽器已收到下載要求；若尚未儲存，可再次點選。'});
    Object.assign(translations.en,{verifiedDownload:'Download verified file',verifiedDownloadReady:'File verified. Select the link to download; it expires within two minutes.',verifiedDownloadRequested:'The browser received the download request. Select again if the file was not saved.'});
    Object.assign(translations.zh,{materialTab_recycle:'回收區',materialRecycle:'刪除（移到回收區）',materialRestore:'還原素材',materialFile:'素材檔案',materialRecycleConfirm:'這會從本工作區共用的正式清單及搜尋移除這筆素材，並禁止用於新組卡。已保存卡片、歷史版本、Run 及來源引用都會保留。可從回收區還原；這不會釋放磁碟空間。',materialRestoreConfirm:'將這筆素材還原至本工作區共用的正式清單及搜尋，重新允許新組卡選用。原始 ID、hash 與引用保持不變。',materialRecycleHint:'回收區保留素材原檔及所有歷史引用；還原後可重新組卡。沒有永久清除或自動到期刪檔，也不會釋放磁碟空間。',materialRecycleEmpty:'回收區沒有素材。',materialRecycledDone:'素材已移到回收區；既有引用保留。',materialRestoredDone:'素材已還原至正式清單。',materialRecycledError:'素材已在回收區。請先還原，再選取或組新卡。',materialRecycleChanged:'素材狀態已變更。請取消並重新整理後再試。',materialMissing:'素材已不存在或無法使用。請取消並重新整理。',materialRecycleError:'無法更新回收狀態，素材原檔仍保留。請重新整理後重試。'});
    Object.assign(translations.en,{materialTab_recycle:'Recycle bin',materialRecycle:'Delete (move to recycle bin)',materialRestore:'Restore material',materialFile:'Material file',materialRecycleConfirm:'Remove this material from the shared workspace catalog and search, and prevent its use in new cards. Saved cards, revisions, Runs and source references are retained. Restore it from the recycle bin at any time. This does not free disk space.',materialRestoreConfirm:'Restore this material to the shared workspace catalog and search so it can be selected for new cards. Its original ID, hash and references stay unchanged.',materialRecycleHint:'Material files and historical references are retained. Restore a material to use it in new cards. There is no permanent purge or automatic expiry, and no disk space is freed.',materialRecycleEmpty:'The recycle bin is empty.',materialRecycledDone:'Material moved to the recycle bin. Existing references are retained.',materialRestoredDone:'Material restored to the catalog.',materialRecycledError:'This material is in the recycle bin. Restore it before selecting or creating a new card.',materialRecycleChanged:'Material state changed. Cancel and refresh before trying again.',materialMissing:'Material is unavailable. Cancel and refresh the list.',materialRecycleError:'Unable to update the recycle bin. Material files are retained. Refresh and retry.'});
    Object.assign(translations.zh,{saveCurrent:'保存目前修改',sendStage:'送往舞臺',chooseCard:'切換工作卡',workCards:'工作卡',externalCards:'外部卡庫 · 複製後編輯',more:'更多工具',saveSwitch:'保存後繼續',discardSwitch:'捨棄後繼續',saved:'已保存',identity:'身份與來源',pickerHint:'依工作身份分頁；名稱與來源供辨認，不代表最近編輯排序。',libraryCopy:'複製到工作卡'});
    Object.assign(translations.en,{saveCurrent:'Save current changes',sendStage:'Send to stage',chooseCard:'Switch working card',workCards:'Working cards',externalCards:'External library · copy to edit',more:'More tools',saveSwitch:'Save and continue',discardSwitch:'Discard and continue',saved:'Saved',identity:'Identity and source',pickerHint:'Paged by working identity; names and sources are not a recent-edit order.',libraryCopy:'Copy to working cards'});
    translations['zh-tw']={...translations.zh};
    function start(ctx){
      mark('services-ready');
      ctx.effect(()=>ctx.locale.register('cardstudio-scean',translations),'cardstudio locale');const t=ctx.locale.bind('cardstudio-scean');
      let capabilities={skills:[],tools:[]},disposers=[],listeners=new Set(),notice='';
      const changed=()=>{for(const fn of listeners)fn();};
      const entryNavigation=new AuthoringNavigation();
      let directoryPicker=null;
      ctx.inject(['remote','remote.directoryPicker'],function cardstudioDirectoryPicker(scope){directoryPicker=scope.remote.directoryPicker;changed();scope.effect(()=>()=>{directoryPicker=null;changed();},'cardstudio folder picker lifecycle');});
      let desktopRemote=null;
      ctx.inject(['remote','remote.session'],function cardstudioFolder(scope){
        desktopRemote=scope.remote.session;changed();
        scope.effect(()=>()=>{desktopRemote=null;changed();},'cardstudio native folder lifecycle');
      });
      const diagnosticText=(code,message)=>{
        const language=String(ctx.locale.getLocale?.()?.active??'en').toLowerCase();
        if(!language.startsWith('zh')||/[\u3400-\u9fff]/.test(message??''))return message;
        const kind=/REVISION|CONFLICT/.test(code)?'Revision':/TARGET/.test(code)?'Target':/ASSET|IMAGE|RASTER|UPLOAD|GENERATED/.test(code)?'Asset':/SESSION|LEASE|WORKSPACE|RECONNECT|CONNECTION/.test(code)?'Session':/CSS|HTML|SCRIPT|MACRO|EJS|MVU|EXTERNAL|UNSUPPORTED|PREVIEW/.test(code)?'Preview':'Generic';
        return t('diagnostic'+kind);
      };
      const presentDiagnostics=value=>Array.isArray(value)?value.map(presentDiagnostics):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,k==='message'&&typeof v==='string'&&value.code?diagnosticText(value.code,v):presentDiagnostics(v)])):value;
      const notify=error=>{markError('operation-error',error);const code=error.code??/^([A-Z_]+):/.exec(error.message??'')?.[1]??'OPERATION';notice=diagnosticText(code,error.message)+' ('+code+')';changed();};
      function useUpdates(){const [,rerender]=React.useState(0);React.useEffect(()=>{const fn=()=>rerender(x=>x+1);listeners.add(fn);return()=>listeners.delete(fn);},[]);}
      const contextChanged=sessionId=>window.dispatchEvent(new CustomEvent('scean:context',{detail:{authoringSessionId:sessionId}}));
      const send=async(sessionId,request,signal)=>{
        const changesSelection=['open','import','upload_finish','create','library_copy'].includes(request.action);
        if(changesSelection)contextChanged(sessionId);
        const observed=['workspace','acquire','capabilities','imports','documents','renew','release'].includes(request.action);
        if(observed)mark('bridge-'+request.action+'-sent');
        try{
        const result=await ctx.remote.cardstudioScean.request(sessionId,request,...signal?[signal]:[]);
        if(observed)mark('bridge-'+request.action+'-reply',{rpcOk:result.ok===true,hasValue:!!result.value,hasText:false});
        if(!result.ok)throw Object.assign(new Error(result.error.message),{code:result.error.code,details:result.error.details});
        if(!result.value)throw new Error('Card Studio RPC unavailable.');
        const decoded=result.value;
        if(changesSelection||request.action==='acquire')contextChanged(sessionId);
        if(observed)mark('bridge-'+request.action+'-decoded',{ok:decoded.ok===true});return decoded;
        }catch(error){if(observed)markError('bridge-'+request.action+'-error',error);throw error;}
      };
      function hide(){for(const dispose of disposers.splice(0).reverse())dispose();capabilities={skills:[],tools:[]};notice='';}
      const sendScope=async(sessionId,request)=>{const result=await ctx.remote.cardstudioScean.setAuthoringScope(sessionId,request);if(!result.ok)throw Object.assign(new Error(result.error.message),{code:result.error.code,details:result.error.details});return result.value;};
      const sendReview=async(sessionId,request)=>{const result=await ctx.remote.cardstudioScean.reviewMaterials(sessionId,request);if(!result.ok)throw Object.assign(new Error(result.error.message),{code:result.error.code,details:result.error.details});return result.value;};
      const sendMethod=async(sessionId,request)=>{const result=await ctx.remote.cardstudioScean.setCharacterMethod(sessionId,request);if(!result.ok)throw Object.assign(new Error(result.error.message),{code:result.error.code,details:result.error.details});return result.value;};
      const sendScean=async(sessionId,request)=>{const result=await ctx.remote.cardstudioScean.sceanControl(sessionId,request);if(!result.ok)throw Object.assign(new Error(result.error.message),{code:result.error.code,details:result.error.details});return result.value;};
      const sendLibrary=async(sessionId,request)=>{const result=await ctx.remote.cardstudioScean.setLibraryRoot(sessionId,request);if(!result.ok)throw Object.assign(new Error(result.error.message),{code:result.error.code,details:result.error.details});return result.value;};
      const sendDownload=async(sessionId,request)=>{const result=await ctx.remote.cardstudioScean.downloadExport(sessionId,request);if(!result.ok)throw Object.assign(new Error(result.error.message),{code:result.error.code,details:result.error.details});return result.value;};
      const resolvePanel=async(sessionId,request,signal)=>decodeSavedPanelResponse(await ctx.remote.cardstudioScean.savedPanelPreview(sessionId,request,signal));
      // A failed editor render must not take down the surrounding conversation.
      // Retrying remounts only this view; cached drafts and Host data stay intact.
      class StudioPanelBoundary extends React.Component{
        state={failed:false};
        static getDerivedStateFromError(){return {failed:true};}
        componentDidCatch(){mark('panel-render-error',{recoverable:true});}
        render(){return this.state.failed?h('section',{className:'csscean-panel','data-editor-recovery':true,role:'alert',style:{padding:24,height:'100%',overflow:'auto',color:'var(--dsw-alias-label-primary,#E8EDF3)',background:'var(--dsw-alias-bg-base,#171D25)'}},
          h('h2',null,'編輯室暫時無法顯示'),h('p',null,'工作卡、未保存草稿與遊玩紀錄仍保留。可以重試，或先回到對話。'),
          h('button',{onClick:()=>this.setState({failed:false})},'重新開啟編輯室'),h('button',{onClick:()=>ctx.layout.selectPanel(null)},'回到對話')):this.props.children;}
      }
      const controller=new WorkspaceClient({send,sendScope,sendReview,sendMethod,sendLibrary,sendScean,sendDownload,pageId:crypto.randomUUID(),notify,hide,connectionChanged:()=>changed(),isVisible:()=>document.visibilityState!=='hidden',present(){
        mark('entry-requested');
        const sequence=controller.sequence,SessionPanel=()=>h(StudioPanelBoundary,{key:sequence},h(Panel,{key:sequence,sequence}));
        const WorkspacePanel=surface=>props=>h(StudioPanelBoundary,{key:sequence},h(Panel,{key:sequence,sequence,surface,renderSlot:props.renderSlot}));
        try{
          disposers.push(ctx.slots.inject('main',()=>{mark('main-slot-ready');try{const dispose=ctx.slots.register({name:'main',key:'local-cardstudio-scean'},SessionPanel);mark('main-registered');const libraryDispose=ctx.slots.register({name:'main',key:'local-cardstudio-scean-library'},()=>{useUpdates();return h(LibraryPanel,{key:sequence+':'+controller.librarySequence,sequence});});const materialDispose=ctx.slots.register({name:'main',key:'local-cardstudio-scean-materials'},()=>h(MaterialPanel,{key:sequence,sequence}));return ()=>{materialDispose();libraryDispose();dispose();};}catch(error){markError('main-registration-error',error);throw error;}}));
          disposers.push(ctx.slots.inject('conversation.input.dock',()=>{mark('dock-slot-ready');try{const dispose=ctx.slots.register({name:'conversation.input.dock',id:'local-cardstudio-scean-entry',order:15,inject:sessionId=>({dockSessionId:sessionId})},Dock);mark('dock-registered');return dispose;}catch(error){markError('dock-registration-error',error);throw error;}}));
          disposers.push(ctx.slots.inject('main',()=>{const home=ctx.slots.register({name:'main',key:'local-scean-home'},WorkspacePanel('home')),studio=ctx.slots.register({name:'main',key:'local-scean-studio',children:{'scean.studio.conversation':{kind:'single',scope:'session-maybe'}}},WorkspacePanel('studio'));const conversation=ctx.slots.register({name:'scean.studio.conversation'},StudioConversation);const pending=viewCache.get(controller.current?.id)?.workspaceIntent;if(pending)queueMicrotask(()=>{if(controller.sequence===sequence)ctx.layout.selectPanel('local-scean-home');});return()=>{conversation();studio();home();};}));
          const previews=createChatPanelPreviewComponents({React,h,controller,useConnection:useUpdates,resolve:resolvePanel});
          disposers.push(ctx.slots.inject('tool.call.toolview',()=>ctx.slots.register({name:'tool.call.toolview',key:'cardstudio_scean_frontend',inject:sessionId=>({panelSessionId:sessionId})},previews.ToolPreview)));
          disposers.push(ctx.slots.inject('conversation.chat.turnTail',()=>ctx.slots.register({name:'conversation.chat.turnTail',id:'local-cardstudio-saved-panels',order:40,inject:sessionId=>({panelSessionId:sessionId})},previews.TurnPreview)));
        }catch(error){markError('entry-registration-error',error);throw error;}
      },show(value){capabilities=value;notice='';changed();}});
      controller.libraryChanged=()=>changed();
      controller.selectionChanged=()=>changed();
      const resumeStudio=()=>{if(document.visibilityState!=='hidden')void controller.resume();};
      window.addEventListener('focus',resumeStudio);window.addEventListener('pageshow',resumeStudio);window.addEventListener('online',resumeStudio);document.addEventListener('visibilitychange',resumeStudio);

      controller.scopeChanged=value=>{capabilities={...capabilities,authoring_scope:value};changed();};
      controller.methodChanged=(value,skills)=>{capabilities={...capabilities,character_method:value,...skills?{skills}:{}};changed();};
      function CharacterMethodControl({sequence}){
        useUpdates();const [pending,setPending]=React.useState(false),method=controller.characterMethod??capabilities.character_method;
        const id='csscean-character-method-'+sequence;
        return h('div',{'data-character-method':method?.name??'unknown',className:'csscean-box csscean-method'},
          h('label',{htmlFor:id},'角色設計方法（本對話）'),
          h('select',{id,'aria-label':'角色設計方法（本對話）',value:method?.name??'',disabled:pending||!method||method.locked||controller.phase!=='ready',onChange:e=>{const name=e.target.value;setPending(true);controller.task(controller.setCharacterMethod(name,sequence).catch(error=>{if(sequence===controller.sequence&&!controller.disposed)notify(error);}).finally(()=>setPending(false)));}},
            ...(!method?.name?[h('option',{value:''},'設定無效；請開新對話')]:[]),...(method?.options??[]).map(option=>h('option',{key:option.name,value:option.name,disabled:!option.available},option.label+(!option.available?'（檔案不可用）':'')))),
          h('p',{className:'csscean-muted csscean-method-current'},method?.label??'正在取得角色方法'),
          h('p',{role:'note','aria-live':'polite',className:'csscean-muted'},method?.available===false?'所選方法不可用；不會自動切換。'+method.notice:method?.notice??''));
      }
      function ScopeControl({sequence}){
        useUpdates();const [pending,setPending]=React.useState(false),scope=controller.authoringScope??capabilities.authoring_scope;
        return h('div',{'data-authoring-scope':scope?.mode??'unknown',className:'csscean-box csscean-scope'},h('label',null,'Authoring Scope ',h('select',{'aria-label':'Authoring Scope',value:scope?.mode??'full',disabled:pending||!scope||controller.phase!=='ready',onChange:e=>{const mode=e.target.value;setPending(true);controller.task(controller.setAuthoringScope(mode,sequence).catch(notify).finally(()=>setPending(false)));}},h('option',{value:'content'},t('scopeContent')),h('option',{value:'full'},t('scopeFull')))),h('small',{className:'csscean-muted'},' '+t('scopeBoundary')));
      }
      // Use the SDK's session-scoped content factory, including its native composer chain.
      // Phase mirrors rc.2 ConversationMainPanel: loading, blank-workspace and parent guards remain native.
      function StudioConversation({sessionId,useSession,useSessions,useConversation,renderFactorySlot,onSettled}){
        const session=useSession(value=>value),conversation=useConversation(value=>value),conversationRoot=React.useRef(null);
        // Embedded SDK percentages are inherited into its user-bubble calc; publish
        // a bounded pixel width from this panel so narrow workbenches do not compound it.
        React.useEffect(()=>{const node=conversationRoot.current;if(!node)return;const publish=()=>node.style.setProperty('--scean-conversation-content-width',Math.max(0,Math.min(node.clientWidth-32,920))+'px');publish();const observer=new ResizeObserver(publish);observer.observe(node);return()=>observer.disconnect();},[]);
        const active=session?.running===true||(conversation?.activeTargets.size??0)>0,settled=React.useRef(onSettled);settled.current=onSettled;
        React.useEffect(()=>{if(!active&&sessionId&&session?.openState==='open')settled.current?.(sessionId);},[sessionId,active,session?.openState]);
        const shellPhase=!session||!conversation?'blank':conversation.activeTargets.size>0||!session.blank&&!session.awaitingFirstTurn||session.running?'active':session.promptAttempted?'engaging':'blank';
        const summaryBlank=useSessions(value=>sessionId===undefined?undefined:value.byId[sessionId]?.blank);
        const parentPending=session?.subagent?.address.mode==='continuable'&&session.subagent.parentAvailable===undefined;
        const settling=sessionId!==undefined&&(shellPhase==='blank'&&session?.openState==='loading'&&summaryBlank!==true||parentPending);
        const hero=sessionId===undefined||shellPhase==='blank'&&(session?.openState==='open'||summaryBlank===true);
        return h('div',{ref:conversationRoot,className:'scean-native-conversation','data-workbench-conversation':true},renderFactorySlot('conversation.content',{variant:'embedded',phase:settling?'settling':hero?'hero':'active',hero}));
      }
      function Dock({dockSessionId}={}){
        mark('dock-rendered');useUpdates();const currentRow=Object.values(ctx.sessions.list.getSnapshot().byId).find(row=>(row.retainedBy.mainView??0)>0);if(!controller.matches(currentRow)||currentRow?.id!==controller.current?.id||dockSessionId!==currentRow?.id)return null;const sessionId=controller.current?.id,cached=viewCache.get(sessionId),selected=controller.selectionStatus;
        const style={color:'var(--dsw-alias-label-primary)',background:'var(--dsw-alias-bg-layer-2)',border:'1px solid var(--dsw-alias-border-l1,#425063)',borderRadius:6,padding:'8px 12px',boxSizing:'border-box',minWidth:0,minHeight:44,fontFamily:'"Microsoft JhengHei", "Segoe UI", sans-serif',fontSize:14,lineHeight:1.4};
        return h('div',{'data-cardstudio-scean-dock':'product',className:'csscean-dock',style:{display:'flex',boxSizing:'border-box',width:'calc(100% - var(--dsh-composer-side-clearance,16px) - var(--dsh-composer-side-clearance,16px))',maxWidth:'var(--dsh-composer-card-max-width,952px)',margin:'0 auto',flex:'none'}},h('button',{'data-scean-home-entry':true,className:'csscean-button',style:{...style,width:'100%'},onClick:()=>ctx.layout.selectPanel('local-scean-home')},'創作入口'));
      }
      const css=`
/* Batch 1: shared presentation foundation only; native DOM and scroll roots retained. */
.csscean-panel,.csscean-dock{--csscean-accent:var(--dsw-alias-brand-primary,#8EC0F4);--csscean-selected-bg:var(--dsw-alias-bg-multi-select,#1D3043);--csscean-warn:#E7BD79;--csscean-danger:#F1ABB4;--csscean-prose-size:20px}
.csscean-method label{font-size:20px}.csscean-method select{display:block;width:100%;max-width:100%;min-width:0}.csscean-method-current{overflow-wrap:anywhere}
.csscean-panel{container-type:inline-size;box-sizing:border-box;height:100%;min-height:0;overflow:auto;padding:20px 24px;color:var(--dsw-alias-label-primary,#E8EDF3);background:var(--dsw-alias-bg-base,#171D25);font-family:"Microsoft JhengHei","Segoe UI",sans-serif;font-size:var(--csscean-prose-size);line-height:1.55;overflow-wrap:anywhere}
.csscean-panel *{box-sizing:border-box}.csscean-panel h2{font-size:26px;line-height:1.4;margin:0}.csscean-panel h3{font-size:22px;line-height:1.4;margin:0 0 12px}.csscean-panel p{margin:8px 0}.csscean-panel small{font-size:17px;line-height:1.5}.csscean-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:12px 0}.csscean-row>*{min-width:0;max-width:100%}.csscean-spacer{flex:1}.csscean-shell{max-width:1600px;margin:auto}.csscean-grid{display:grid;grid-template-columns:minmax(230px,300px) minmax(0,1fr);gap:24px;align-items:start}
.csscean-button,.csscean-panel select,.csscean-panel input,.csscean-panel textarea{font:inherit;line-height:1.4;color:var(--dsw-alias-label-primary,#E8EDF3);background:var(--dsw-alias-bg-layer-2,#202832);border:1px solid color-mix(in srgb,var(--dsw-alias-label-secondary,#B5C1CF) 80%,var(--dsw-alias-bg-layer-2,#202832));border-radius:4px;padding:8px 12px;max-width:100%;min-width:0}
.csscean-panel select,.csscean-panel input:not([type=checkbox]){font-size:20px;min-height:44px}.csscean-panel select{width:100%;color-scheme:light dark}.csscean-panel option{color:var(--dsw-alias-label-primary,#E8EDF3);background:var(--dsw-alias-bg-layer-2,#202832)}.csscean-panel input[type=checkbox]{width:20px;height:20px;vertical-align:middle;accent-color:var(--csscean-accent)}
.csscean-panel .csscean-button,.csscean-dock .csscean-button{font-size:19px;line-height:1.4;cursor:pointer;min-height:44px;white-space:normal;overflow-wrap:anywhere}.csscean-panel .csscean-button:hover:not(:disabled),.csscean-dock .csscean-button:hover:not(:disabled){border-color:var(--dsw-alias-label-secondary,#B5C1CF);background:var(--dsw-alias-interactive-bg-hover-solid,#273342)}
.csscean-panel .csscean-button:disabled,.csscean-dock .csscean-button:disabled,.csscean-panel input:disabled,.csscean-panel select:disabled,.csscean-panel textarea:disabled{opacity:1;color:var(--dsw-alias-label-secondary,#B5C1CF);background:var(--dsw-alias-bg-base,#171D25);cursor:default}
/* Daily appearance can use a low-contrast brand color and a #root focus rule. Keep the correction inside Card Studio. */
.csscean-panel :focus-visible,.csscean-dock .csscean-button:focus-visible,#root .csscean-panel :focus-visible,#root .csscean-dock .csscean-button:focus-visible{outline:2px solid var(--dsw-alias-label-primary,#E8EDF3);outline-offset:3px}
.csscean-panel textarea{display:block;width:100%;min-height:180px;resize:vertical;font-size:20px;line-height:1.5}.csscean-panel textarea.csscean-body{min-height:clamp(260px,43vh,650px);font-size:20px}.csscean-panel textarea.csscean-keys{min-height:78px;font-size:17px}.csscean-panel pre{white-space:pre-wrap;overflow-wrap:anywhere;font:17px/1.5 Consolas,monospace;max-height:340px;overflow:auto}.csscean-panel .csscean-code,.csscean-panel [data-view=config] textarea,.csscean-panel [data-details=advanced] textarea{font:17px/1.5 Consolas,monospace}.csscean-panel .csscean-code{min-height:280px}
.csscean-muted{font-size:17px;line-height:1.5;color:var(--dsw-alias-label-secondary,#B5C1CF)}.csscean-error{padding:12px;border:1px solid var(--dsw-alias-border-l1,#425063);border-radius:6px;overflow-wrap:anywhere}.csscean-list{display:flex;flex-direction:column;gap:8px}.csscean-list button{text-align:left}.csscean-workcopies{max-height:260px;overflow-y:auto;overscroll-behavior:contain}.csscean-workcopies button{overflow-wrap:anywhere}.csscean-workcopies button[aria-pressed=true]{border-color:var(--csscean-accent);background:var(--csscean-selected-bg);font-weight:600}
.csscean-panel details{margin-top:16px}.csscean-panel summary{cursor:pointer;font-size:18px;line-height:1.5}.csscean-panel label{display:block;font-size:18px;line-height:1.5;margin:12px 0 8px}.csscean-panel label input:not([type=checkbox]){display:block;width:100%;margin-top:8px}.csscean-box{border:1px solid var(--dsw-alias-border-l1,#425063);border-radius:6px;padding:16px;background:var(--dsw-alias-bg-layer-2,#202832);min-width:0}.csscean-side{display:grid;gap:16px}.csscean-tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.csscean-tile{text-align:left;min-height:105px;padding:16px;display:flex;flex-direction:column;gap:8px;overflow-wrap:anywhere}.csscean-tile strong{font-size:20px;line-height:1.5}.csscean-tile>span.csscean-muted{font-size:20px;line-height:1.55}.csscean-drop{padding:16px;border:1px dashed var(--dsw-alias-border-l1,#425063);border-radius:4px;cursor:pointer}.csscean-drop[data-drag=true]{outline:2px solid var(--csscean-accent)}
.csscean-view{min-width:0}.csscean-view-title{border-bottom:1px solid var(--dsw-alias-border-l1,#425063);padding-bottom:12px;margin-bottom:16px}.csscean-booklist{max-height:65vh;overflow:auto;overscroll-behavior:contain;min-height:120px}.csscean-bookrow{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;width:100%;padding:16px}.csscean-bookrow strong,.csscean-bookrow small{display:block;overflow-wrap:anywhere}.csscean-bookrow small{margin-top:4px}.csscean-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 16px}.csscean-footer{position:sticky;bottom:0;background:var(--dsw-alias-bg-layer-2,#202832);border-top:1px solid var(--dsw-alias-border-l1,#425063);padding-top:12px;margin-top:16px;z-index:1}.csscean-status{min-height:26px}
.csscean-overlay{position:fixed;inset:0;z-index:1100;display:grid;place-items:center;padding:24px;background:var(--dsw-alias-mask,#0008)}.csscean-dialog{width:min(560px,100%);padding:24px;max-height:100%;overflow:auto;background:var(--dsw-alias-bg-layer-2,#202832);box-shadow:0 8px 40px #0004}.csscean-dialog p{margin:16px 0}.csscean-path{overflow-wrap:anywhere}.csscean-head{margin-bottom:24px}.csscean-entry-title{font-size:22px;line-height:1.4;font-weight:600}.csscean-section-space{margin-top:16px}.csscean-editor-form{margin:0;padding:0;border:0;min-width:0}.csscean-skills code{font:17px/1.5 Consolas,monospace;overflow-wrap:anywhere}
.csscean-library-status{height:51px;min-height:51px;font-size:17px;line-height:1.5;white-space:normal;overflow-wrap:anywhere}.csscean-library-status[data-error=true]{height:auto;min-height:51px}.csscean-library-image{margin:8px 0;width:128px;max-width:100%}.csscean-library-image img,.csscean-library-image>span{display:flex;align-items:center;justify-content:center;width:128px;height:128px;max-width:100%;object-fit:contain;background:var(--dsw-alias-bg-base,#171D25);border-radius:4px;overflow:hidden}.csscean-library-image figcaption{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.csscean-library-toggle input{vertical-align:middle}
.csscean-authoring-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0}.csscean-authoring-tabs .csscean-button{min-height:52px;font-size:20px}.csscean-authoring-tabs [aria-pressed=true]{border-color:var(--csscean-accent);background:var(--csscean-selected-bg);font-weight:600}.csscean-preview-shell{width:100%;overflow:auto;padding:12px;border:1px solid var(--dsw-alias-border-l1,#425063);border-radius:4px}.csscean-preview-frame{display:block;border:1px solid var(--dsw-alias-border-l1,#425063);height:520px;background:white;max-width:none}.csscean-asset-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;overflow-wrap:anywhere}.csscean-diagnostics{max-height:220px;overflow:auto}.csscean-sources{max-height:220px;overflow:auto}.csscean-sources button[aria-pressed=true]{font-weight:600}.csscean-panel .csscean-preview-width{width:100%;max-width:240px}.csscean-state-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.csscean-workcopies,.csscean-booklist,.csscean-sources,.csscean-diagnostics{padding:6px}
.csscean-panel,.csscean-workcopies,.csscean-booklist,.csscean-sources,.csscean-diagnostics,.csscean-panel pre,.csscean-preview-shell{scrollbar-color:var(--dsw-alias-border-l1,#425063) var(--dsw-alias-bg-base,#171D25)}
@container(max-width:950px){.csscean-grid{grid-template-columns:minmax(0,1fr)}.csscean-side{grid-template-columns:repeat(2,minmax(0,1fr))}.csscean-side>.csscean-skills{grid-column:1/-1}}
@container(max-width:580px){.csscean-side,.csscean-fields,.csscean-tiles,.csscean-state-grid{grid-template-columns:1fr}.csscean-side>.csscean-skills{grid-column:auto}.csscean-box{padding:16px}.csscean-panel h2{font-size:22px}.csscean-view-title{align-items:flex-start}}
@media(max-width:950px){.csscean-grid{grid-template-columns:minmax(0,1fr)}.csscean-side{grid-template-columns:repeat(2,minmax(0,1fr))}.csscean-side>.csscean-skills{grid-column:1/-1}.csscean-booklist{max-height:60vh}}
@media(max-width:580px){.csscean-side,.csscean-fields,.csscean-tiles,.csscean-state-grid{grid-template-columns:1fr}.csscean-side>.csscean-skills{grid-column:auto}.csscean-box{padding:16px}.csscean-panel{padding:12px}.csscean-panel h2{font-size:22px}.csscean-view-title{align-items:flex-start}}

/* Batch 2: main authoring presentation; no transport, state or preview-content changes. */
.csscean-scope>label{display:grid;grid-template-columns:auto minmax(0,350px);align-items:center;gap:12px;margin:0 0 8px}.csscean-scope select{width:min(100%,350px)}.csscean-scope>small{display:block;font-size:17px;line-height:1.5}
.csscean-workcopies .csscean-button{border-left-width:3px}.csscean-workcopies .csscean-button[aria-pressed=true]{border-left-color:var(--csscean-accent)}.csscean-workcopy-name{font-size:20px;line-height:1.5}
.csscean-panel .csscean-mono,.csscean-sources .csscean-button{font:17px/1.5 Consolas,monospace;overflow-wrap:anywhere}.csscean-bookrow strong{font-size:22px;line-height:1.4}
.csscean-toolbar{gap:8px;flex-wrap:wrap}.csscean-authoring-tabs .csscean-button{border-bottom-width:3px}.csscean-authoring-tabs [aria-pressed=true]{border-bottom-color:var(--csscean-accent)}.csscean-sources .csscean-button{border-left-width:3px}.csscean-sources [aria-pressed=true]{border-left-color:var(--csscean-accent);background:var(--csscean-selected-bg)}
.csscean-panel .csscean-primary:not(:disabled){background:var(--dsw-alias-button-primary-fill,#9DCAF6);color:var(--dsw-alias-label-primary-inverted,#102235);border-color:var(--csscean-accent);font-weight:600}.csscean-panel .csscean-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-fill,#9DCAF6);border-color:var(--dsw-alias-label-primary,#E8EDF3)}
.csscean-panel .csscean-danger{border-color:var(--csscean-danger)}.csscean-panel .csscean-maintenance{color:var(--dsw-alias-label-secondary,#B5C1CF);background:var(--dsw-alias-bg-base,#171D25)}
.csscean-panel [data-view=overview]>[data-preflight],.csscean-panel [data-view=overview]>[data-delivery],.csscean-panel [data-view=overview]>[data-details=authoring-backups]{border-top:1px solid var(--dsw-alias-border-l1,#425063);padding-top:16px;margin-top:20px}
@container(max-width:580px){.csscean-scope>label{grid-template-columns:minmax(0,1fr)}.csscean-dialog{padding:16px}}
@media(max-width:580px){.csscean-scope>label{grid-template-columns:minmax(0,1fr)}.csscean-dialog{padding:16px}.csscean-overlay{padding:12px}}

/* Batch 3: catalog, candidate review and source overview presentation only. */
.csscean-material-card{padding:24px;border-radius:4px;margin-top:14px;border-left-width:3px}.csscean-material-card[data-selected=true]{border-left-color:var(--csscean-accent);background:var(--csscean-selected-bg)}.csscean-material-card>label{display:flex;align-items:flex-start;flex-wrap:wrap;gap:8px;margin:0 0 12px}.csscean-material-card>label input{flex:none;margin-top:5px}.csscean-material-title{font-size:22px;line-height:1.4;font-weight:600;overflow-wrap:anywhere}.csscean-summary{font-size:20px;line-height:1.55;color:var(--dsw-alias-label-primary,#E8EDF3)}.csscean-material-actions{gap:8px;margin:16px 0 0}
.csscean-panel pre.csscean-prose{font:20px/1.55 "Microsoft JhengHei","Segoe UI",sans-serif;white-space:pre-wrap;overflow-wrap:anywhere}.csscean-panel [data-material-reader]{padding:24px}
.csscean-material-tabs{gap:8px;margin:16px 0}.csscean-material-tabs .csscean-button[aria-pressed]{border-bottom-width:3px}.csscean-material-tabs [aria-pressed=true]{border-bottom-color:var(--csscean-accent);background:var(--csscean-selected-bg);font-weight:600}
.csscean-review{padding:24px}.csscean-review .csscean-candidate{border:0;border-top:1px solid var(--dsw-alias-border-l1,#425063);border-radius:0;padding:20px 0;background:transparent;margin-top:20px}.csscean-review .csscean-candidate[data-selected=true]{border-top-color:var(--csscean-accent)}.csscean-review [data-material-editor]{font:20px/1.5 "Microsoft JhengHei","Segoe UI",sans-serif}.csscean-review .csscean-candidate>label{font-size:18px}.csscean-material-source>strong{font-size:22px;line-height:1.4}.csscean-material-source [data-extraction-state]{font-size:17px;line-height:1.5;overflow-wrap:anywhere}
@container(max-width:580px){.csscean-material-card,.csscean-review,.csscean-panel [data-material-reader]{padding:16px}}
@media(max-width:580px){.csscean-material-card,.csscean-review,.csscean-panel [data-material-reader]{padding:16px}}

/* Batch 4: readonly, explicit status and Library presentation; gallery unchanged. */
.csscean-panel code,.csscean-panel .csscean-path,.csscean-panel .csscean-tile>.csscean-path{font:17px/1.5 Consolas,monospace;overflow-wrap:anywhere}.csscean-panel[data-page=library] .csscean-tile>span.csscean-muted{font-size:17px;line-height:1.5}.csscean-panel[data-page=library] .csscean-side{display:block}
.csscean-notice,.csscean-badge{font-size:17px;line-height:1.5;overflow-wrap:anywhere;color:var(--dsw-alias-label-primary,#E8EDF3)}.csscean-notice{padding:12px;border:1px solid var(--dsw-alias-border-l1,#425063);border-radius:4px;background:var(--dsw-alias-bg-base,#171D25)}.csscean-badge{display:inline-block;padding:4px 8px;border:1px solid var(--dsw-alias-border-l1,#425063);border-radius:4px;max-width:100%}
.csscean-error{font-size:17px;line-height:1.5;border-left:3px solid var(--csscean-danger);background:var(--dsw-alias-bg-base,#171D25)}.csscean-readonly{border-left-width:3px}.csscean-warn,.csscean-partial,[data-check-status=stale],[data-coverage=partial],[data-material-coverage=partial],[data-material-coverage=summary-only],[data-extraction-state=source_changed]{border-left:3px solid var(--csscean-warn)}[data-check-status=stale]{padding-left:12px}[data-extraction-state]{padding:4px 8px;border:1px solid var(--dsw-alias-border-l1,#425063);border-radius:4px;overflow-wrap:anywhere}[data-extraction-state=source_changed]{border-left:3px solid var(--csscean-warn)}
.csscean-panel[data-page=library] .csscean-tile strong{font-size:22px;line-height:1.4}.csscean-panel[data-page=library] .csscean-tile{border-left-width:3px;width:100%}.csscean-panel[data-page=library] .csscean-tile[data-selected=true]{border-left-color:var(--csscean-accent);background:var(--csscean-selected-bg)}.csscean-library-selection{padding:24px}.csscean-library-selection[data-stale=true]{border-left:3px solid var(--csscean-warn)}.csscean-library-selection>[data-view=readonly-document]{border:0;padding:0;background:transparent}.csscean-panel[data-page=library] .csscean-summary{font-size:20px;line-height:1.55}
@container(max-width:580px){.csscean-library-selection{padding:16px}}
@media(max-width:580px){.csscean-library-selection{padding:16px}}
@media(max-height:650px){.csscean-footer{position:static}}
/* Editor A: one familiar overview/editor, with persistent context and actions. */
.csscean-editor-a{scroll-padding-block:16px 160px}.csscean-editor-a button,.csscean-editor-a input,.csscean-editor-a textarea,.csscean-editor-a summary{scroll-margin-block:16px 160px}.csscean-editor-a .csscean-shell{min-height:100%;display:flex;flex-direction:column}.csscean-editor-a .csscean-grid{flex:1}.csscean-identity{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin:8px 0 20px}.csscean-identity h2{margin:0 0 6px}.csscean-editor-a .csscean-side{display:flex;flex-direction:column;gap:12px}.csscean-side nav{display:flex;flex-direction:column;gap:8px}.csscean-side nav .csscean-button{text-align:left}.csscean-editor-a .csscean-toolbar{margin:0 0 12px}.csscean-editor-a .csscean-toolbar h2{font-size:20px}.csscean-editor-a .csscean-footer{position:static}.csscean-actionbar{position:sticky;bottom:-20px;z-index:4;display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 16px max(14px,env(safe-area-inset-bottom));margin-top:20px;border:1px solid var(--dsw-alias-border-l1,#425063);background:var(--dsw-alias-bg-base,#171D25);box-shadow:0 -8px 24px #0002}.csscean-actionbar>div{flex:1;min-width:160px}.csscean-actionbar small{display:block}.csscean-editor-a .csscean-status:empty,.csscean-editor-a .csscean-status.csscean-complete{display:none}.csscean-editor-a .csscean-workcopies{max-height:420px}.csscean-actor{border-top:1px solid var(--dsw-alias-border-l1,#425063);padding:8px 0}.csscean-actor textarea{min-height:100px}.csscean-editor-a .csscean-view>details{margin-bottom:16px}.csscean-editor-a .csscean-tile{min-height:88px}.csscean-more{margin-top:16px}.csscean-receipt{padding:10px 14px;border-left:3px solid var(--csscean-accent);margin:8px 0}.csscean-editor-a summary{min-height:44px;padding:8px 0}.csscean-editor-a [data-view=picker] .csscean-side{width:100%}
@container(max-width:950px){.csscean-editor-a .csscean-grid{grid-template-columns:180px minmax(0,1fr);gap:16px}}
@container(max-width:620px){.csscean-editor-a .csscean-grid{display:block}.csscean-editor-a .csscean-side nav{flex-direction:row;flex-wrap:wrap;margin-bottom:16px}.csscean-editor-a .csscean-side>section{display:none}.csscean-editor-a .csscean-side nav .csscean-button{flex:1 1 40%;min-width:0;text-align:center;font-size:17px;white-space:normal;overflow-wrap:anywhere;padding:8px}.csscean-editor-a .csscean-side>details{margin:0 0 16px}.csscean-identity{flex-wrap:wrap}.csscean-actionbar{bottom:-12px;margin:16px -12px -12px;padding:12px max(12px,env(safe-area-inset-right)) max(14px,env(safe-area-inset-bottom))}.csscean-actionbar>div{flex-basis:100%}.csscean-actionbar>button{flex:1}}
.csscean-editor-a .csscean-grid{grid-template-columns:220px minmax(0,1fr) 190px}.csscean-work-facts{display:flex;flex-direction:column;gap:8px;min-width:0;padding:16px;border:1px solid var(--dsw-alias-border-l1,#425063);border-radius:6px}.csscean-work-facts button{text-align:left}.csscean-editor-a [data-work-tab]{font-weight:600}@container(max-width:1050px){.csscean-editor-a .csscean-grid{grid-template-columns:180px minmax(0,1fr)}.csscean-work-facts{grid-column:1/-1;flex-direction:row;flex-wrap:wrap;align-items:center}.csscean-work-facts h3,.csscean-work-facts p{flex-basis:100%}}@container(max-width:620px){.csscean-editor-a .csscean-grid{display:block}.csscean-work-facts{margin-top:16px}.csscean-work-facts button{flex:1;min-width:0;text-align:center}}
.csscean-verified-download{display:inline-block;text-decoration:none}.csscean-verified-download:focus-visible{outline:3px solid var(--csscean-accent);outline-offset:3px}
`;
      // v2 product layer styles: same pill navigation and pipeline language as Stage v2.
      // R2 書架 (shelf) and R1 開演 card. Uses the existing --line/--accent/--page tokens.
      const shelfCss='.sw3-home{max-width:1080px;margin:0 auto;padding:28px 28px 64px;display:grid;gap:28px}.sw3-head{display:flex;justify-content:space-between;align-items:flex-end;gap:20px;flex-wrap:wrap}.sw3-head h1{margin:2px 0 6px;font-size:28px;letter-spacing:.02em}.sw3-starts{display:flex;gap:8px;flex-wrap:wrap}.sw3-hero{border:1px solid var(--line);border-radius:14px;padding:22px 24px;background:linear-gradient(135deg,color-mix(in srgb,var(--accent,#3f8f78) 14%,transparent),transparent 70%);display:grid;gap:6px}.sw3-hero h2{margin:0;font-size:22px}.sw3-hero blockquote{margin:6px 0 10px;padding-left:12px;border-left:2px solid var(--accent,#3f8f78);opacity:.85;line-height:1.8;max-width:62ch}.sw3-hero .sw-button{justify-self:start}.sw3-shelf-head{display:flex;align-items:baseline;gap:10px;margin-bottom:10px}.sw3-shelf-head h2{margin:0;font-size:18px}.sw3-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px}.sw3-work{border:1px solid var(--line);border-radius:12px;padding:16px;display:grid;gap:10px;align-content:start}.sw3-work.is-current{border-color:var(--accent,#3f8f78)}.sw3-work-head{display:flex;gap:12px;align-items:center}.sw3-work-head h3{margin:0;font-size:16px}.sw3-work-head p{margin:2px 0 0}.sw3-cover{width:42px;height:42px;border-radius:10px;display:grid;place-items:center;font-size:18px;font-weight:700;background:color-mix(in srgb,var(--accent,#3f8f78) 22%,transparent);flex:0 0 auto}.sw3-excerpt{margin:0;font-size:13px;line-height:1.7;opacity:.75;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.sw3-actions{display:flex;gap:6px;flex-wrap:wrap}.sw3-runs{list-style:none;margin:0;padding:8px 0 0;border-top:1px solid var(--line);display:grid;gap:10px}.sw3-run{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}.sw3-run>div{display:grid;gap:2px;min-width:0}.sw3-run-new{align-items:center}.sw-button.ghost{background:transparent}.sw3-launch{border:1px solid var(--line);border-radius:12px;padding:16px;display:grid;gap:10px}.sw3-launch.is-ready{border-color:var(--accent,#3f8f78)}.sw3-launch ol{margin:0;padding-left:20px;display:grid;gap:4px}.sw3-launch li.done{opacity:.6}.sw3-launch li.now{font-weight:600}.sw3-progress{font-size:13px;opacity:.85}@media (max-width:640px){.sw3-home{padding:18px 14px 48px}.sw3-head h1{font-size:23px}}';
      const productV2Css='.scean-workspace .product-nav .nav-links{display:inline-flex;flex:0 0 auto;width:auto;gap:2px;padding:3px;border:1px solid var(--line);border-radius:999px}.scean-workspace .product-nav .nav-links .sw-button{border:0;border-radius:999px;min-height:32px;padding:0 16px;font-weight:600}.scean-workspace .product-nav .nav-links .sw-button.active{background:var(--accent,#3f8f78)!important;color:var(--page,#0f1512)!important;border-color:transparent}'
        +'.sw2-home{display:grid;gap:22px;max-width:980px}.sw2-home-head{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap}.sw2-home-head h1{margin:4px 0;font-size:clamp(28px,4vw,40px)}'
        +'.sw2-work{display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap;align-items:center;padding:22px;border:1px solid var(--line);border-radius:16px}.sw2-work h2{margin:4px 0;font-size:26px}.sw2-work-actions{display:flex;gap:8px;flex-wrap:wrap}'
        +'.sw2-pipeline{display:flex;flex-wrap:wrap;gap:6px;list-style:none;padding:0;margin:12px 0 0}.sw2-pipeline li{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;border:1px solid var(--line);font-size:13px;opacity:.65}.sw2-pipeline li span{display:inline-grid;place-items:center;width:18px;height:18px;border-radius:50%;border:1px solid currentColor;font-size:11px}.sw2-pipeline li.done{opacity:1;border-color:var(--accent,#3f8f78)}.sw2-pipeline li.done span{background:var(--accent,#3f8f78);color:var(--accent-ink,#fff);border-color:transparent}.sw2-pipeline li.now{opacity:1;font-weight:700}'
        +'.sw2-starts{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}.sw2-start{display:grid;gap:6px;text-align:left;padding:18px;border:1px solid var(--line);border-radius:14px;background:transparent;color:inherit;font:inherit;cursor:pointer}.sw2-start:hover{border-color:var(--accent,#3f8f78)}.sw2-start strong{font-size:17px}.sw2-start span{opacity:.75;font-size:14px;line-height:1.6}'
        +'.sw2-note{padding:14px 16px;border-radius:12px;border:1px dashed var(--line)}.sw2-note p{margin:4px 0 0}.sw2-tools{display:flex;gap:8px;flex-wrap:wrap;align-items:center}'
        +'.sw2-rail{display:grid;gap:10px;padding:16px;border:1px solid var(--line);border-radius:14px;margin-bottom:12px}.sw2-step{display:grid;gap:6px;padding:12px;border-radius:10px;border:1px solid var(--line)}.sw2-step p{margin:0;font-size:13px;opacity:.85;line-height:1.6}.sw2-step.done{border-color:var(--accent,#3f8f78)}.sw2-step.done strong::after{content:"　✓";color:var(--accent,#3f8f78)}.sw2-step.now{border-width:2px;border-color:var(--accent,#3f8f78)}.sw2-step.locked{opacity:.55}.sw2-step.stale{border-color:#c98a1a}.sw2-row{display:flex;gap:6px;flex-wrap:wrap}'
        +'.sw2-prompts{display:grid;gap:8px;margin-top:12px}.sw2-prompts ul{list-style:none;margin:0;padding:0;display:grid;gap:6px}.sw2-prompts li{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:13px;padding:8px 10px;border:1px solid var(--line);border-radius:10px}'
        +'.sw2-theme{display:grid;gap:8px;margin-top:12px}.sw2-theme .sw-button.active{border-color:var(--accent,#3f8f78);color:var(--accent,#3f8f78);font-weight:700}'
        +'@media (max-width:760px){[data-scean-workbench] .studio-grid{display:flex;flex-direction:column}[data-scean-workbench] .studio-grid>.conversation{order:1}[data-scean-workbench] .studio-grid>.studio-side{order:2}.scean-workspace .product-nav .nav-links .sw-button{padding:0 11px}.sw2-work{padding:16px}}';
      const studioReadingHeightCss=`/* Fill the host panel instead of capping the embedded DSH conversation at 58vh. */
[data-scean-workbench]:has(>.studio-grid){display:flex;flex-direction:column}
[data-scean-workbench]:has(>.studio-grid)>:not(.studio-grid){flex:none}
[data-scean-workbench]:has(>.studio-grid)>.page-heading{padding:5px 16px;gap:6px}
[data-scean-workbench]:has(>.studio-grid)>.page-heading p{margin:2px 0}
[data-scean-workbench]:has(>.studio-grid)>.product-nav{padding-block:3px;margin-block:0}
[data-scean-workbench]:has(>.studio-grid)>.product-nav button{padding-block:3px}
[data-scean-workbench]:has(>.studio-grid)>.page-heading h1{margin:2px 0;font-size:clamp(19px,2.2vw,25px)}
[data-scean-workbench]>.studio-grid{flex:1 0 0;min-height:420px;grid-template-rows:minmax(0,1fr);align-items:stretch;padding-bottom:8px;margin:0 auto}
[data-scean-workbench]>.studio-grid>.conversation{min-height:0;padding-block:8px}
[data-scean-workbench]>.studio-grid>.conversation>.binding{padding-bottom:5px}
[data-scean-workbench]>.studio-grid .scean-native-conversation{height:auto;flex:1 1 0;min-height:0}
[data-scean-workbench]>.studio-grid>.studio-side{min-height:0;overflow-y:auto;overscroll-behavior:contain}
[data-scean-workbench] .studio-side>.review-receipt{margin:0 0 12px;padding:10px 12px}
[data-scean-workbench] .zone[data-region='studio.bottom']{flex:none;gap:5px;padding-top:3px}
[data-scean-workbench] .zone[data-region='studio.bottom'] .sw-button{padding:4px 8px}
@container(max-width:760px){
 [data-scean-workbench]>.studio-grid{flex:0 0 auto;min-height:0;display:flex;flex-direction:column}
 [data-scean-workbench]>.studio-grid>.conversation{order:1}
 [data-scean-workbench]>.studio-grid>.studio-side{order:2;overflow:visible}
 [data-scean-workbench]>.studio-grid .scean-native-conversation{flex:0 0 auto;height:max(320px,calc(100dvh - 305px))}
}
`;
      const workspaceCss=`.scean-workspace .product-nav{padding:24px 36px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:30px;flex-wrap:wrap}.scean-workspace .brand{font-size:17px;font-weight:650;letter-spacing:2px;display:flex;align-items:center;padding:0;gap:10px}.scean-workspace .brand-mark{background:#2b5747;color:#fff;display:grid;place-items:center;border-radius:7px;width:31px;height:34px;font-family:Georgia;font-size:22px;font-weight:400}.scean-workspace .brand small{font-size:11px;letter-spacing:0;font-weight:400;color:var(--muted);margin-left:8px}.scean-workspace .nav-links{display:flex;gap:10px;flex:1}.scean-workspace .nav-links button{font-size:13px;color:var(--muted)!important}.scean-workspace .nav-links button.active{color:var(--accent)!important;font-weight:600;box-shadow:0 2px 0 var(--accent);border-radius:0}.scean-workspace .prototype-pill{font-size:10px;letter-spacing:1px;border:1px solid var(--line);border-radius:30px;padding:5px 11px;color:var(--muted)}.scean-workspace .home-body{max-width:1250px;padding:50px 55px 36px;margin:auto}.scean-workspace .hero{display:grid;grid-template-columns:1.15fr 1fr;align-items:center;gap:60px;margin-bottom:45px}.scean-workspace .hero h1{font-family:Georgia,'Microsoft JhengHei',serif;font-size:42px;line-height:1.55;letter-spacing:1px;margin:14px 0}.scean-workspace .hero h1>span{color:#bc9562}.scean-workspace .hero-copy{font-size:14px;line-height:2;color:var(--muted)}.scean-workspace .path-label{display:flex;gap:18px;align-items:center;font-size:11px;margin-top:24px;letter-spacing:2px;color:var(--muted)}.scean-workspace .path-label i{font-style:normal;color:#ae956d}.scean-workspace .hero-art{height:290px;position:relative;background:linear-gradient(145deg,#c7d8cc,#e7eade);border-radius:110px 110px 12px 12px;overflow:hidden}.scean-workspace .moon{position:absolute;right:82px;top:35px;width:67px;height:67px;border-radius:50%;background:#f5eddb;box-shadow:0 0 55px #f9f2ddaa}.scean-workspace .arc{position:absolute;border:1px solid #ffffff70;border-radius:50%;width:500px;height:220px;left:-25px}.scean-workspace .arc-one{bottom:-70px}.scean-workspace .arc-two{bottom:-40px;left:-80px}.scean-workspace .lighthouse{position:absolute;width:41px;height:130px;background:linear-gradient(90deg,#6c8876,#d2ddcd);bottom:50px;left:43%;clip-path:polygon(28% 0,72% 0,100% 100%,0 100%)}.scean-workspace .lighthouse i{position:absolute;top:12px;left:4px;right:4px;height:20px;background:#f5e4b8}.scean-workspace .sea-line{position:absolute;bottom:49px;left:0;right:0;height:1px;background:#7e96857a}.scean-workspace .hero-art>span{position:absolute;left:24px;bottom:22px;font:10px/1.6 Georgia;color:#466653;letter-spacing:2px}.scean-workspace .hero-art>b{position:absolute;top:28px;left:28px;font-size:9px;font-weight:400;color:#6d8877;letter-spacing:2px}.scean-workspace .zone{min-width:0;display:flex;flex-wrap:wrap;gap:10px}.scean-workspace .zone[data-region='home.main']{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}.scean-workspace .task-card{height:100%;width:100%;text-align:left;background:var(--surface);border:1px solid var(--line);padding:24px 25px;position:relative;border-radius:12px;color:var(--ink)}.scean-workspace .task-card p{color:var(--muted);font-size:12px;line-height:1.9;min-height:46px}.scean-workspace .task-icon{display:grid;place-items:center;color:#6f8d76;font-size:27px;width:39px;height:39px;background:#eaf0e6;border-radius:10px;margin-bottom:18px}.scean-workspace .task-card h3{font-size:19px}.scean-workspace .task-arrow{display:block;font-size:11px;color:var(--accent);margin-top:22px}.scean-workspace .home-footer{display:grid;grid-template-columns:1.4fr 1fr;gap:30px;margin-top:38px;border-top:1px solid var(--line);padding-top:27px}.scean-workspace .home-footer h3{margin-top:8px;margin-bottom:0}.scean-workspace .zone[data-region='home.more']{padding-top:6px}.scean-workspace .component{min-width:0;max-width:100%}.scean-workspace .component-button{display:flex;gap:12px;align-items:center;justify-content:center;max-width:100%;white-space:normal;overflow-wrap:anywhere}.scean-workspace .size-compact{font-size:12px;padding:7px 10px}.scean-workspace .size-large{font-size:17px;padding:15px 20px}.scean-workspace .panel-component{width:100%}.scean-workspace .page-heading,.scean-workspace .stage-heading{padding:30px 36px 24px;display:flex;justify-content:space-between;align-items:center;gap:24px;flex-wrap:wrap}.scean-workspace .page-heading h1,.scean-workspace .stage-heading h1{margin-bottom:8px}.scean-workspace .page-heading p:not(.eyebrow),.scean-workspace .stage-heading p:not(.eyebrow){font-size:12px;color:var(--muted);margin:0}.scean-workspace .studio-grid{display:grid;grid-template-columns:minmax(0,1fr) 270px;gap:32px;padding:0 36px 40px;max-width:1300px;margin:auto}.scean-workspace .conversation{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:24px}.scean-workspace .binding{font-size:11px;display:flex;align-items:center;gap:9px;flex-wrap:wrap;padding-bottom:20px;border-bottom:1px solid var(--line);color:var(--muted)}.scean-workspace .binding>span:last-child{margin-left:auto;font-size:10px}.scean-workspace .messages{padding:16px 0;min-height:310px}.scean-workspace .message{display:flex;gap:14px;margin:20px 0}.scean-workspace .avatar{width:28px;height:28px;display:grid;place-items:center;background:#e5ede3;border-radius:7px;flex:none;color:#45634c;font-size:12px}.scean-workspace .message p{line-height:1.95;font-size:14px;overflow-wrap:anywhere}.scean-workspace .message small{color:var(--muted);font-size:10px}.scean-workspace .message.user{background:var(--page-bg);border-radius:9px;padding:16px}.scean-workspace .message.user .avatar{background:#ddd6c1}.scean-workspace .review-receipt{padding:17px 20px;border:1px solid #bdd1bf;background:#eff5eb;color:#39573e;border-radius:9px;margin:18px 0;font-size:13px}.scean-workspace .review-receipt span,.scean-workspace .review-receipt small{display:block}.scean-workspace .review-receipt small{margin-top:8px;font-size:11px}.scean-workspace .composer{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:16px}.scean-workspace .composer label{font-weight:600;color:var(--ink);margin:0 0 8px}.scean-workspace .composer textarea{background:transparent;border:0;padding:5px 0;outline-offset:0;color:var(--ink);font-size:14px}.scean-workspace .composer-row{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:5px}.scean-workspace .composer-row span{font-size:10px;color:var(--muted)}.scean-workspace .zone[data-region='studio.bottom']{padding-top:14px}.scean-workspace .zone[data-region='studio.side']{display:flex;flex-direction:column;background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:22px}.scean-workspace .small-cover{height:135px;border-radius:7px;background:linear-gradient(140deg,#c9d3c4,#e8dec1);padding:17px;margin-bottom:24px;display:flex;flex-direction:column;justify-content:space-between;color:#496850}.scean-workspace .small-cover>span{font:36px Georgia}.scean-workspace .small-cover i{font-style:normal;font-size:11px}.scean-workspace .scope{background:var(--page-bg);padding:14px;font-size:11px;color:var(--muted);border-radius:7px}.scean-workspace .mini-list{display:flex;flex-direction:column;margin:20px 0;gap:12px}.scean-workspace .mini-list>span{display:flex;justify-content:space-between;font-size:11px;color:var(--muted)}.scean-workspace .mini-list b{font-weight:500}
.scean-workspace{--ink:#dce7df;--muted:#9aada4;--line:#35443e;--surface:#21312e;--accent:#bad2c2;--page-bg:var(--page);color:var(--ink);background:var(--page-bg);height:100%;min-width:0;overflow:auto;container-type:inline-size;font:14px/1.65 "Segoe UI","Microsoft JhengHei",sans-serif}
.scean-workspace *{box-sizing:border-box}.scean-workspace :where(h1,h2,h3,p){overflow-wrap:anywhere}.scean-workspace :where(h1,h2,h3){font-weight:600}.scean-workspace .eyebrow{font-size:10px;letter-spacing:2px;color:var(--muted);margin:0}.scean-workspace .muted{color:var(--muted)}.scean-workspace .small{font-size:12px}
.scean-workspace .sw-button,.scean-workspace .task-card{font-family:inherit;cursor:pointer}.scean-workspace .sw-button{border:1px solid var(--line);background:transparent;color:var(--ink);border-radius:7px;padding:9px 14px;line-height:1.6;font-size:13px}.scean-workspace .sw-button.brand{font-size:17px;padding:0;font-weight:650;letter-spacing:2px;line-height:1.5}.scean-workspace .nav-links .sw-button{line-height:1.5}.scean-workspace .page-heading h1,.scean-workspace .studio-side h2,.scean-workspace .home-footer h3{line-height:1.4}.scean-workspace .sw-button:disabled,.scean-workspace .task-card:disabled{opacity:.55;cursor:default}.scean-workspace .sw-button:hover:not(:disabled),.scean-workspace .task-card:hover:not(:disabled){border-color:var(--accent)}.scean-workspace .sw-button.primary{background:#28564a;color:#fff;border-color:#28564a}.scean-workspace .sw-button.primary:hover:not(:disabled){background:#346859;border-color:#28564a}.scean-workspace .sw-button.text-button{border-color:transparent}.scean-workspace .product-nav .sw-button{border-color:var(--line);background:var(--surface)}.scean-workspace .sw-button:focus-visible,.scean-workspace .task-card:focus-visible{outline:2px solid var(--accent);outline-offset:3px}.scean-workspace .task-card h3{margin:0}.scean-workspace .task-card p{margin:12px 0}.scean-workspace .workspace-actions{display:flex;gap:10px;flex-wrap:wrap}.scean-workspace .page-heading h1{font-size:28px;margin:7px 0}.scean-workspace .studio-grid{width:100%;align-items:start}.scean-workspace .conversation{min-width:0;display:flex;flex-direction:column}.scean-workspace .binding{flex:none}.scean-workspace .dot{width:6px;height:6px;background:#a9c7ac;border-radius:50%}.scean-workspace .studio-side{min-width:0}.scean-workspace .mini-list .sw-button{display:flex;justify-content:space-between;width:100%;font-size:12px}.scean-workspace .studio-side h2{font-size:20px;margin:0}.scean-workspace .studio-side p{margin:0}.scean-workspace .studio-side .scope{line-height:1.8}.scean-workspace .studio-side .sw-button{white-space:normal}.scean-workspace .workspace-notice{font-size:12px;border-left:2px solid #bc9562;padding:8px 12px;margin:12px 36px;overflow-wrap:anywhere}.scean-workspace .workspace-empty{padding:30px 0}.scean-workspace .review-receipt{background:#263c30;border-color:#56735c;color:#dce7df}.scean-workspace .workspace-modal{position:fixed;inset:0;z-index:1050;background:#0008;display:grid;place-items:center;padding:24px}.scean-workspace .workspace-modal>.csscean-panel{--dsw-alias-bg-base:var(--surface);--dsw-alias-bg-layer-1:var(--surface);--dsw-alias-bg-layer-2:var(--field);--dsw-alias-label-primary:var(--ink);--dsw-alias-label-secondary:var(--muted);--dsw-alias-label-caption:var(--muted);--dsw-alias-border-l1:var(--line);--dsw-alias-interactive-bg-hover-solid:var(--hover);width:min(980px,100%);min-width:0;max-height:min(92vh,calc(100dvh - 48px));height:auto;overflow:auto;border:1px solid var(--line);border-radius:12px}.scean-workspace .workspace-modal[data-studio-saved-modal]>.csscean-panel[role=dialog]{background:var(--surface,#151518)!important;color:var(--ink,#ececf0)!important;color-scheme:inherit}.scean-workspace .workspace-modal[data-studio-saved-modal] [data-view=saved-contents]{background:var(--surface,#151518)!important;color:var(--ink,#ececf0)!important}.scean-workspace .workspace-modal[data-studio-saved-modal] .csscean-button,.scean-workspace .workspace-modal[data-studio-saved-modal] .workspace-modal-header>button{background:var(--field,#1c1c21)!important;color:var(--ink,#ececf0)!important}.scean-workspace .workspace-modal-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px}.scean-workspace .workspace-modal-header h2{margin:0;font-size:21px}
/* Only the embedded SDK subtree receives these theme variables. Native composer, tool and permission implementations remain mounted. */
.scean-workspace .scean-native-conversation{height:clamp(440px,58vh,780px);min-height:0;min-width:0;--dsw-specific-input-major:var(--page);--dsw-specific-bubble:var(--page);--dsw-alias-bg-base:var(--surface);--dsw-alias-bg-layer-1:var(--surface);--dsw-alias-bg-layer-2:var(--field);--dsw-alias-label-primary:var(--ink);--dsw-alias-label-secondary:var(--muted);--dsw-alias-label-caption:var(--muted);--dsw-alias-border-l1:var(--line);--dsw-alias-border-l3:var(--line);--dsw-alias-border-l4:var(--control-line);--dsh-content-font-size:14px;--dsh-composer-card-max-width:100%}
.scean-workspace .scean-native-conversation [data-conversation-content]{height:100%;--dsh-chat-content-width:var(--scean-conversation-content-width,680px)}.scean-workspace .scean-native-conversation [data-cardstudio-scean-dock],.scean-workspace .scean-native-conversation [data-scean-stage-entry]{display:none!important}
@container(max-width:1000px){.scean-workspace .home-body{padding:35px 32px}.scean-workspace .hero{gap:30px}.scean-workspace .hero h1{font-size:34px}.scean-workspace .studio-grid{grid-template-columns:minmax(0,1fr) 220px;gap:20px;padding:0 25px 30px}.scean-workspace .conversation{padding:18px}}
@container(max-width:760px){.scean-workspace .product-nav{padding:18px 22px;gap:14px}.scean-workspace .brand small{display:none}.scean-workspace .nav-links{flex-basis:100%}.scean-workspace .hero{gap:24px}.scean-workspace .hero h1{font-size:30px}.scean-workspace .hero-art{height:240px}.scean-workspace .zone[data-region='home.main']{gap:12px}.scean-workspace .task-card{padding:20px 17px}.scean-workspace .page-heading{padding:24px 20px 20px}.scean-workspace .studio-grid{display:flex;flex-direction:column;padding:0 20px 25px;gap:18px}.scean-workspace .conversation,.scean-workspace .studio-side{width:100%}.scean-workspace .studio-side{order:-1}.scean-workspace .studio-side .small-cover,.scean-workspace .studio-side .scope{display:none}.scean-workspace .zone[data-region='studio.side']{padding:16px}.scean-workspace .mini-list{flex-direction:row;margin:12px 0;gap:6px}.scean-workspace .mini-list .sw-button{flex:1;gap:5px;font-size:11px;padding:7px 8px;white-space:nowrap}.scean-workspace .studio-side [data-work-tab],.scean-workspace .studio-side [data-editor-refresh]{display:none}.scean-workspace .studio-side h2{font-size:18px}.scean-workspace .conversation{padding:16px}.scean-workspace .binding>span:last-child{margin-left:0}.scean-workspace .scean-native-conversation{height:570px}.scean-workspace .workspace-notice{margin:12px 20px}}
@container(max-width:480px){.scean-workspace .product-nav{padding:15px 16px;gap:12px}.scean-workspace .sw-button.brand{font-size:15px}.scean-workspace .brand-mark{width:25px;height:28px;font-size:18px}.scean-workspace .nav-links{width:100%;flex-basis:100%;justify-content:space-between;gap:2px}.scean-workspace .nav-links .sw-button{flex:1;font-size:12px;padding:7px 9px}.scean-workspace .hero-copy{font-size:12px}.scean-workspace .hero .eyebrow{font-size:9px}.scean-workspace .hero h1{letter-spacing:0}.scean-workspace .home-body{padding:25px 22px}.scean-workspace .hero{display:block;margin-bottom:28px}.scean-workspace .hero h1{font-size:28px}.scean-workspace .hero-art{height:150px;border-radius:70px 70px 8px 8px;margin-top:24px}.scean-workspace .hero-art .moon{width:45px;height:45px;top:20px;right:60px}.scean-workspace .hero-art .lighthouse{height:75px;width:25px;bottom:25px}.scean-workspace .hero-art .sea-line{bottom:24px}.scean-workspace .hero-art>span{bottom:12px;font-size:7px}.scean-workspace .hero-art>b{top:25px;left:35px;font-size:7px}.scean-workspace .zone[data-region='home.main']{grid-template-columns:1fr}.scean-workspace .task-card{padding:17px 20px;display:grid;grid-template-columns:36px 1fr;gap:4px 15px}.scean-workspace .task-icon{grid-row:1/4;width:34px;height:34px;margin:0;font-size:23px}.scean-workspace .task-card h3{font-size:17px}.scean-workspace .task-card p{min-height:0;margin:0;font-size:11px;grid-column:2}.scean-workspace .task-arrow{grid-column:2;font-size:10px;margin:8px 0 0}.scean-workspace .home-footer{grid-template-columns:1fr;gap:25px}.scean-workspace .workspace-actions{width:100%}.scean-workspace .workspace-actions>.sw-button{flex:1;font-size:12px;padding:10px}.scean-workspace .page-heading h1{font-size:25px}.scean-workspace .workspace-modal{padding:10px}.scean-workspace .workspace-modal>.csscean-panel{max-height:min(95vh,calc(100dvh - 20px))}}
.scean-workspace .scean-settings-open{margin-left:auto;flex:none}.scean-workspace .scean-settings-dialog{width:min(520px,calc(100vw - 32px));max-height:calc(100dvh - 32px);padding:24px;border:1px solid var(--line);border-radius:12px;color:var(--ink);background:var(--surface);overflow:auto}.scean-workspace .scean-settings-dialog::backdrop{background:var(--backdrop)}.scean-workspace .scean-settings-dialog header{display:flex;align-items:center;justify-content:space-between;gap:16px}.scean-workspace .scean-settings-dialog h2{font-size:22px;margin:0}.scean-workspace .scean-settings-dialog h3{font-size:16px;margin:24px 0 12px}.scean-workspace .scean-settings-dialog label{display:block;margin:8px 0}.scean-workspace .scean-settings-dialog select{display:block;width:100%;min-height:44px;background:var(--field);color:var(--ink);border:1px solid var(--control-line);border-radius:6px;padding:8px;font:inherit;color-scheme:inherit}.scean-workspace .scean-settings-dialog p{font-size:12px;line-height:1.7}.scean-workspace .scean-settings-dialog :focus-visible{outline:2px solid var(--focus);outline-offset:3px}.scean-workspace[data-theme=light] .review-receipt{background:var(--selected);border-color:var(--line);color:var(--ink)}
`;
      // Drafts stay in this Client's memory while changing panels/Sessions. No card text is logged or sent to a model.
      const viewCache=new Map(),compatibilityDismissed=new Set(),emptyList={items:[],total:0,offset:0,limit:50};
      /* EDITOR_VIEW_STATE_START */
      function createEditorView(cached={}){
        if(!cached||typeof cached!=='object'||Array.isArray(cached))cached={};
        const list=value=>({...emptyList,...value,items:Array.isArray(value?.items)?value.items:[]});
        return {files:[],documents:emptyList,allDocuments:emptyList,allOpen:false,chosen:'',type:'card',doc:null,route:'stage',field:'first_mes',summaries:{},text:'',entries:[],entry:null,query:'',scroll:0,config:'{}',configBase:'{}',output:'',target:'0',exportName:'',...cached,
          viewSchema:1,files:Array.isArray(cached.files)?cached.files:[],entries:Array.isArray(cached.entries)?cached.entries:[],documents:list(cached.documents),allDocuments:list(cached.allDocuments)};
      }
      function sessionView(id){
        const cached=viewCache.get(id);
        if(cached?.viewSchema===1&&Array.isArray(cached.files)&&Array.isArray(cached.entries)&&Array.isArray(cached.documents?.items)&&Array.isArray(cached.allDocuments?.items))return cached;
        const value=createEditorView(cached);viewCache.set(id,value);return value;
      }
      function diagnosisHandoff(detail,sessionId){return typeof sessionId==='string'&&!!sessionId&&detail?.authoringSessionId===sessionId&&typeof detail.runId==='string'&&detail.runId.length>0&&detail.runId.length<=160;}
      /* WORK_PREPARATION_STATE_START */
      const workPresetDefault='{"id":"scean-default","revision":1,"instructions":"以繁體中文進行角色扮演；保留未知狀態。"}';
      function presetDraftDirty(view){return typeof view.sceanPresetBase==='string'&&view.sceanPreset!==view.sceanPresetBase;}
      let shelfNavigationTicket=0;
      function workPreparationKey(view){return JSON.stringify([view.doc?.id,view.doc?.revision,view.doc?.sha256,view.presetRecord?.revision,view.sceanPreset??workPresetDefault,view.sceanCharacters,view.sceanCharactersRevision,view.sceanWorldbook??'',Number(view.sceanWorldbookRevision??0)]);}
      function savedWorkContents(doc){
        const data=doc?.card?.data??{},roster=doc?.portableBaseline?.characters??data.extensions?.scean?.characters,characters=Array.isArray(roster)?roster:[],book=data.character_book?.entries??[];
        const settings=Array.isArray(book)?book:Object.values(book);
        const openings=[data.first_mes,...(Array.isArray(data.alternate_greetings)?data.alternate_greetings:[])].flatMap((text,index)=>typeof text==='string'&&text.trim()?[{index,title:index?'替代開場 '+index:'主開場',text}]:[]);
        return {characters,settings,openings};
      }
      function workPreparationCurrent(view){return !!view.workPreparation&&view.workPreparation.key===workPreparationKey(view)&&view.workPreparation.prepared===true;}
      function workPublicationCurrent(view){return !!view.workPublication&&view.workPublication.key===workPreparationKey(view)&&view.workPublication.receipt?.status==='committed';}
      /* WORK_PREPARATION_STATE_END */
      /* EDITOR_VIEW_STATE_END */
      const receiptListener=async event=>{
        const value=event.detail,id=controller.current?.id,cached=viewCache.get(id),pending=cached?.sceanPending,sequence=controller.sequence;
        if(value?.schema!==1||value.authoringSessionId!==id||!pending||pending.sequence!==sequence||value.generation!==controller.claim?.agent_generation||value.offerId!==pending.offerId||value.documentId!==cached.doc?.id||value.revision!==cached.doc?.revision||typeof value.runId!=='string'||typeof value.binding!=='string')return;
        try{
          const inspection=await controller.sceanControl({mode:'inspect',runId:value.runId,binding:value.binding},sequence),current=viewCache.get(id);
          if(controller.sequence!==sequence||current?.sceanPending?.offerId!==value.offerId||current.doc?.id!==value.documentId||current.doc?.revision!==value.revision||inspection.runId!==value.runId||inspection.snapshot?.cardId!==value.documentId||inspection.snapshot?.revision!==value.revision)return;
          viewCache.set(id,{...current,sceanPending:null,sceanOpeningPending:false,sceanRun:{runId:value.runId,binding:value.binding,revision:value.revision,snapshotHash:inspection.snapshot.hash},stageReceipt:'已建立新局 · 使用已保存 r'+value.revision});changed();
        }catch(error){if(controller.sequence===sequence){const current=viewCache.get(id);if(current?.sceanPending?.offerId===value.offerId){viewCache.set(id,{...current,stageReceipt:'舞臺回報開局；回執尚未核對，請至舞臺查看。'});changed();}}}
      };
      window.addEventListener('scean:started',receiptListener);
      const diagnoseListener=event=>{const id=controller.current?.id;if(!diagnosisHandoff(event.detail,id))return;viewCache.set(id,{...sessionView(id),route:'diagnosis',diagnosisRun:event.detail.runId});changed();};
      window.addEventListener('scean:diagnose',diagnoseListener);
      const cardFields=['name','description','personality','scenario','first_mes','mes_example','creator_notes','system_prompt','post_history_instructions'];
      const json=value=>JSON.stringify(value,null,2);
      const entryKnown=['id','uid','name','comment','keys','key','secondary_keys','keysecondary','enabled','disable','content','selective'];
      // SELECTIVE_SECONDARY_START
      function entrySecondaryWarning(draft){let extra=draft.base??{};try{extra={...extra,...JSON.parse(draft.extra??'{}')};}catch{}return draft.selective===true&&draft.enabled&&extra.constant!==true&&!!draft.content.trim()&&!draft.secondary.split('\n').some(k=>k.trim());}
      // SELECTIVE_SECONDARY_END
      function entryDraft(row){const base=row?.entry??{keys:[],content:'',enabled:true,insertion_order:0,extensions:{}};return {id:row?.entry_id??'',revision:row?.revision,base,name:base.name??'',comment:base.comment??'',keys:(base.keys??base.key??[]).join('\n'),secondary:(base.secondary_keys??base.keysecondary??[]).join('\n'),enabled:base.enabled??!base.disable,selective:base.selective===true,content:base.content??'',extra:json(Object.fromEntries(Object.entries(base).filter(([key])=>!entryKnown.includes(key))))};}
      function changedEntry(draft){const initial=entryDraft({entry:draft.base}),changes={};for(const key of ['name','comment','content'])if(draft[key]!==initial[key])changes[key]=draft[key];for(const [field,key] of [['keys','keys'],['secondary','secondary_keys']])if(draft[field]!==initial[field])changes[key]=draft[field].split('\n').filter(value=>value.length>0);if(draft.enabled!==initial.enabled)changes.enabled=draft.enabled;if(draft.selective!==initial.selective)changes.selective=draft.selective;
        if(draft.extra!==initial.extra){const value=JSON.parse(draft.extra);if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>entryKnown.includes(key)))throw new Error('Advanced fields must be an object without IDs or fields edited above.');for(const [key,item] of Object.entries(value))if(JSON.stringify(item)!==JSON.stringify(draft.base[key]))changes[key]=item;}return changes;}
      const authoringBlank=()=>({dynamic:'{}',dynamicBase:'{}',tab:'source',components:[],component:null,source:'',sourceBase:'',target:'first_mes',entryId:'',fixture:'{}',fixtureBase:'{}',contract:'{}',contractBase:'{}',assets:[],character:'maliyah',expression:'neutral',viewport:390,preview:null,state:'{}',oldText:'',newText:''});
      const expressions=['neutral','happy','angry','sad','embarrassed','surprised'];
      // Detached template contents are inert: card markup is never mounted in the host.
      // Only already-projected raster data is decoded by trusted product code.
      async function decodePreviewImages(result){
        const template=document.createElement('template');template.innerHTML=result.html;const diagnostics=[...(result.diagnostics??[])];
        for(const element of template.content.querySelectorAll('img')){
          const source=element.getAttribute('src')??'';let valid=/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(source)&&source.length<=48*1024*1024;
          if(valid){const image=new Image();let timer;try{image.src=source;await Promise.race([image.decode(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Image decoding timed out')),3000);})]);valid=image.naturalWidth>0&&image.naturalHeight>0;}catch{valid=false;}finally{clearTimeout(timer);image.removeAttribute('src');}}
          if(!valid){const placeholder=document.createElement('span');placeholder.textContent='Image unavailable';placeholder.setAttribute('role','img');placeholder.setAttribute('aria-label','Image unavailable');element.replaceWith(placeholder);diagnostics.push({code:'RASTER_DECODE_FAILED',message:'Raster could not be decoded; the preview uses a placeholder.'});}
        }
        return {...result,html:'<!doctype html>'+template.innerHTML,diagnostics};
      }
      const editorDirty=v=>v.route==='authoring'?!!v.authoring&&['source','fixture','contract','dynamic'].some(key=>v.authoring[key]!==v.authoring[key+'Base']):v.route==='create'?!!v.createName:v.route==='field'?v.text!==(v.doc?.card.data[v.field]??''):v.route==='entry'&&v.entry?['name','comment','keys','secondary','enabled','selective','content','extra'].some(key=>v.entry[key]!==entryDraft({entry:v.entry.base})[key]):v.route==='config'?v.config!==v.configBase:false;
      const cognitionDirty=v=>!!v.cognitionDraft&&json(v.cognitionDraft)!==json(v.cognitionBase);
      const isDirty=v=>editorDirty(v)||presetDraftDirty(v)||cognitionDirty(v)||!!v.architectDraft&&json(v.architectDraft)!==json(v.architectBase);
      /* ROSTER_REVISION_START */
      function savedRosterText(doc){const rows=doc?.portableBaseline?.characters??doc?.card?.data?.extensions?.scean?.characters;return rows?json(rows):'';}
      function rosterDraftDirty(view){return (view.sceanCharacters??savedRosterText(view.doc))!==(view.sceanCharactersBase??savedRosterText(view.doc));}
      function reconcileRoster(view,doc){
        const saved=savedRosterText(doc),same=view.doc?.id===doc.id,base=view.sceanCharactersBase??savedRosterText(view.doc),draft=view.sceanCharacters??base;
        if(!same||!rosterDraftDirty(view)||draft===saved)return {sceanCharacters:saved,sceanCharactersBase:saved,sceanCharactersRevision:doc.revision,sceanRosterConflict:null};
        if(base===saved)return {sceanCharacters:draft,sceanCharactersBase:saved,sceanCharactersRevision:doc.revision,sceanRosterConflict:null};
        return {sceanCharacters:draft,sceanCharactersBase:base,sceanCharactersRevision:view.sceanCharactersRevision??view.doc.revision,sceanRosterConflict:{previous:base,saved,revision:doc.revision}};
      }
      function rosterHandoffReady(view){return !view.sceanRosterConflict&&view.sceanCharactersRevision===view.doc?.revision;}
      function editRosterActor(rows,index,key,value){return rows.map((actor,i)=>{if(i!==index)return actor;const next={...actor,[key]:value};if(key==='description'&&value!==actor.description)delete next.sourceBindings;return next;});}
      /* ROSTER_REVISION_END */
      const leaveWithDraft=event=>{if([...viewCache.values()].some(v=>isDirty(v)||rosterDraftDirty(v))){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',leaveWithDraft);
      /* W19_VERIFIED_DOWNLOAD_START */
      function createVerifiedDownload({createURL,revokeURL,onChange,now=Date.now,setTimer=setTimeout,clearTimer=clearTimeout}){
        let row=null,timer=null,closed=false;
        const clear=()=>{clearTimer(timer);timer=null;if(row){revokeURL(row.url);row=null;onChange(null);}};
        const matches=identity=>row&&identity.sequence===row.sequence&&identity.session_id===row.session_id&&identity.document_id===row.document_id&&identity.revision===row.revision&&identity.selected_document_id===row.document_id&&identity.selected_revision===row.revision&&row.expires_at>now();
        return {get current(){return row;},clear,
          publish(blob,receipt,identity){
            clear();if(closed)throw new Error('Download page is closed.');
            if(identity.document_id!==receipt.document_id||identity.revision!==receipt.revision||identity.selected_document_id!==receipt.document_id||identity.selected_revision!==receipt.revision)throw new Error('Card selection changed before download verification completed.');
            row={url:createURL(blob),filename:receipt.filename,size:receipt.size,sha256:receipt.sha256,document_id:receipt.document_id,revision:receipt.revision,sequence:identity.sequence,session_id:identity.session_id,expires_at:now()+120000,requested:false};
            timer=setTimer(clear,120000);onChange(row);return row;
          },
          usable(identity){if(!matches(identity)){clear();return false;}return true;},
          invalidate(identity){if(row&&!matches(identity))clear();},
          requested(){if(!row)return;clearTimer(timer);row={...row,requested:true};timer=setTimer(clear,Math.max(0,Math.min(30000,row.expires_at-now())));onChange(row);},
          close(){closed=true;clear();}
        };
      }
      /* W19_VERIFIED_DOWNLOAD_END */
      const {SavedPanelPreview:EditorSavedPanelPreview}=createChatPanelPreviewComponents({React,h,controller,useConnection:useUpdates,resolve:resolvePanel});
      function Panel({sequence,surface='editor',renderSlot}){
        mark('panel-rendered');useUpdates();
        const appearance=productAppearance.useAppearance(),[appearanceOpen,setAppearanceOpen]=React.useState(false);
        const sessionId=controller.current?.id,initial=sessionView(sessionId);
        const [workspaceOverlay,setWorkspaceOverlay]=React.useState(initial.workspaceIntent??null),workspaceModal=React.useRef(null),conversationRefresh=React.useRef(0);
        const [v,setView]=React.useState(initial),[editorBusy,setBusy]=React.useState(false),[diagnosisBusy,setDiagnosisBusy]=React.useState(false),[status,setStatus]=React.useState(''),[dialog,setDialog]=React.useState(null),[drag,setDrag]=React.useState(false),[folderAvailable,setFolderAvailable]=React.useState(false),[upload,setUpload]=React.useState(null),[verifiedDownload,setVerifiedDownload]=React.useState(null);
        const busy=editorBusy||diagnosisBusy,diagnosisLock=React.useRef(false);
        const live=React.useRef(true),lock=React.useRef(false),state=React.useRef(v),bookList=React.useRef(null),fileInput=React.useRef(null),dialogRef=React.useRef(null),uploadRef=React.useRef(null),assetUploadRef=React.useRef(null);
        const downloadRef=React.useRef(null),initialLoad=React.useRef(false),dialogState=React.useRef(dialog);dialogState.current=dialog;
        if(!downloadRef.current)downloadRef.current=createVerifiedDownload({createURL:blob=>URL.createObjectURL(blob),revokeURL:url=>URL.revokeObjectURL(url),onChange:value=>{if(live.current)setVerifiedDownload(value);}});
        React.useEffect(()=>{const cached=sessionView(sessionId);if(cached!==state.current){state.current=cached;setView(cached);}});
        // Notify conversation controls after view changes; operation gates stay self-contained.
        React.useEffect(()=>{changed();},[v.doc?.id,v.doc?.revision,v.workPreparation,v.workPublication]);
        state.current=v;const cardBinding=controller.selectionStatus?.binding_status??v.documents?.binding_status,cardBound=cardBinding?.status==='bound';const transportCall=controller.bind(sequence),call=async(...args)=>{const result=await transportCall(...args);if(result?.preflight)setV({preflight:result.preflight});return result;},selection=controller.selectionStatus,selectionStale=!!v.doc&&!!selection&&(v.doc.id!==selection.document_id||v.doc.revision!==selection.revision),ready=controller.phase==='ready'&&!selectionStale&&!['pending','error'].includes(v.hydration?.status),valid=()=>live.current&&sequence===controller.sequence;
        const setV=update=>{if(!valid())return;const previous=state.current,next={...previous,...(typeof update==='function'?update(previous):update)};viewCache.set(sessionId,next);state.current=next;setView(next);};
        const downloadIdentity=()=>{const doc=state.current.doc,selected=controller.selectionStatus;return {sequence:controller.sequence,session_id:controller.current?.id,document_id:doc?.id,revision:doc?.revision,selected_document_id:selected?.document_id??doc?.id,selected_revision:selected?.revision??doc?.revision};};
        React.useEffect(()=>{downloadRef.current.invalidate(downloadIdentity());},[sequence,sessionId,v.doc?.id,v.doc?.revision,selection?.document_id,selection?.revision]);
        React.useEffect(()=>()=>{live.current=false;downloadRef.current.close();if(assetUploadRef.current)call('asset_upload_abort',{upload_id:assetUploadRef.current}).catch(()=>{});if(uploadRef.current){uploadRef.current.cancelled=true;if(uploadRef.current.id)call('upload_abort',{upload_id:uploadRef.current.id}).catch(()=>{});}},[]);
        React.useEffect(()=>{let active=true;setFolderAvailable(false);const remote=desktopRemote;if(remote?.canOpenWorkspacePath&&remote?.openWorkspacePath)remote.canOpenWorkspacePath().then(result=>{if(active&&valid())setFolderAvailable(result?.ok===true&&result.value===true);}).catch(()=>{});return()=>{active=false;};},[desktopRemote]);
        React.useEffect(()=>{if(v.route==='book'&&bookList.current)bookList.current.scrollTop=v.scroll;},[v.route]);
        React.useEffect(()=>{if(!dialog)return;const previous=document.activeElement;dialogRef.current?.querySelector('button')?.focus();return()=>previous?.isConnected&&previous.focus();},[dialog]);
        React.useEffect(()=>{if(!workspaceOverlay||surface==='editor')return;const previous=document.activeElement;workspaceModal.current?.querySelector('input,button,select,textarea')?.focus();return()=>{if(previous?.isConnected)previous.focus();};},[workspaceOverlay,surface]);
        /* EDITOR_OPERATION_START */
        // Reading a working card is not a prerequisite for authorizing a fixed
        // Run. Explicit diagnosis RPCs have their own duplicate-operation gate;
        // both lanes retain the existing Session/lifetime and error checks.
        const run=async(fn,label,diagnostic=false)=>{const gate=diagnostic?diagnosisLock:lock,setPending=diagnostic?setDiagnosisBusy:setBusy;if(!valid()||gate.current)return;gate.current=true;setPending(true);notice='';setStatus(label??t('working'));try{await fn();if(valid())setStatus(t('done')+' · '+new Date().toLocaleTimeString());return true;}catch(error){if(valid()){if(error.details?.check)setV({preflight:error.details.check});notify(error);setStatus(t('failed'));}return false;}finally{gate.current=false;if(valid())setPending(false);}};
        const runDiagnosis=(fn,label)=>run(fn,label,true);
        /* EDITOR_OPERATION_END */
        const confirm=(message,fn)=>setDialog({message,fn});
        const discardDraft=()=>setV(previous=>({architectDraft:previous.architectBase,cognitionDraft:previous.cognitionBase,text:previous.doc?.card.data[previous.field]??'',entry:null,config:previous.configBase,createName:'',sceanPreset:previous.sceanPresetBase,presetConflict:null,authoring:previous.authoring?{...previous.authoring,...Object.fromEntries(['source','fixture','contract','dynamic'].map(key=>[key,previous.authoring[key+'Base']]))}:undefined}));
        const guard=fn=>{if(isDirty(state.current))setDialog({message:t('discardPrompt'),fn,guard:true});else fn();};

        const go=route=>guard(()=>setV(previous=>({route,text:previous.doc?.card.data[previous.field]??'',config:previous.configBase,entry:null,createName:'',authoring:previous.authoring?{...previous.authoring,source:previous.authoring.sourceBase,fixture:previous.authoring.fixtureBase,contract:previous.authoring.contractBase,dynamic:previous.authoring.dynamicBase}:undefined})));
        const refreshAll=async(offset=state.current.allDocuments.offset)=>{const list=await call('documents',{scope:'all',offset,limit:12});setV({allDocuments:list});if(state.current.route==='picker')await names(list);};
        const names=async list=>{
          const summaries={...state.current.summaries};
          // Unbound Sessions receive bounded chooser metadata, never card bodies.
          for(const row of list.items.slice(0,12))summaries[row.id]={revision:row.revision,name:row.name??'',source:row.source};
          setV({summaries});return list;
        };
        const lists=async()=>{const current=state.current;const [files,documents]=await Promise.all([call('imports'),call('documents',{offset:current.documents.offset,limit:12})]);setV({files,documents});if(current.allOpen)await refreshAll();if(state.current.route==='picker')await names(documents);return documents;};
        /* AUTHORING_READ_START */
        const read=async(id,{select=true,route='stage'}={})=>{
          if(state.current.doc?.id!==id&&rosterDraftDirty(state.current)){setDialog({message:'切換工作卡會捨棄未保存名冊；目前編輯仍保留，確定切換？',fn:()=>{setV({sceanCharacters:state.current.sceanCharactersBase??savedRosterText(state.current.doc)});return run(()=>read(id,{select,route}));}});return;}
          const intent=state.current.entryIntent,claim=controller.claim;
          const doc=await call(select?'open':'read',{document_id:id});
          if(!valid()||claim!==controller.claim)return;
          const previous=state.current,changed=previous.doc?.id!==id;setV({doc,entries:[],config:"{}",configBase:"{}",hydration:{status:"pending",documentId:doc.id,revision:doc.revision},route,entry:null,text:doc.card.data[state.current.field]??'',exportName:`cardstudio-${id.slice(0,8)}-r${doc.revision}.${doc.format==='png'?'png':'json'}`,...changed?{architectDraft:null,architectBase:null,architectRevision:null,cognitionDraft:null,cognitionBase:null,cognitionRevision:null,cognitionActor:null,cognitionReceipt:null,sceanPreset:undefined,sceanPresetBase:undefined,presetRecord:null,presetConflict:null,presetAttempt:null,presetReceipt:null,presetMessage:'',workPreparation:null,workPublication:null,workPublishAttempt:null,readSection:null,sceanRun:null,sceanPending:null,stageReceipt:'',saveReceipt:state.current.saveReceipt?.documentId===id?state.current.saveReceipt:null,sceanOpeningPending:false,sceanInspector:null,query:'',scroll:0,output:'',preflight:null,authoring:authoringBlank(),}:{},...reconcileRoster(previous,doc)});
          if(select&&surface!=='editor'&&entryNavigation.consume(intent,{currentIntent:state.current.entryIntent,sessionId,sequence,currentSequence:controller.sequence,claim,currentClaim:controller.claim,ready:controller.phase==='ready',live:live.current,doc,selection:controller.selectionStatus})){
            setV({entryIntent:null,workspaceIntent:null});setWorkspaceOverlay(null);ctx.layout.selectPanel('local-scean-studio');
          }
          // The mounted destination hydrates its own document. A continuation
          // belonging to the unmounted chooser cannot update another card.
        };
        /* AUTHORING_READ_END */
        const refresh=async({restore=false}={})=>{const documents=await lists(),current=state.current;if(!valid())return;const id=restore?documents.selectedId:current.doc?.id;if(restore&&isDirty(current)&&current.doc?.id!==documents.selectedId){notify(new Error('此對話的選卡已在另一頁變更；未保存文字已保留，請先複製文字後重新讀取。'));return;}if(id&&!isDirty(current)){await read(id,{select:false,route:current.route==='entry'?'book':current.route});if(current.route==='authoring')await loadAuthoring();}};
        // A connection epoch must not remount or refresh an existing editor under the caret/IME.
        React.useEffect(()=>{if(ready&&!initialLoad.current){initialLoad.current=true;if(!state.current.doc)run(()=>refresh({restore:true}),t('refreshing')).then(ok=>{if(!ok)initialLoad.current=false;});}},[ready]);
        React.useEffect(()=>{if(surface!=='home'||v.doc||busy||controller.phase!=='ready')return;let flag=null;try{flag=sessionStorage.getItem('scean.quick.sample');}catch{}if(flag!=='1')return;try{sessionStorage.removeItem('scean.quick.sample');}catch{}void importSample();},[surface,!!v.doc,busy,controller.phase]);
        React.useEffect(()=>{if(v.quickStart!=='pending'||busy||controller.phase!=='ready'||!v.doc||!v.presetRecord||v.presetConflict||v.presetAttempt||isDirty(v)||!rosterHandoffReady(v))return;setV({quickStart:'starting'});void run(startScean).finally(()=>setV({quickStart:null}));},[v.quickStart,busy,controller.phase,v.doc?.id,!!v.presetRecord,v.presetConflict,v.presetAttempt]);
        React.useEffect(()=>{if((surface==='studio'||surface==='home')&&selectionStale&&selection?.document_id===v.doc?.id&&!busy&&!isDirty(v)&&!rosterDraftDirty(v)&&controller.phase==='ready')void run(()=>read(v.doc.id,{select:false,route:v.route}));},[surface,selection?.document_id,selection?.revision,busy]);
        // Queue the native idle signal while another UI operation owns the gate.
        // A real lease renewal learns the saved revision; dirty drafts are never replaced.
        React.useEffect(()=>{const tick=v.workspaceRefreshTick??0;if((surface!=='studio'&&surface!=='home')||!tick||conversationRefresh.current===tick||busy||controller.phase!=='ready')return;conversationRefresh.current=tick;void run(async()=>{await controller.heartbeat(sequence,{force:true});if(!valid()||controller.current?.id!==sessionId)return;const current=state.current,selected=controller.selectionStatus;if(!current.doc||selected?.document_id!==current.doc.id)return;if(isDirty(current)||rosterDraftDirty(current)){setV({workspaceRefreshPending:selected.revision!==current.doc.revision});return;}if(selected.revision!==current.doc.revision){await read(current.doc.id,{select:false,route:current.route});if(valid())setV({workspaceRefreshPending:false});}});},[surface,v.workspaceRefreshTick,busy,controller.phase]);
        const args=()=>({document_id:state.current.doc.id,expected_revision:state.current.doc.revision});
        const sceanRequest=async request=>{const documentId=state.current.doc?.id,result=await controller.sceanControl(request,sequence);if(!valid()||documentId!==state.current.doc?.id)throw new Error('Discarded SCEAN response from previous card.');return result;};
        const readArchitect=async()=>{
          const card=state.current.doc;
          const saved=await sceanRequest({mode:'architectRead',document_id:card.id,expected_revision:card.revision});
          const workspace=saved.workspace;
          const form={enabled:workspace.enabled,commission:workspace.commission,locks:workspace.locks.join('\n'),brief:workspace.brief,briefLimit:workspace.briefLimit??4000,records:json(workspace.records),conditionGroups:json(workspace.conditionGroups)};
          setV({architectBase:form,architectDraft:{...form},architectRevision:saved.revision});
        };
        const saveArchitect=async()=>{
          const current=state.current,form=current.architectDraft;
          const parse=(name,value)=>{try{return JSON.parse(value);}catch{throw new Error(name+'的 JSON 無效；草稿仍保留。');}};
          const changes={enabled:form.enabled,commission:form.commission,locks:form.locks.split(/\r?\n/).map(t=>t.trim()).filter(Boolean),brief:form.brief,briefLimit:Number(form.briefLimit),records:parse('作者條目',form.records),conditionGroups:parse('現況群組',form.conditionGroups)};
          const receipt=await sceanRequest({mode:'architectSave',document_id:current.doc.id,expected_revision:current.architectRevision,changes});
          setV({architectDraft:null,architectBase:null,architectRevision:null});
          await read(current.doc.id,{select:false,route:current.route});
          await readArchitect();
          setV({stageReceipt:'作者工作區已保存於工作卡 r'+receipt.revision+'。'});
        };
        const presetStorageKey=()=> 'scean.preset.'+sessionId+'.'+state.current.doc.id;
        const rememberPresetAttempt=attempt=>{setV({presetAttempt:attempt});try{if(attempt)sessionStorage.setItem(presetStorageKey(),JSON.stringify(attempt));else sessionStorage.removeItem(presetStorageKey());}catch{}};
        const acceptPreset=(record,{force=false}={})=>{
          if(record.documentId!==state.current.doc?.id)throw new Error('Preset 來源不符目前工作卡。');
          const text=json(record.preset),current=state.current;
          if(!force&&presetDraftDirty(current)){
            if(record.revision!==current.presetRecord?.revision)setV({presetConflict:record});
            return;
          }
          setV({presetRecord:record,sceanPreset:text,sceanPresetBase:text,presetConflict:null,presetReceipt:record.receipt??null});
        };
        const loadPreset=async()=>{
          if(state.current.doc?.type!=='card')return;
          const id=state.current.doc.id,revision=state.current.doc.revision,claim=controller.claim;
          const record=await sceanRequest({mode:'presetRead',document_id:id});if(!valid()||claim!==controller.claim||state.current.doc?.id!==id||state.current.doc?.revision!==revision||controller.selectionStatus?.document_id!==id||controller.selectionStatus?.revision!==revision)return;acceptPreset(record);
          if(!state.current.presetAttempt){try{const saved=JSON.parse(sessionStorage.getItem(presetStorageKey())||'null');if(saved?.documentId===state.current.doc.id&&typeof saved.operationId==='string')setV({presetAttempt:saved});}catch{}}
          return record;
        };
        React.useEffect(()=>{
          const doc=v.doc;if(!doc||v.hydration?.status!=='pending'||controller.phase!=='ready'||selectionStale)return;
          let active=true;const claim=controller.claim;
          const current=()=>active&&valid()&&claim===controller.claim&&state.current.doc?.id===doc.id&&state.current.doc?.revision===doc.revision&&controller.selectionStatus?.document_id===doc.id&&controller.selectionStatus?.revision===doc.revision;
          void (async()=>{try{
            const [book,config]=await Promise.all([call('book_list',{document_id:doc.id}),call('book_config',{document_id:doc.id})]);
            if(!current())return;
            setV({entries:book.entries,config:json(config.config??{}),configBase:json(config.config??{})});
            await loadPreset();if(current())setV({hydration:{status:'ready',documentId:doc.id,revision:doc.revision}});
          }catch(error){if(current())setV({hydration:{status:'error',documentId:doc.id,revision:doc.revision,message:diagnosticText(error.code,error.message)}});}})();
          return()=>{active=false;};
        },[v.doc?.id,v.doc?.revision,v.hydration?.status,sequence,controller.claim,controller.phase,selection?.document_id,selection?.revision]);
        const recoverPreset=async()=>{
          const attempt=state.current.presetAttempt;if(!attempt)throw new Error('沒有待核對的 Preset 保存請求。');
          const result=await sceanRequest({mode:'presetStatus',document_id:state.current.doc.id,operation_id:attempt.operationId});
          if(result.status==='committed'){
            rememberPresetAttempt(null);
            const record=await loadPreset();
            if(record.revision===result.receipt.revision&&json(record.preset)===json(JSON.parse(attempt.text)))acceptPreset(record,{force:true});
            else setV({presetConflict:record});
            setV({presetReceipt:result.receipt,presetMessage:'保存回執已核對；較新的保存版本不會被舊請求覆寫。'});
          }else{
            const sameDraft=json(JSON.parse(state.current.sceanPreset))===json(JSON.parse(attempt.text));
            if(!sameDraft||result.currentRevision!==attempt.expectedRevision){rememberPresetAttempt(null);await loadPreset();setV({presetMessage:'已確認此請求未提交；請比較目前保存版本後再保存。'});}
            else rememberPresetAttempt({...attempt,checked:true});
          }
        };
        const savePreset=async()=>{
          const current=state.current;
          if(!current.presetRecord)throw new Error('請先讀取 Preset。');
          if(current.presetConflict)throw new Error('請先比較並選擇要保留的 Preset。');
          const preset=JSON.parse(current.sceanPreset),text=json(preset);
          let attempt=current.presetAttempt;
          if(attempt&&(!attempt.checked||json(JSON.parse(attempt.text))!==text))throw new Error('請先核對上一筆 Preset 保存結果；未知結果不會自動重送。');
          attempt??={operationId:crypto.randomUUID(),documentId:current.doc.id,expectedRevision:current.presetRecord.revision,cardRevision:current.doc.revision,text};
          rememberPresetAttempt({...attempt,checked:false});
          try{
            const result=await sceanRequest({mode:'presetSave',document_id:attempt.documentId,expected_revision:attempt.cardRevision,expected_preset_revision:attempt.expectedRevision,operation_id:attempt.operationId,preset});
            if(result.receipt?.status!=='committed'||result.receipt.operationId!==attempt.operationId)throw new Error('未取得 Preset 保存回執；請核對保存結果。');
            rememberPresetAttempt(null);
            if(json(result.preset)===text)acceptPreset(result,{force:true});else setV({presetConflict:result,presetReceipt:result.receipt});
            setV({workPreparation:null,presetMessage:'此工作卡的 Preset 已獨立保存；新劇本須重新檢查，既有劇本與演出保持不變。'});
          }catch(error){
            if(['PRESET_REVISION','PRESET_REVISION_CONFLICT','VERSION_CONFLICT','SCEAN_REVISION','AUTHORING_SCOPE','SESSION_CARD_MISMATCH'].includes(error.code)){rememberPresetAttempt(null);await loadPreset().catch(()=>{});}
            throw error;
          }
        };
        const sectionTitle=(title,back)=>h('div',{className:'csscean-row csscean-view-title'},h('button',{className:'csscean-button',disabled:busy,onClick:()=>go(back)},'← '+t(back)),h('h3',{style:{margin:0}},title),h('span',{className:'csscean-spacer'}),isDirty(v)?h('span',{className:'csscean-badge csscean-notice'},t('unsaved')):null);
        const openStage=()=>{window.dispatchEvent(new CustomEvent('scean:open',{detail:{authoringSessionId:sessionId,documentId:state.current.doc?.id,scriptId:state.current.workPublication?.scriptId}}));ctx.layout.selectPanel('local-scean');};
        const workRequest=mode=>{
          const current=state.current;
          if(isDirty(current))throw new Error('請先保存目前編輯，再檢查已保存版本。');
          if(!current.presetRecord||current.presetConflict||current.presetAttempt)throw new Error('請先讀取、保存或核對完整 Preset。');
          if(!rosterHandoffReady(current))throw new Error('角色名冊來源版本已變更，請先比較名冊。');
          return {mode,document_id:current.doc.id,expected_revision:current.doc.revision,expected_preset_revision:current.presetRecord.revision,preset:JSON.parse(current.sceanPreset),...(current.sceanCharacters?.trim()||!['prepare','inspectPreparation'].includes(mode)?{characters:parseSceanRoster(current.sceanCharacters),characters_revision:current.sceanCharactersRevision}:{}),...current.sceanWorldbook?{worldbook_document_id:current.sceanWorldbook,worldbook_revision:Number(current.sceanWorldbookRevision)}:{}};
        };
        const prepareWork=async()=>{
          const key=workPreparationKey(state.current),result=await sceanRequest(workRequest('prepare'));
          if(key!==workPreparationKey(state.current))throw new Error('準備期間內容已變更；請重新檢查。');
          setV({workPreparation:{...result,key},workPublishWarning:null,stageReceipt:result.readiness&&!result.readiness.ready&&!result.review?'作品還缺幾項演出必需的設定；請助理補齊（見「開演前」清單）。':result.prepared?'檢查與目前對話 AI 審閱已記錄；送往舞台時才保存固定劇本。':'機械檢查已記錄；AI 語意審閱尚未完成。請回到對話請 AI 審閱這份準備作品，完成後再更新檢查。'});
        };
        const publicationKey=()=> 'scean.publish.'+sessionId+'.'+state.current.doc.id;
        const recoverPublication=async()=>{
          let attempt=state.current.workPublishAttempt;
          if(!attempt){try{attempt=JSON.parse(sessionStorage.getItem(publicationKey())||'null');}catch{}}
          if(!attempt?.requestId)throw new Error('目前沒有待核對的保存請求。');
          const result=await sceanRequest({mode:'prepareStatus',request_id:attempt.requestId});
          if(result.status==='committed'||result.receipt?.status==='committed'){
            setV({workPublication:{...result,key:attempt.key},workPublishAttempt:null,stageReceipt:'固定劇本保存回執已核對；可進入舞台選擇演出。'});
            try{sessionStorage.removeItem(publicationKey());}catch{}
          }else if(attempt.key!==workPreparationKey(state.current)){
            setV({workPublishAttempt:null,stageReceipt:'已確認上一筆尚未保存；可以重新檢查目前作品後送往舞台。'});try{sessionStorage.removeItem(publicationKey());}catch{}
          }else setV({workPublishAttempt:attempt,stageReceipt:'Host 尚無這次保存回執；可保留同一請求重試送往舞台。'});
        };
        const currentWorldbookWarning=current=>{
          const key=workPreparationKey(current);
          return current.workPublishWarning?.key===key?current.workPublishWarning.warning:current.workPreparation?.key===key?current.workPreparation.worldbookWarning:null;
        };
        const publishWork=async(confirmation=null)=>{
          if(!workPreparationCurrent(state.current))throw new Error('請先完成目前版本的檢查與 AI 語意審閱。');
          const key=workPreparationKey(state.current),warning=currentWorldbookWarning(state.current);
          if(warning&&confirmation!==warning.acknowledgement)return false;
          let attempt=state.current.workPublishAttempt;
          if(!attempt){try{attempt=JSON.parse(sessionStorage.getItem(publicationKey())||'null');}catch{}}
          if(attempt&&attempt.key!==key)throw new Error('先核對上一筆保存結果，再送出變更後的作品。');
          const newAttempt=!attempt;
          const artHash=state.current.workPreparation?.artworkPreview?.hash;attempt??={requestId:'review-'+state.current.workPreparation.review.receiptId+(artHash?'-'+artHash.slice(0,12):''),key};setV({workPublishAttempt:attempt});try{sessionStorage.setItem(publicationKey(),JSON.stringify(attempt));}catch{}
          const result=await sceanRequest({...workRequest('publish'),request_id:attempt.requestId,...artHash?{illustration_manifest_hash:artHash}:{},...confirmation?{worldbook_acknowledgement:confirmation}:{}});
          if(workPreparationKey(state.current)!==key)throw new Error('保存期間內容已變更；請核對保存結果。');
          if(result.artworkChanged){
            setV({workPreparation:{...state.current.workPreparation,artworkPreview:result.artworkPreview},workPublishAttempt:null,stageReceipt:result.message});
            try{sessionStorage.removeItem(publicationKey());}catch{}
            return false;
          }
          if(result.worldbookWarning){
            setV({workPublishWarning:{key,warning:result.worldbookWarning},...(newAttempt?{workPublishAttempt:null}:{})});
            if(newAttempt)try{sessionStorage.removeItem(publicationKey());}catch{}
            return false;
          }
          if(result.receipt?.status!=='committed'||!result.scriptId||!result.scriptHash||result.cardId!==state.current.doc.id||result.revision!==state.current.doc.revision)throw new Error('未取得可核對的固定劇本保存回執；請查詢保存結果。');
          setV({workPublication:{...result,key},workPublishAttempt:null,stageReceipt:'已保存至新劇本，完整 Preset、角色與世界設定已固定；尚未建立演出。'});try{sessionStorage.removeItem(publicationKey());}catch{}
          return true;
        };
        const reviewIssuesPanel=()=>{
          const prep=v.workPreparation;if(!prep||prep.key!==workPreparationKey(v)||isDirty(v))return null;
          const blockers=prep.reviewBlockers??[];
          const issues=prep.review?.verdict==='needs_changes'?(prep.review.issues??[]):[];
          if(!blockers.length&&!issues.length)return null;
          return h('section',{className:'csscean-box csscean-notice','data-formal-review-blockers':true},
            h('p',{role:'alert'},'這個版本還不能正式開演。你仍可先試玩。'),
            blockers.length?h('ul',null,blockers.map(item=>h('li',{key:item.itemID},item.message))):null,
            issues.length?h('ul',{'aria-label':'AI 審閱意見'},issues.map((item,i)=>h('li',{key:i},item))):null);
        };
        const worldbookWarningPanel=(continueToStage=false)=>{
          const warning=currentWorldbookWarning(v);
          if(!warning||workPublicationCurrent(v))return null;
          return h('section',{className:'csscean-box csscean-notice','data-worldbook-publish-warning':true},
            h('p',{role:'alert'},h('strong',null,'世界書相容性警告：'+warning.count+' 則已啟用的條目，開演時會被舞台略過。')),
            h('p',null,'AI 審閱通過不會解除這個警告。可先修改工作卡或附屬世界書，再重新檢查；也可保留目前設定並確認發布。'),
            h('details',null,h('summary',null,'查看受影響的條目'),h('ul',null,warning.entries.map(entry=>h('li',{key:entry.ref},'條目 '+(entry.entryId||entry.ref)+'（'+entry.ref+'）：'+(entry.reason==='unsupported_regex'?'不支援正規表示式':'不支援這種次要關鍵字比對規則')))),warning.count>warning.entries.length?h('p',null,'這裡先顯示 '+warning.entries.length+' 則；完整清單見「機械檢查與審閱回執」。'):null),
            h('button',{type:'button',className:'csscean-button','data-worldbook-publish-confirm':true,disabled:busy||!ready||isDirty(v)||!workPreparationCurrent(v),onClick:()=>guard(()=>run(async()=>{
              if(currentWorldbookWarning(state.current)?.acknowledgement!==warning.acknowledgement)return;
              if(await publishWork(warning.acknowledgement)&&continueToStage)openStage();
            }))},continueToStage?'了解會略過這些條目，仍保存並開演':'了解會略過這些條目，仍送往舞台'));
        };
        const workAction=()=>workPublicationCurrent(state.current)?openStage():workPreparationCurrent(state.current)?run(publishWork):run(prepareWork);
        const workActionLabel=workPublicationCurrent(v)?'進入舞台':workPreparationCurrent(v)?'送往舞台':'檢查並準備';
        // Readiness rail step 2: while a checked version awaits the Agent review, re-read
        // review status quietly (local checks only; never a model call). Bounded: stops on
        // success, pauses with unsaved edits, and gives up after ~2 minutes without activity.
        // R2 書架: every work in this workspace, whichever conversation owns it.
        const [works,setWorks]=React.useState(null),[worksOpen,setWorksOpen]=React.useState(null);
        const loadWorks=React.useCallback(async()=>{try{const value=await controller.sceanControl({mode:'worksIndex'},sequence);if(valid())setWorks({...value,at:Date.now()});}catch(error){if(valid())setWorks(w=>({...(w??{works:[]}),error:error?.message??'讀取書架失敗'}));}},[]);
        React.useEffect(()=>{if(surface!=='home'||controller.phase!=='ready')return;void loadWorks();const id=setInterval(()=>{if(document.visibilityState==='visible')void loadWorks();},15000);return()=>clearInterval(id);},[surface,controller.phase]);
        // R1: the 開演 checklist follows every saved revision (the assistant's edits included) via a
        // read-only readiness check; it records nothing, publishes nothing and calls no model.
        React.useEffect(()=>{
          const doc=v.doc;if(surface!=='studio'||controller.phase!=='ready'||!doc||doc.type!=='card')return;
          const docId=doc.id,revision=doc.revision;let live=true;
          const t=setTimeout(()=>{void controller.sceanControl({mode:'readiness',document_id:docId},sequence).then(value=>{if(live&&valid()&&state.current.doc?.id===docId&&value?.revision===state.current.doc?.revision)setV({readinessPeek:{documentId:docId,revision:value.revision,readiness:value.readiness}});}).catch(()=>{});},400);
          return()=>{live=false;clearTimeout(t);};
        },[surface,controller.phase,v.doc?.id,v.doc?.revision,v.workspaceRefreshTick]);
        // Reload only authoritative receipts for the complete effective snapshot. No preparation,
        // review, publish, launch or model dispatch is performed by a passive refresh.
        const restoreKey=workPreparationKey(v);
        React.useEffect(()=>{
          if(surface!=='studio'||controller.phase!=='ready'||v.doc?.type!=='card'||!v.presetRecord||isDirty(v))return;
          let live=true;
          const timer=setTimeout(async()=>{try{
            const initial=state.current.workPreparation,originalPublication=state.current.workPublication;
            const result=await controller.sceanControl(workRequest('inspectPreparation'),sequence);
            const now=state.current;if(!live||!valid()||restoreKey!==workPreparationKey(now)||isDirty(now)||now.workPreparation!==initial||now.workPublication!==originalPublication)return;
            setV({workPreparation:result.review?{...result,key:restoreKey}:null,workPublication:result.published?{...result.published,key:restoreKey}:null});
          }catch{/* A missing or unavailable receipt never grants launch authority. */}},400);
          return()=>{live=false;clearTimeout(timer);};
        },[surface,controller.phase,restoreKey,v.workspaceRefreshTick]);
        const reviewPoll=React.useRef({tick:-1,attempts:0});
        React.useEffect(()=>{
          if(surface!=='studio')return;
          const id=setInterval(()=>{
            const c=state.current,p=c.workPreparation,poll=reviewPoll.current;
            if(c.launchIntent&&!isDirty(c)&&!c.workReviewAutoBusy&&controller.phase==='ready'){
              // R1: the author asked to launch. Re-check the newest saved version (the assistant may have
              // saved fixes) and finish when that exact version has passed review. Bounded: ~10 minutes.
              const intent=c.launchIntent;if(intent.tries>100){setV({launchIntent:null,launchNote:'等了很久還沒完成審閱，已停止自動開演；準備好後再按一次「準備開演」。'});return;}
              setV({workReviewAutoBusy:true,launchIntent:{...intent,tries:intent.tries+1}});
              void run(async()=>{await refresh({restore:true});await prepareWork();const now=state.current.workPreparation;
                if(state.current.launchIntent&&now?.prepared===true&&now.key===workPreparationKey(state.current)){setV({launchIntent:null,launchNote:'審閱通過，正在保存劇本…'});const published=await publishWork();setV({launchNote:null});if(published)openStage();}
              }).finally(()=>setV({workReviewAutoBusy:false}));return;}
            if(!p||p.prepared===true||p.key!==workPreparationKey(c)||isDirty(c)||c.workReviewAutoBusy||controller.phase!=='ready')return;
            if(poll.tick!==(c.workspaceRefreshTick??0)){poll.tick=c.workspaceRefreshTick??0;poll.attempts=0;}
            if(++poll.attempts>20)return;
            setV({workReviewAutoBusy:true});
            prepareWork().catch(()=>{}).finally(()=>setV({workReviewAutoBusy:false}));
          },6000);
          return()=>clearInterval(id);
        },[surface]);
        React.useEffect(()=>{
          const requested=state.current.workAutoAction;if(!requested||requested.sequence!==sequence||!ready)return;
          setV({workAutoAction:null});
          if(isDirty(state.current)||!rosterHandoffReady(state.current)){notify(new Error('先保存目前編輯並確認角色名冊，再準備作品。'));return;}
          workAction();
        },[v.workAutoAction?.requestId,ready]);
        const startScean=async()=>{
          if(isDirty(state.current))throw new Error('請先儲存目前編輯，再傳送已保存版本。');
          if(!rosterHandoffReady(state.current))throw new Error('角色名冊和保存版本不同；請先比較並確認要用的名冊。');
          const current=state.current,preset=JSON.parse(current.sceanPreset??'{"id":"scean-default","revision":1,"instructions":"以繁體中文進行角色扮演；保留未知狀態。"}');
          const handoffStorageKey='scean.handoff.'+sessionId+'.'+current.doc.id+'.'+current.doc.revision;
          let requestId=current.sceanRequestRevision===current.doc.revision?current.sceanRequestId:null;if(!requestId){try{requestId=sessionStorage.getItem(handoffStorageKey);}catch{}requestId??=crypto.randomUUID();try{sessionStorage.setItem(handoffStorageKey,requestId);}catch{}setV({sceanRequestId:requestId,sceanRequestRevision:current.doc.revision});}
          const result=await sceanRequest({mode:'start',request_id:requestId,document_id:current.doc.id,expected_revision:current.doc.revision,preset,
            ...(current.sceanWorldbook?{worldbook_document_id:current.sceanWorldbook,worldbook_revision:Number(current.sceanWorldbookRevision)}:{}),
            characters:parseSceanRoster(current.sceanCharacters),characters_revision:current.sceanCharactersRevision,...current.directArtPreview?{illustration_manifest_hash:current.directArtPreview.hash}:{}});
          if(result.artworkChanged){setV({directArtPreview:result.artworkPreview,stageReceipt:result.message});return;}
          if(!valid()||state.current.doc?.id!==current.doc.id||state.current.doc?.revision!==current.doc.revision)return;
          if(!result.runId&&!(result.openingRequired===true&&typeof result.openingOfferId==='string'))throw new Error('未收到可核對的舞臺交接回執。請至舞臺查看後再試。');
          setV({sceanRun:result.runId?result:null,sceanPending:result.openingRequired?{offerId:result.openingOfferId,sequence,generation:controller.claim?.agent_generation}:null,sceanOpeningPending:result.openingRequired===true,sceanInspector:null,stageReceipt:result.runId?'舞臺回報新局，請核對遊玩詳情。':'開局設定待確認；尚未建立新局。'});
          window.dispatchEvent(new CustomEvent('scean:open',{detail:{runId:result.runId,authoringSessionId:sessionId,documentId:current.doc.id}}));ctx.layout.selectPanel('local-scean');
        };
        function parseSceanRoster(value){
          if(!value?.trim())throw new Error('SCEAN_ROSTER_REQUIRED：請設定名冊，至少一位角色的穩定 ID、名稱與專屬背景。');
          const parsed=JSON.parse(value),rows=Array.isArray(parsed)?parsed:parsed?.characters;
          if(!Array.isArray(rows)||!rows.length||rows.length>100)throw new Error('SCEAN_ROSTER_REQUIRED：名冊需要 1–100 位已識別角色。');
          const ids=new Set();for(const actor of rows){
            if(!actor||typeof actor.id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(actor.id)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9]|constructor|prototype)$/i.test(actor.id)||typeof actor.name!=='string'||!actor.name.trim()||actor.name.length>500||typeof actor.description!=='string'||!actor.description.trim()||actor.description.length>100000||ids.has(actor.id))throw new Error('SCEAN_CHARACTERS：角色需要合法且不重複的 ID、名稱與專屬背景；同名角色用不同 ID 辨識。');
            ids.add(actor.id);
          }return rows;
        }
        let rosterRows=[],rosterIssue='';try{rosterRows=parseSceanRoster(v.sceanCharacters);}catch(e){rosterIssue=e.message;}
        let actorDraft=[];try{const parsed=JSON.parse(v.sceanCharacters||'[]'),rows=Array.isArray(parsed)?parsed:parsed?.characters;actorDraft=Array.isArray(rows)?rows.slice(0,100).map(actor=>actor&&typeof actor==='object'&&!Array.isArray(actor)?actor:{id:'',name:'',description:''}):[];}catch{}
        const editActor=(index,key,value)=>setV({sceanCharacters:json(editRosterActor(actorDraft,index,key,value))});
        const seatNames={director:'Director',writer:'Writer',character:'該角色演員'};
        const allSeats=Object.keys(seatNames);
        const readCognition=async()=>{
          const {doc}=state.current;
          const result=await call('character_cognition',{action:'read',document_id:doc.id,expected_revision:doc.revision});
          const draft=result.seeds??{version:1,characters:[]};
          setV({cognitionDraft:draft,cognitionBase:draft,cognitionRevision:result.revision,cognitionActor:null,cognitionReceipt:null});
        };
        const saveCognition=async()=>{
          const current=state.current,{doc,cognitionDraft}=current;
          if(!cognitionDraft||current.cognitionRevision!==doc?.revision)throw new Error('工作卡已有新修訂；草稿尚未保存。請先核對並重讀。');
          const characters=parseSceanRoster(current.sceanCharacters);
          const seeds={...cognitionDraft,characters:characters.map(actor=>cognitionDraft.characters.find(x=>x.characterId===actor.id)??{characterId:actor.id,identity:actor.name,selfDescription:'',entries:[]})};
          if(cognitionDraft.characters.some(seed=>!characters.some(actor=>actor.id===seed.characterId)))throw new Error('有未對應名冊的舊認知。先核對角色 ID，或明確移除未對應的草稿；不會自動遺失資料。');
          const result=await call('character_cognition',{action:'save',document_id:doc.id,expected_revision:doc.revision,seeds,...rosterDraftDirty(current)?{characters}:{}});
          setV({cognitionDraft:seeds,cognitionBase:seeds,cognitionRevision:result.revision,cognitionReceipt:result.revision});
          await read(doc.id,{select:false,route:state.current.route});
        };
        const currentEditor=v.cognitionDraft;
        const chosenCognitionActor=rosterRows.find(a=>a.id===v.cognitionActor)??rosterRows[0];
        const currentSeed=chosenCognitionActor&&currentEditor?(currentEditor.characters.find(x=>x.characterId===chosenCognitionActor.id)??{characterId:chosenCognitionActor.id,identity:chosenCognitionActor.name,selfDescription:'',entries:[]}):null;
        const changeSeed=fn=>setV(previous=>{
          if(!currentSeed||!previous.cognitionDraft)return {};
          const source=previous.cognitionDraft.characters.find(x=>x.characterId===currentSeed.characterId)??currentSeed;
          return {cognitionDraft:{...previous.cognitionDraft,characters:[...previous.cognitionDraft.characters.filter(x=>x.characterId!==currentSeed.characterId),fn(source)]}};
        });
        const editSeed=(key,value)=>changeSeed(s=>({...s,[key]:value}));
        const editCurrent=(key,value)=>changeSeed(s=>({...s,currentCognition:{...s.currentCognition,[key]:value}}));
        const fieldCog=(label,value,onChange,{multiline=true,key=label,placeholder='',id}={})=>h('label',{key},label,h(multiline?'textarea':'input',{'data-cognition-field':id??key,value:value??'',placeholder,onChange:e=>onChange(e.target.value)}));
        const cogButton=(label,fn,disabled=false,props={})=>h('button',{type:'button',className:'csscean-button',onClick:fn,disabled:busy||disabled,...props},label);
        const audienceSelect=(value,change,label='幕後可讀職位')=>h('fieldset',null,h('legend',null,label),...allSeats.map(seat=>h('label',{key:seat},h('input',{type:'checkbox',checked:value.includes(seat),onChange:e=>change(e.target.checked?[...value,seat]:value.filter(s=>s!==seat))}),seatNames[seat])));
        const sharedRows=(type,label,placeholder)=>{
          const rows=currentSeed.currentCognition?.[type]??[];
          const change=(index,patch)=>editCurrent(type,rows.map((r,i)=>i===index?{...r,...patch}:r));
          return h('details',{'data-current-cognition-group':type},h('summary',null,label+'（'+rows.length+'）'),
            ...rows.map((row,i)=>h('div',{key:i,className:'csscean-actor'},
              fieldCog('穩定識別鍵',row.key,value=>change(i,{key:value}),{multiline:false,placeholder,id:type+'-key-'+i}),
              fieldCog('顯示名稱',row.label,value=>change(i,{label:value}),{multiline:false,id:type+'-label-'+i}),
              fieldCog('目前看法',row.text,value=>change(i,{text:value}),{id:type+'-text-'+i}),
              audienceSelect(row.audience??allSeats,value=>change(i,{audience:value})),
              cogButton('移除這筆初始資料',()=>editCurrent(type,rows.filter((_,j)=>j!==i))))),
            cogButton('新增'+label,()=>editCurrent(type,[...rows,{key:'',label:'',text:''}])));
        };
        const cogHistory=()=>{
          const entries=currentSeed?.entries??[];
          const change=(i,patch)=>editSeed('entries',entries.map((x,j)=>j===i?{...x,...patch}:x));
          return h('details',null,h('summary',null,'初始經歷與本人私人記錄（'+entries.length+'）'),
            h('p',{className:'csscean-muted'},'這些歷史資料不會整批提供給 Director、Writer 或玩家。不要把需要硬隔離的真相放這裡。'),
            ...entries.map((row,i)=>h('div',{key:i,className:'csscean-actor'},
              h('label',null,'種類',h('select',{value:row.kind,onChange:e=>change(i,{kind:e.target.value})},...Object.entries({experience:'經歷',knowledge:'知識',secret:'舊式秘密類型',relationship:'關係',impression:'歷史印象',belief:'信念',uncertainty:'未確認'}).map(([value,label])=>h('option',{key:value,value},label)))),
              fieldCog('記錄內容',row.text,text=>change(i,{text})),
              cogButton('移除記錄',()=>editSeed('entries',entries.filter((_,j)=>j!==i))))),
            cogButton('新增初始經歷',()=>editSeed('entries',[...entries,{kind:'experience',text:''}])));
        };
        const cogIsolation=()=>{
          const blocks=currentSeed?.isolatedBlocks??[];
          const change=(i,patch)=>editSeed('isolatedBlocks',blocks.map((x,j)=>j===i?{...x,...patch}:x));
          return h('details',{'data-cognition-isolated':true},h('summary',null,'明示隔離區（'+blocks.length+'）'),
            h('p',{className:'csscean-muted'},'受眾限制的是各 Agent 對原始資料的直接存取，不能保證阻止自然語言轉述。請勿把必須隔離的原文同時寫入開放的名冊、世界書、卡片或開場。'),
            h('p',null,'只寫在這裡；不要把同一段放進作者設定、公開介紹、世界書或歷史記錄。勾選可讀的席位，不等於准許角色知情或玩家得知。'),
            ...blocks.map((row,i)=>h('div',{key:i,className:'csscean-actor'},
              fieldCog('區塊 ID',row.id,id=>change(i,{id}),{multiline:false}),
              fieldCog('隔離內容',row.text,text=>change(i,{text})),
              audienceSelect(row.audience,value=>change(i,{audience:value})),
              cogButton('移除隔離區塊',()=>editSeed('isolatedBlocks',blocks.filter((_,j)=>j!==i))))),
            cogButton('新增隔離區塊',()=>editSeed('isolatedBlocks',[...blocks,{id:'',text:'',audience:['director']}])));
        };
        const cogPreview=()=>h('details',null,h('summary',null,'初始資料的可讀範圍預覽'),
          h('p',null,'不是實際派送收據；正式演出仍依固定快照、正在使用的角色與權限驗證。'),
          ...allSeats.map(seat=>h('div',{key:seat,'data-cognition-audience-preview':seat},
            h('strong',null,seatNames[seat]),h('p',null,'完整作者設定（含本人視角以外的演出理解）與「我是誰」可作幕後用，不是劇情揭露。'),
            ...['social','world'].map(group=>h('div',{key:group},(group==='social'?'當前人際：':'當前世界：')+
              ((currentSeed.currentCognition?.[group]??[]).filter(row=>(row.audience??allSeats).includes(seat)).map(x=>x.label||x.key).join('、')||'無'))),
            h('p',null,'持續意圖：'+(currentSeed.currentCognition?.intentions&&(currentSeed.currentCognition.intentionsAudience??allSeats).includes(seat)?'可讀':'未填或不授權')),
            h('p',null,'明示隔離區：'+(currentSeed.isolatedBlocks?.filter(x=>x.audience.includes(seat)).map(x=>x.id).filter(Boolean).join('、')||'無')))),
          h('strong',null,'玩家公開介紹'),h('p',null,chosenCognitionActor.publicDescription||'未設定；不以完整作者設定代替。'));
        const cognitionPanel=h('details',{'data-scean-character-cognition':true},h('summary',null,'人物與初始認知（作者檢視）'),
          h('p',null,'作者設定、角色知道的事、幕後工作人員可讀的資料，以及玩家公開介紹，各自有不同用途。'),
          cogButton('讀取該修訂已保存資料',()=>guard(()=>run(readCognition)),!ready),
          currentEditor&&currentSeed?h('div',null,
            h('label',null,'角色',h('select',{value:chosenCognitionActor.id,onChange:e=>setV({cognitionActor:e.target.value})},...rosterRows.map(a=>h('option',{key:a.id,value:a.id},a.name+' · '+a.id)))),
            v.cognitionRevision!==v.doc?.revision?h('p',{role:'alert'},'工作卡已有其他修訂，這份草稿尚未保存。請先核對後重新載入。'):null,
            fieldCog('角色身分（初始認知）',currentSeed.identity,value=>editSeed('identity',value),{multiline:false}),
            fieldCog('我是誰：本人理解與演員所見可分段共存',currentSeed.selfDescription,value=>editSeed('selfDescription',value)),
            !currentEditor.performanceVersion?h('div',{className:'csscean-notice'},
              h('p',null,'尚未使用新版幕後人物資料。請先逐一核對名冊、關係及「我是誰」，將需要限制的段落移出原欄後，才啟用並保存。這會讓 Director 和 Writer 可讀完整授權的人物輪廓；不作用於已開演的團。'),
              cogButton('啟用新版幕後人物設定',()=>confirm('啟用後，Director 與 Writer 可讀本劇本所有角色的完整授權名冊和「我是誰」。請先核對所有角色，再另行保存；一般玩家看不到這些資料。',()=>setV(before=>({cognitionDraft:{...before.cognitionDraft,performanceVersion:1}}))),!ready)):null,
            currentEditor.performanceVersion===1?h(React.Fragment,null,
              sharedRows('social','人際認知','actor:角色ID、group:勢力ID、local:本地ID'),
              sharedRows('world','世界認知','topic:主題ID 或 local:本地ID'),
              fieldCog('持續意圖（選填）',currentSeed.currentCognition?.intentions,value=>editCurrent('intentions',value.trim()?value:null)),
              currentSeed.currentCognition?.intentions?audienceSelect(currentSeed.currentCognition.intentionsAudience??allSeats,value=>editCurrent('intentionsAudience',value),'持續意圖的幕後讀取權'):null,
              cogIsolation(),cogPreview()):null,
            cogHistory(),
            ...currentEditor.characters.filter(s=>!rosterRows.some(actor=>actor.id===s.characterId)).map(s=>cogButton('明確移除未對應角色：'+s.characterId,()=>confirm('移除這個不在名冊中的角色初始資料？此舉只影響新工作卡修訂。',()=>setV(before=>({cognitionDraft:{...before.cognitionDraft,characters:before.cognitionDraft.characters.filter(row=>row.characterId!==s.characterId)}}))),false,{key:s.characterId})),
            cogButton('保存名冊與初始人物認知',()=>run(saveCognition),!ready||v.cognitionRevision!==v.doc?.revision||!!v.sceanRosterConflict||(controller.authoringScope??capabilities.authoring_scope)?.mode!=='full',{'data-cognition-save':true}),
            v.cognitionReceipt!==null&&v.cognitionReceipt!==undefined?h('p',{role:'status'},'保存完成 · r'+v.cognitionReceipt):null)
          :currentEditor?h('p',null,'先設定至少一位角色的有效名冊。'):null);

        // Diagnostic reads need a live human page, not an editable working card.
        // Saving still uses ready/selectionStale and the existing revision guards.
        const diagnosisReady=controller.phase==='ready',diagnosticRequest=async request=>controller.sceanControl(request,sequence);
        const diagnosisPanel=h('section',{className:'csscean-box csscean-view','data-view':'diagnosis','aria-busy':diagnosisBusy},sectionTitle('和 AI 一起檢查遊玩問題','overview'),
          h('p',null,'選擇要檢查的一局，授權後回到對話描述問題。AI 會按需查閱證據，再和你討論修改方向。'),
          h('button',{className:'csscean-button',disabled:diagnosisBusy||!diagnosisReady,onClick:()=>runDiagnosis(async()=>setV({diagnosisChoosing:true,diagnosisRuns:await diagnosticRequest({mode:'diagnosis_list'})}))},'選擇遊玩紀錄'),
          ...(v.diagnosisChoosing?v.diagnosisRuns?.items??[]:[]).map((item,index)=>h('button',{key:item.runId,className:'csscean-button csscean-tile','data-diagnosis-run':item.runId,'aria-pressed':v.diagnosisRun===item.runId,disabled:diagnosisBusy,onClick:()=>setV({diagnosisRun:item.runId})},h('strong',null,item.title),h('span',null,'第 '+(v.diagnosisRuns.offset+index+1)+' 局 · '+item.turnCount+' 回合 · '+String(item.createdAt??'').slice(0,19)))),
          v.diagnosisChoosing&&v.diagnosisRuns?.nextOffset!==null&&v.diagnosisRuns?.nextOffset!==undefined?h('button',{className:'csscean-button',disabled:diagnosisBusy,onClick:()=>runDiagnosis(async()=>setV({diagnosisRuns:await diagnosticRequest({mode:'diagnosis_list',offset:v.diagnosisRuns.nextOffset})}))},'下一頁遊玩紀錄'):null,
          v.diagnosisRun?h('p',null,'已選擇一局；可展開下方細節核對。'):null,
          h('details',{'data-details':'diagnosis-permission'},h('summary',null,'讀取範圍與授權'),h('p',null,'僅限這局、所選回合與目前對話；直到你停止授權，或對象／對話失效。舊 Snapshot 保持固定，授權不包含修改卡片。'),
            h('label',null,'起始回合',h('input',{type:'number',min:1,value:v.diagnosisFrom??1,onChange:e=>setV({diagnosisFrom:Number(e.target.value)})})),
            h('label',null,'結束回合（留空為本局目前最後一回合）',h('input',{type:'number',min:1,value:v.diagnosisTo??'',onChange:e=>setV({diagnosisTo:e.target.value})})),
            ...[['story','遊玩正文'],['snapshot','這局使用的卡片、世界書及設定'],['runtime','已遮蔽私人內容的 Runtime 紀錄']].map(([key,label])=>h('label',{key},h('input',{type:'checkbox',checked:(v.diagnosisRanges??['story','snapshot','runtime']).includes(key),onChange:e=>setV({diagnosisRanges:e.target.checked?[...(v.diagnosisRanges??['story','snapshot','runtime']),key]:(v.diagnosisRanges??['story','snapshot','runtime']).filter(x=>x!==key)})}),label)),
            h('label',null,h('input',{type:'checkbox',checked:v.diagnosisPrivate??false,onChange:e=>setV({diagnosisPrivate:e.target.checked})}),'另外允許 AI 讀取這些回合的私人角色上下文（可能含劇透）'),
            h('code',{className:'csscean-path'},v.diagnosisRun??'')),
          editorBusy&&diagnosisReady?h('p',{'data-diagnosis-editor-loading':true,role:'status'},'工作卡仍在讀取；可以先允許 AI 檢查已選這局。'):null,
          h('div',{className:'csscean-row'},h('button',{className:'csscean-button csscean-primary','data-diagnosis-grant':true,disabled:diagnosisBusy||!diagnosisReady||!v.diagnosisRun,onClick:()=>runDiagnosis(async()=>{const ranges=v.diagnosisRanges??['story','snapshot','runtime'];const diagnosis=await diagnosticRequest({mode:'diagnosis_grant',runId:v.diagnosisRun,fromTurn:v.diagnosisFrom??1,...v.diagnosisTo?{toTurn:Number(v.diagnosisTo)}:{},ranges:v.diagnosisPrivate?[...ranges,'private_context']:ranges,...v.diagnosisPrivate?{acknowledgement:'allow-agent-private-context-for-this-run'}:{}});setV({diagnosis,diagnosisChoosing:false});})},diagnosisBusy?'正在處理…':'允許檢查這局'),
          v.diagnosis?h('button',{className:'csscean-button','data-diagnosis-revoke':true,disabled:diagnosisBusy||!diagnosisReady,onClick:()=>runDiagnosis(async()=>{await diagnosticRequest({mode:'diagnosis_revoke'});setV({diagnosis:null});})},'停止這次授權'):null),
          v.diagnosis?h('div',{'data-diagnosis-active':true},h('p',{role:'status'},'已允許檢查這局；你可隨時停止授權。回到對話告訴 AI 哪裡不符合預期。'),
            v.diagnosis.editTarget?.revisionDiffers?h('p',{className:'csscean-notice'},'這局使用較早保存內容；修正會以目前工作卡為基底，AI 必須先比較差異。'):null,
            !v.diagnosis.editTarget?.editable?h('p',{role:'alert'},'目前只能診斷。原始工作卡缺失、身份無法核對，或選中了其他工作卡；不會以同名卡替代。'):null,
            !cardBound&&v.diagnosis.editTarget?.status==='target_mismatch'?h('button',{className:'csscean-button',disabled:busy,onClick:()=>run(async()=>{await read(v.diagnosis.context.cardId,{route:'diagnosis'});setV({diagnosis:await diagnosticRequest({mode:'diagnosis_status'})});})},'選取這局的原始工作卡'):null,
            !cardBound&&v.diagnosis.context.source?.worldbook?.kind==='saved_document'?h('button',{className:'csscean-button',disabled:busy,onClick:()=>run(async()=>{await read(v.diagnosis.context.source.worldbook.id,{route:'diagnosis'});setV({diagnosis:await diagnosticRequest({mode:'diagnosis_status'})});})},'修改這局使用的獨立世界書'):null,
            !cardBound&&v.doc?.type==='worldbook'?h('button',{className:'csscean-button',onClick:()=>run(async()=>{setV({sceanWorldbook:v.doc.id,sceanWorldbookRevision:v.doc.revision});await read(v.diagnosis.context.cardId,{route:'stage'});})},'回到工作卡，用新版開局'):null,
            h('div',{className:'csscean-row'},h('button',{className:'csscean-button',onClick:()=>ctx.layout.selectPanel(null)},'回到對話討論'),v.doc?.type==='card'&&v.diagnosis.editTarget?.editable?h('button',{className:'csscean-button csscean-primary','data-diagnosis-retest':true,disabled:busy||controller.phase!=='ready',onClick:()=>guard(()=>run(()=>read(v.diagnosis.context.cardId,{route:'stage'})))},'用新版本開局'):null,h('button',{className:'csscean-button','data-diagnosis-status':true,disabled:diagnosisBusy||!diagnosisReady,onClick:()=>runDiagnosis(async()=>setV({diagnosis:await diagnosticRequest({mode:'diagnosis_status'})}))},'查看 AI 提議的修改方向')),
            v.diagnosis.proposal?h('div',{className:'csscean-notice'},h('p',null,v.diagnosis.proposal.direction),h('button',{className:'csscean-button csscean-primary','data-diagnosis-consent':true,disabled:diagnosisBusy||!diagnosisReady||!v.diagnosis.editTarget?.editable,onClick:()=>runDiagnosis(async()=>{await diagnosticRequest({mode:'diagnosis_consent',expected_revision:v.diagnosis.editTarget.target.revision});setV({diagnosis:await diagnosticRequest({mode:'diagnosis_status'})});})},'同意這個修改方向，讓 AI 修改工作卡')):null,
            v.diagnosis.approval?h('p',{role:'status'},'已同意修改方向；回到對話請 AI 完成保存。保存後使用「用新版本開局」。'):null,
            h('details',null,h('summary',null,'進階來源與版本'),h('pre',null,json(v.diagnosis)))):null);
        const architectForm=v.architectDraft;
        const updateArchitect=(key,value)=>setV(previous=>({architectDraft:{...previous.architectDraft,[key]:value}}));
        const architectText=(name,label,help,rows)=>h('label',{style:{display:'grid',gap:'4px',marginBottom:'12px'}},label,
          help?h('small',{className:'csscean-muted'},help):null,h('textarea',{'data-architect-field':name,rows,value:architectForm[name],onChange:e=>updateArchitect(name,e.target.value)}));
        const architectPanel=v.doc?h('section',{className:'csscean-box','data-studio-architect':true},h(ScopeControl,{sequence}),
          architectForm?h(React.Fragment,null,
            h('p',null,'工作卡 r'+v.architectRevision+' · '+(v.doc.architect?.enabled?'已啟用':'尚未啟用')),
            h('label',null,h('input',{type:'checkbox','data-architect-enabled':true,checked:architectForm.enabled,onChange:e=>updateArchitect('enabled',e.target.checked)}),' 啟用故事架構師'),
            architectText('commission','創作委託','描述你想在這個世界獲得的體驗。',3),
            architectText('locks','鎖定要求','每行一項，由你決定可變動的邊界。',3),
            architectText('brief','創作綱領','Director 每輪閱讀完整的有效版本。',5),
            h('label',null,'綱領字數上限',h('input',{type:'number',min:1,max:16000,'data-architect-field':'briefLimit',value:architectForm.briefLimit,onChange:e=>updateArchitect('briefLimit',e.target.value)})),
            h('details',null,h('summary',null,'幕後設定與預演'),architectText('records','作者條目 JSON','每項使用 id、kind、title、text。角色私料需填 characterId，假想預演以 note 保存。',8),
              architectText('conditionGroups','互斥世界現況 JSON','填入綁定的世界書條目及其型別條件。',6)),
            h('button',{type:'button',className:'csscean-button csscean-primary','data-architect-save':true,disabled:busy||!ready||(controller.authoringScope??capabilities.authoring_scope)?.mode!=='full',onClick:()=>run(saveArchitect)},'保存作者工作區')):null,
          h('button',{type:'button',className:'csscean-button','data-architect-reload':true,disabled:busy||!ready,onClick:()=>guard(()=>run(async()=>{const current=state.current;await read(current.doc.id,{select:false,route:current.route});await readArchitect();}))},'讀取已保存作者工作區')):null;
        const artworkBytes=async file=>{
          if(file.size>16*1024*1024)throw new Error('參考圖上限 16 MiB。');
          const bytes=new Uint8Array(await file.arrayBuffer()),chunks=[];
          for(let i=0;i<bytes.length;i+=0x8000)chunks.push(String.fromCharCode(...bytes.subarray(i,i+0x8000)));
          return btoa(chunks.join(''));
        };
        const artworkKey=v.doc?.id+':'+v.doc?.revision;
        const art=v.artEditor?.key===artworkKey?v.artEditor:null;
        const artRequest=(mode,args={})=>sceanRequest({mode:'art_'+mode,args:{document_id:state.current.doc.id,expected_revision:state.current.doc.revision,...args}});
        const loadArt=async()=>{
          const doc=state.current.doc,key=doc.id+':'+doc.revision;
          const info=await artRequest('list');
          if(state.current.doc.id+':'+state.current.doc.revision!==key)return;
          const previous=state.current.artEditor?.key===key?state.current.artEditor:{};
          setV({artEditor:{...previous,key,info,style:info.style??'',subjectId:previous.subjectId??info.subjects[0]?.id??'player',appearanceId:previous.appearanceId??'public'}});
        };
        const artChange=async change=>{
          await change();
          setV({workPublication:null,workPublishWarning:null});
          await loadArt();
        };
        const artworkPanel=v.doc?h('details',{'data-studio-artwork':true,className:'csscean-box'},
          h('summary',null,'作品參考圖庫'),
          h('p',null,'製卡參考圖和舞台的配圖模式互不影響。未勾選發布的素材僅供製卡使用。'),
          h('button',{type:'button',className:'csscean-button',disabled:busy||!ready,onClick:()=>run(loadArt)},'讀取參考圖庫'),
          art?(()=>{
            const edit=patch=>setV({artEditor:{...art,...patch}});
            const target={subjectId:art.subjectId,appearanceId:art.appearanceId,publicLabel:art.publicLabel};
            const active=art.info.bindings.find(item=>item.subjectId===target.subjectId&&item.appearanceId===target.appearanceId);
            const canWrite=(controller.authoringScope??capabilities.authoring_scope)?.mode==='full';
            const form=action=>event=>{event.preventDefault();run(()=>action(event.currentTarget));};
            const asset=art.preview;
            return h('div',{style:{minWidth:0,display:'grid',gap:8}},
              h('form',{onSubmit:form(()=>artChange(()=>artRequest('style',{style:art.style})))},
                h('label',null,'作品美術風格',h('textarea',{rows:3,style:{minHeight:90},maxLength:2000,value:art.style,onChange:e=>edit({style:e.target.value})})),
                h('button',{type:'submit',className:'csscean-button',disabled:busy||!canWrite},'保存風格')),
              h('label',null,'人物',h('select',{value:art.subjectId,onChange:e=>edit({subjectId:e.target.value,preview:null,publicLabel:undefined})},
                ...art.info.subjects.map(person=>h('option',{key:person.id,value:person.id},person.name)))),
              h('label',null,'外觀識別',h('input',{value:art.appearanceId,maxLength:128,onChange:e=>edit({appearanceId:e.target.value,preview:null,publicLabel:undefined})})),
              h('label',null,'發布用的公開稱呼（不能填秘密姓名或本名）',h('input',{value:art.publicLabel??active?.publicLabel??'',maxLength:120,onChange:e=>edit({publicLabel:e.target.value})})),
              h('p',{role:'status'},active?active.visibility==='public'?'已有參考圖，發布時可帶入。':'已有作者專用參考圖，不隨作品發布。':'此人物外觀尚未指定參考圖。'),
              active?h('div',{className:'csscean-row'},
                h('button',{type:'button',className:'csscean-button',disabled:busy,onClick:()=>run(async()=>{const result=await artRequest('preview',{assetId:active.assetId});edit({preview:result});})},'預覽圖片'),
                art.info.visionProvider?h('button',{type:'button',className:'csscean-button',disabled:busy||!canWrite,onClick:()=>run(async()=>{await artRequest('vision_grant',{assetId:active.assetId,provider:art.info.visionProvider});edit({batch:'已單次授權圖片送至 '+art.info.visionProvider+'，可請模型查看。'});})},'單次允許 '+art.info.visionProvider+' 查看圖片'):null,
                h('button',{type:'button',className:'csscean-button',disabled:busy||!canWrite,onClick:()=>run(()=>artChange(()=>artRequest('assign',{...target,assetId:active.assetId,expectedAssetId:active.assetId,visibility:active.visibility==='public'?'author':'public'})))},active.visibility==='public'?'改為作者專用':'允許隨作品發布'),
                h('button',{type:'button',className:'csscean-button',disabled:busy||!canWrite,onClick:()=>run(()=>artChange(()=>artRequest('unlink',{...target,expectedAssetId:active.assetId})))},'解除這個外觀的綁定')):null,
              asset?h('img',{src:'data:'+asset.mime+';base64,'+asset.image_base64,alt:'所選外觀的參考圖',style:{display:'block',width:'min(100%, 28rem)',height:'auto'},loading:'lazy'}):null,
              h('form',{onSubmit:event=>{
                event.preventDefault();const fields=new FormData(event.currentTarget),file=fields.get('portrait');
                if(!file?.size)return;
                run(()=>artChange(async()=>artRequest('import',{...target,image_base64:await artworkBytes(file),expectedAssetId:active?.assetId??null,visibility:fields.has('publish')?'public':'author'})));
              }},
              h('label',null,'使用既有圖片',h('input',{type:'file',name:'portrait',accept:'image/png,.png',required:true})),
              h('label',null,h('input',{type:'checkbox',name:'publish'}),'可隨作品發布（請確認不會透露隱藏外觀）'),
              h('button',{type:'submit',className:'csscean-button',disabled:busy||!canWrite},active?'匯入並替換':'匯入並綁定')),
              h('details',null,h('summary',null,'授權這一批參考圖'),
                h('form',{onSubmit:event=>{
                  event.preventDefault();const values=new FormData(event.currentTarget);
                  const targets=values.getAll('subject').map(subjectId=>({subjectId,appearanceId:'public',edit:values.has('redraw'),visibility:values.has('publish')?'public':'author'}));
                  run(async()=>{const result=await artRequest('grant',{targets,maxMicros:Math.floor(Number(values.get('budget'))*1000000)});edit({batch:'這批已授權 '+result.count+' 位人物。回到創作對話請製卡模型執行；不必逐張確認。'});});
                }},
                  h('p',null,'只允許清單中的人物，各一張。勾選重畫會將既有參考圖傳給 OpenAI；不授權其他視覺模型看圖。'),
                  ...art.info.subjects.map(person=>h('label',{key:person.id,style:{display:'block'}},h('input',{type:'checkbox',name:'subject',value:person.id}),person.name)),
                  h('label',null,h('input',{type:'checkbox',name:'redraw'}),'以各自的既有圖重畫'),
                  h('label',null,h('input',{type:'checkbox',name:'publish'}),'可隨作品發布'),
                  h('label',null,'本批最高費用（美元）',h('input',{type:'number',name:'budget',min:0,step:'0.000001',required:true})),
                  h('button',{type:'submit',className:'csscean-button',disabled:busy||!canWrite},'授權這一批')),
                art.batch?h('p',{role:'status'},art.batch):null),
              h('details',null,h('summary',null,'未綁定素材'),
                ...(art.info.assets??[]).filter(entry=>!art.info.bindings.some(binding=>binding.assetId===entry.id)).map(entry=>h('div',{key:entry.id,className:'csscean-row'},
                  h('span',null,entry.width+' × '+entry.height+' · '+entry.id.slice(0,8)),
                  h('button',{type:'button',className:'csscean-button',disabled:busy,onClick:()=>run(async()=>{const result=await artRequest('preview',{assetId:entry.id});edit({preview:result});})},'預覽'),
                  h('button',{type:'button',className:'csscean-button',disabled:busy||!canWrite,onClick:()=>run(()=>artChange(()=>artRequest('assign',{...target,assetId:entry.id,visibility:'author',expectedAssetId:active?.assetId??null})))},'綁定至選取外觀'),
                  h('button',{type:'button',className:'csscean-button',disabled:busy||!canWrite,onClick:()=>{if(window.confirm('封存這份未綁定素材？已發布版本中的引用不會移除。'))run(()=>artChange(()=>artRequest('archive',{assetId:entry.id})));}},'封存')))),
              h('details',null,h('summary',null,'素材包匯入與匯出'),
                h('button',{type:'button',className:'csscean-button',disabled:busy||!canWrite,onClick:()=>run(async()=>{
                  const result=await artRequest('bundle_export'),url=URL.createObjectURL(new Blob([JSON.stringify(result.bundle)],{type:'application/json'}));
                  const a=document.createElement('a');a.href=url;a.download='scean-reference-art.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
                })},'下載作品可發布的素材包'),
                h('form',{onSubmit:event=>{
                  event.preventDefault();const file=new FormData(event.currentTarget).get('bundle');
                  if(!file?.size)return;
                  run(()=>artChange(async()=>{if(file.size>24*1024*1024)throw new Error('素材包超過 24 MiB。');return artRequest('bundle_import',{bundle:JSON.parse(await file.text())});}));
                }},
                  h('input',{type:'file',name:'bundle',accept:'application/json,.json',required:true}),
                  h('button',{type:'submit',className:'csscean-button',disabled:busy||!canWrite},'匯入素材包（確認作品的人物 ID 相同）'))));
          })():null):null;

        const sceanPanel=v.doc?h('section',{className:'csscean-box csscean-view','data-view':'stage','data-scean-integration':'saved-snapshot'},sectionTitle('準備作品','overview'),
          h('p',null,'目前對話選取：'+(v.doc.card.data.name||'工作卡')+' · 已保存 r'+v.doc.revision+'。送往舞台會保存新劇本；既有劇本與演出保持固定版本。'),
          h('button',{className:'csscean-button csscean-primary','data-stage-confirm':true,disabled:busy||!ready||isDirty(v)||!!rosterIssue||!rosterHandoffReady(v)||!v.presetRecord||!!v.presetConflict||!!v.presetAttempt,onClick:workAction},workActionLabel),
          artworkPanel,
          reviewIssuesPanel(),
          worldbookWarningPanel(),
          v.workPreparation?h('div',{'data-work-review':v.workPreparation.key===workPreparationKey(v)?v.workPreparation.review?.status:'stale'},h('p',null,v.workPreparation.key!==workPreparationKey(v)?'內容已變更；舊檢查不能交付這個版本。':v.workPreparation.prepared?'語意審閱已記錄；仍未驗證真實遊玩或模型品質。':v.workPreparation.review?.verdict==='needs_changes'?'AI 審閱指出待修改事項。':'AI 語意審閱未完成，請回到目前對話繼續。'),v.workPreparation.review?.summary?h('p',null,v.workPreparation.review.summary):null,h('details',null,h('summary',null,'機械檢查與審閱回執'),h('pre',null,json(v.workPreparation)))):h('p',{'data-work-review':'not_started'},'尚未檢查。機械檢查不等於 AI 語意審閱。'),
          h('div',{className:'csscean-row'},h('button',{className:'csscean-button',disabled:busy||!ready,onClick:()=>ctx.layout.selectPanel(null)},'回到創作對話'),h('button',{className:'csscean-button',disabled:busy||!ready,onClick:()=>run(prepareWork)},'更新檢查與審閱狀態'),h('button',{'data-work-recover':true,className:'csscean-button',disabled:busy||!ready,onClick:()=>run(recoverPublication)},'核對保存結果')),
          v.workPublication?h('details',{'data-work-publication':true},h('summary',null,'固定劇本保存回執'),h('p',null,'r'+v.workPublication.revision+' · '+v.workPublication.scriptId),h('p',null,v.workPublication.key===workPreparationKey(v)?'此劇本使用目前準備內容。':'工作內容已變更；舊劇本仍可在舞台另開演出。'),h('button',{className:'csscean-button',disabled:busy,onClick:openStage},'前往舞台查看已保存劇本'),h('pre',null,json(v.workPublication.receipt))):null,
          v.sceanRosterConflict?h('div',{className:'csscean-notice','data-roster-conflict':true,role:'status'},h('p',null,'工作卡已有新名冊，你的未保存編輯已保留。請比較後選擇，再送往舞臺。'),h('details',null,h('summary',null,'比較名冊差異'),h('h4',null,'原保存名冊'),h('pre',null,v.sceanRosterConflict.previous),h('h4',null,'新保存名冊'),h('pre',{'data-roster-saved':true},v.sceanRosterConflict.saved),h('h4',null,'你的未保存名冊'),h('pre',{'data-roster-draft':true},v.sceanCharacters)),h('button',{'data-roster-use-saved':true,className:'csscean-button',onClick:()=>setV({sceanCharacters:v.sceanRosterConflict.saved,sceanCharactersBase:v.sceanRosterConflict.saved,sceanCharactersRevision:v.sceanRosterConflict.revision,sceanRosterConflict:null})},'使用新保存名冊'),h('button',{'data-roster-keep-draft':true,className:'csscean-button',onClick:()=>setV({sceanCharactersBase:v.sceanRosterConflict.saved,sceanCharactersRevision:v.sceanRosterConflict.revision,sceanRosterConflict:null})},'保留我的名冊用於這個版本')):rosterDraftDirty(v)?h('p',{className:'csscean-notice','data-roster-unsaved':true},'名冊有本次作品調整；送往舞台時保存至新劇本，不會改寫工作卡。'):null,
          h('h3',null,'本次出場角色'),...actorDraft.map((actor,index)=>h('div',{key:index,className:'csscean-actor'},h('div',{className:'csscean-fields'},h('label',null,'角色名稱',h('input',{'data-actor-name':index,value:actor.name??'',onChange:e=>editActor(index,'name',e.target.value)})),h('label',null,'角色 ID',h('input',{'data-actor-id':index,value:actor.id??'',onChange:e=>editActor(index,'id',e.target.value)}))),h('label',null,'專屬背景',h('textarea',{'data-actor-description':index,value:actor.description??'',onChange:e=>editActor(index,'description',e.target.value)})),h('label',null,'玩家可見角色介紹（選填）',h('textarea',{'data-actor-public-description':index,value:actor.publicDescription??'',onChange:e=>editActor(index,'publicDescription',e.target.value)})))),
          h('button',{className:'csscean-button','data-scean':'roster-add',disabled:busy||!ready,onClick:()=>{let n=actorDraft.length+1;while(actorDraft.some(x=>x.id==='actor-'+n))n++;setV({sceanCharacters:json([...actorDraft,{id:'actor-'+n,name:'',description:''}])});}},'新增角色'),
          h('p',{className:'csscean-muted'},'名冊會固定在新劇本，不會由卡名猜測。未知背景請明示未知；同名角色使用不同 ID。手動修改的背景以這次輸入為準，不沿用舊背景的來源驗證；工作卡的原始來源記錄仍保留。'),
          rosterIssue?h('p',{role:'status','data-scean':'roster-error',className:'csscean-muted'},rosterIssue):h('ul',{'data-scean':'roster-summary'},...rosterRows.map(actor=>h('li',{key:actor.id},actor.name+' · '+actor.id))),
          cognitionPanel,
          h('details',{'data-details':'stage-advanced'},h('summary',null,'完整作品設定 · Preset、世界書與名冊 JSON'),
            h('section',{'data-preset-state':v.presetAttempt?'unknown':v.presetConflict?'conflict':!v.presetRecord?'loading':presetDraftDirty(v)?'dirty':v.presetRecord.saved?'saved':'default'},
              h('label',null,'完整 Preset（此工作卡共用）',h('textarea',{'data-scean':'preset',className:'csscean-code',disabled:!v.presetRecord,value:v.sceanPreset??workPresetDefault,onChange:e=>setV({sceanPreset:e.target.value,presetMessage:''})})),
              h('p',{className:'csscean-muted'},'獨立保存後可在重載及同卡其他對話讀回。新劇本採用當時已保存版本；既有劇本、演出與每場文風不會被追改。'),
              h('p',{role:'status'},!v.presetRecord?'正在讀取 Preset…':presetDraftDirty(v)?'尚未保存 Preset 草稿 · 基底 v'+v.presetRecord.revision:v.presetRecord.saved?'目前已保存 Preset v'+v.presetRecord.revision:'使用內建預設；可編輯後獨立保存。'),
              h('div',{className:'csscean-row'},h('button',{'data-preset-action':'load',className:'csscean-button',disabled:busy||!ready,onClick:()=>run(loadPreset)},'讀取已保存版本'),h('button',{'data-preset-action':'save',className:'csscean-button csscean-primary',disabled:busy||!ready||!v.presetRecord||!!v.presetConflict||!!v.presetAttempt&&!v.presetAttempt.checked||(controller.authoringScope?.mode??capabilities.authoring_scope?.mode)!=='full',onClick:()=>run(savePreset)},'保存完整 Preset'),h('button',{'data-preset-action':'status',className:'csscean-button',disabled:busy||!ready||!v.presetAttempt,onClick:()=>run(recoverPreset)},'核對 Preset 保存結果')),
              (controller.authoringScope?.mode??capabilities.authoring_scope?.mode)!=='full'?h('p',{className:'csscean-notice'},'保存完整 Preset 請先在左欄「編輯設定與能力」選擇完整編輯模式；讀取不需要提升權限。'):null,
              v.presetAttempt?h('p',{role:'status'},v.presetAttempt.checked?'已確認未提交；可用同一請求明確重試保存。':'保存結果尚待核對；草稿保留，先核對回執再重試。'):null,
              v.presetConflict?h('div',{'data-preset-conflict':true,className:'csscean-notice'},h('p',null,'另一對話已保存較新 Preset。你的草稿仍保留；請比較後選擇。'),h('details',{open:true},h('summary',null,'已保存 v'+v.presetConflict.revision),h('pre',{'data-preset-saved-content':true},json(v.presetConflict.preset))),h('button',{'data-preset-action':'use-saved',className:'csscean-button',onClick:()=>acceptPreset(v.presetConflict,{force:true})},'使用已保存內容'),h('button',{'data-preset-action':'keep-draft',className:'csscean-button',onClick:()=>setV({presetRecord:v.presetConflict,sceanPresetBase:json(v.presetConflict.preset),presetConflict:null})},'保留我的草稿，採用新版為保存基底')):null,
              v.presetReceipt?h('p',{'data-preset-receipt':true,className:'csscean-receipt'},'Preset 已保存 · v'+v.presetReceipt.revision+' · '+v.presetReceipt.operationId):null,
              v.presetMessage?h('p',{role:'status'},v.presetMessage):null),
            h('p',{className:'csscean-muted'},'預設使用卡內世界書；另選已保存世界書時，需填入身份與版本。'),
            h('label',null,'獨立世界書文件 ID（可留空）',h('input',{'data-scean':'worldbook',value:v.sceanWorldbook??'',onChange:e=>setV({sceanWorldbook:e.target.value})})),h('label',null,'世界書 revision',h('input',{type:'number',min:0,value:v.sceanWorldbookRevision??0,onChange:e=>setV({sceanWorldbookRevision:e.target.value})})),
            h('label',null,'角色名冊 JSON',h('textarea',{'data-scean':'characters','aria-label':'角色名冊（必填 JSON）',className:'csscean-code',value:v.sceanCharacters??'',onChange:e=>setV({sceanCharacters:e.target.value})})),
            h('label',null,'匯入名冊 JSON',h('input',{type:'file',accept:'.json','data-scean':'roster-file',disabled:busy||!ready,onChange:e=>{const file=e.target.files?.[0];e.target.value='';if(file)run(async()=>{if(file.size>1024*1024)throw new Error('名冊檔案上限 1 MiB。');setV({sceanCharacters:json(parseSceanRoster(await file.text()))});});}}))),
          h('p',{className:'csscean-muted'},'同一固定劇本可在舞台另開多場演出；這裡不會直接建立演出。'),
          h('div',{className:'csscean-row'},v.sceanRun?h('button',{className:'csscean-button',disabled:busy||!ready,onClick:()=>{window.dispatchEvent(new CustomEvent('scean:open',{detail:{runId:v.sceanRun.runId,authoringSessionId:sessionId,documentId:v.doc.id}}));ctx.layout.selectPanel('local-scean');}},'回到舞臺'):null),
          v.sceanRun?h('details',{'data-details':'inspector'},h('summary',null,'遊玩回執與唯讀診斷'),h('p',{'data-scean':'run-id'},v.sceanRun.runId+' · r'+v.sceanRun.revision),h('p',{className:'csscean-path'},v.sceanRun.snapshotHash),h('div',{className:'csscean-row'},h('button',{'data-scean':'inspect',className:'csscean-button',disabled:busy||!ready,onClick:()=>run(async()=>setV({sceanInspector:await sceanRequest({mode:'inspect',runId:state.current.sceanRun.runId,binding:state.current.sceanRun.binding})}))},'查看公開 Inspector'),h('button',{'data-scean':'attach',className:'csscean-button',disabled:busy||!ready,onClick:()=>run(async()=>{const old=state.current.sceanRun,result=await sceanRequest({mode:'attach',runId:old.runId,binding:old.binding});setV({sceanRun:{...old,...result}});})},'重新綁定本 Session 唯讀觀察')),v.sceanInspector?h('pre',{'data-scean':'inspector'},json(v.sceanInspector)):null,h('p',{className:'csscean-muted'},'保留 pending、failed、committed 等真實狀態。私人診斷需另行授權；可使用「和 AI 一起檢查」繼續討論回修。')):null):null;

        const a=v.authoring??authoringBlank();
        const setA=update=>setV(previous=>({authoring:{...(previous.authoring??authoringBlank()),...update}}));
        const componentId=row=>row?.component_id??row?.id;
        const loadComponent=async(id)=>{const result=await call('frontend',{action:'read',document_id:state.current.doc.id,component_id:id}),row=result.component??result;setA({component:row,source:row.source??result.source??'',sourceBase:row.source??result.source??'',preview:null});};
        const loadAuthoring=async({tab=state.current.authoring?.tab??'source',reset=false,selectNewest=false}={})=>{
          const id=state.current.doc.id,[front,fixture,visual,assets,dynamic]=await Promise.all([call('frontend',{action:'inspect',document_id:id}),call('fixture',{action:'read',document_id:id,fixture_id:'default'}),call('visual_contract',{action:'read',document_id:id}),call('asset',{action:'list',document_id:id}),call('frontend',{action:'dynamic_read',document_id:id})]);
          const components=front.components??[],previous=state.current.authoring??authoringBlank(),selected=(selectNewest?components.find(row=>!previous.components.some(old=>componentId(old)===componentId(row))):null)??components.find(row=>componentId(row)===componentId(previous.component))??components[0];
          setV({route:'authoring',authoring:{...previous,tab,components,dynamic:json({stateBlueprint:dynamic.stateBlueprint,initialState:dynamic.initialState,frontend:dynamic.frontend,...(dynamic.derivedFacts?{derivedFacts:dynamic.derivedFacts}:{})}),dynamicBase:json({stateBlueprint:dynamic.stateBlueprint,initialState:dynamic.initialState,frontend:dynamic.frontend,...(dynamic.derivedFacts?{derivedFacts:dynamic.derivedFacts}:{})}),fixture:json(fixture.fixture??{}),fixtureBase:json(fixture.fixture??{}),contract:json(visual.contract??{}),contractBase:json(visual.contract??{}),character:Object.hasOwn(visual.contract?.characters??{},previous.character)?previous.character:Object.keys(visual.contract?.characters??{})[0]??previous.character,assets:assets.assets??[],diagnostics:front.diagnostics??[],preview:null,...reset?{component:null,source:'',sourceBase:''}:{}}});
          if(selected)await loadComponent(componentId(selected));else setA({component:null,source:'',sourceBase:''});
        };
        const authoringMutation=async(action,changes,tab=a.tab)=>{const id=state.current.doc.id,result=await call(action,{...args(),...changes});await saved(result,id,'authoring');await loadAuthoring({tab,reset:true,selectNewest:action==='frontend'&&changes.action==='create'});setV({output:json(result),savedPanelArtifact:result.panelPreview??state.current.savedPanelArtifact,saveReceipt:{documentId:id,revision:result.revision,time:new Date().toLocaleTimeString()}});return result;};
        const assetFile=async(file)=>{
          if(!file)return;if(!/\.(png|jpe?g|webp)$/i.test(file.name)||file.size<1||file.size>16*1024*1024)throw new Error('Choose a PNG, JPEG or WebP between 1 byte and 16 MiB.');
          let uploadId=null;try{const start=await call('asset_upload_begin',{...args(),name:file.name,size:file.size});uploadId=start.upload_id;assetUploadRef.current=uploadId;
            for(let offset=0;offset<file.size;offset+=start.chunk_bytes){if(!valid())throw new Error('Session changed; image import cancelled.');const bytes=new Uint8Array(await file.slice(offset,offset+start.chunk_bytes).arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));await call('asset_upload_chunk',{upload_id:uploadId,offset,base64:btoa(binary)});}
            const result=await call('asset_upload_finish',{upload_id:uploadId});uploadId=null;assetUploadRef.current=null;await read(state.current.doc.id,{route:'authoring'});await loadAuthoring({tab:'assets',reset:true});setV({output:json(result)});
          }finally{assetUploadRef.current=null;if(uploadId)await call('asset_upload_abort',{upload_id:uploadId}).catch(()=>{});}
        };
        const refreshPreview=async()=>{const current=state.current.authoring??authoringBlank();if(!current.component)throw new Error('Choose a safely identified fragment first.');const result=await call('preview',{document_id:state.current.doc.id,component_id:componentId(current.component),fixture_id:'default',viewport:Number(current.viewport),state:JSON.parse(current.state)}),decoded=await decodePreviewImages(result);if(valid())setA({preview:decoded});};
        const saved=async(result,id,route)=>{
          setV({recoveryDiff:null,output:json(result),saveReceipt:{documentId:id,revision:result.revision,time:new Date().toLocaleTimeString()}});
          try{await read(id,{route});}catch(error){throw new Error('保存已確認 r'+result.revision+'；重新讀取失敗。修改仍保留，請重新讀取目前選卡。 '+error.message);}
        };
        const mutate=async(action,changes,route='overview')=>{const id=state.current.doc.id,result=await call(action,{...args(),...changes});await saved(result,id,route);return result;};
        const saveCurrent=async()=>{
          const current=state.current;if(!isDirty(current))return;
          if(!editorDirty(current)&&cognitionDirty(current))return saveCognition();
          if(!editorDirty(current)&&presetDraftDirty(current))return savePreset();
          if(current.route==='field')return mutate('patch',{patches:Object.hasOwn(current.doc.card.data,current.field)?[{op:'test',path:'/data/'+current.field,value:current.doc.card.data[current.field]},{op:'replace',path:'/data/'+current.field,value:current.text}]:[{op:'add',path:'/data/'+current.field,value:current.text}]},'field');
          if(current.route==='entry'){const draft=current.entry,result=await mutate(draft.id?'book_patch':'book_upsert',draft.id?{entry_id:draft.id,changes:changedEntry(draft)}:{entry:{...draft.base,...changedEntry(draft)}},'book');if(current.query)setV({entries:(await call('book_search',{document_id:current.doc.id,query:current.query})).entries});return result;}
          if(current.route==='config')return mutate('book_patch_config',{changes:JSON.parse(current.config)},'book');
          if(current.route==='create'){const result=await call('create',{format:current.createFormat??'v3',name:current.createName.trim()}),id=result.document_id??result.id;setV({createName:'',saveReceipt:{documentId:id,revision:result.revision,time:new Date().toLocaleTimeString()},output:json(result)});return read(id);}
          if(current.route==='authoring'){
            const a=current.authoring,keys=['source','fixture','contract','dynamic'].filter(key=>a[key]!==a[key+'Base']);
            if(keys.length!==1)throw new Error('有多個進階草稿，請逐項使用對應保存操作。');
            if(keys[0]==='source')return authoringMutation('frontend',a.component?{action:'patch',component_id:componentId(a.component),expected_source_hash:a.component.source_hash??a.component.sourceHash,old_text:a.sourceBase,new_text:a.source}:{action:'create',target:a.target,...a.target==='regex'?{regex_id:a.entryId}:a.target==='worldbook_entry'?{entry_id:a.entryId}:{},source:a.source},'source');
            if(keys[0]==='fixture')return authoringMutation('fixture',{action:'patch',fixture_id:'default',fixture:JSON.parse(a.fixture)},'fixture');
            if(keys[0]==='contract')return authoringMutation('visual_contract',{action:a.contractBase==='{}'?'create':'patch',contract:JSON.parse(a.contract),changes:Object.fromEntries(Object.entries(JSON.parse(a.contract)).filter(([key])=>['characters','scene'].includes(key)))},'visual');
            const d=JSON.parse(a.dynamic);return authoringMutation('frontend',{action:'dynamic_save',blueprint:d.stateBlueprint,initial_state:d.initialState,frontend:d.frontend,...d.derivedFacts?{derived_facts:d.derivedFacts}:{}},'dynamic');
          }
          throw new Error('請使用目前編輯器的保存操作。');
        };
        const button=(label,fn,disabled=false,requiresReady=true,props={})=>h('button',{...props,className:'csscean-button '+(props.className??''),disabled:busy||disabled||(requiresReady&&!ready),onClick:()=>run(fn)},t(label));
        const nav=(label,fn,props={})=>h('button',{...props,className:'csscean-button '+(props.className??''),disabled:busy||!ready,onClick:()=>guard(fn)},t(label));
        const choose=id=>guard(()=>run(()=>read(id)));
        const copies=(list,load)=>h(React.Fragment,null,h('div',{className:'csscean-list csscean-workcopies'},...list.items.map(d=>h('button',{key:d.id,'data-working-id':d.id,className:'csscean-button','aria-pressed':v.doc?.id===d.id,disabled:busy||!ready,onClick:()=>choose(d.id)},h('span',{className:'csscean-workcopy-name'},v.summaries?.[d.id]?.name||d.source||d.id.slice(0,8)),h('small',{className:'csscean-path'},d.source+' · '+d.id.slice(0,8)+' · '+t(d.type==='worldbook'?'worldbook':'card')+' · r'+d.revision),v.summaries?.[d.id]?.unavailable?h('small',null,'名稱暫時無法讀取；可重試開啟'):null,d.legacy?h('small',null,' · '+t('legacy')):null,d.shared?h('small',null,' · '+t('shared')):null))),list.total?h('div',{className:'csscean-row'},button('previous',()=>load(Math.max(0,list.offset-list.limit)),list.offset===0),h('span',{className:'csscean-muted'},`${list.offset+1}–${Math.min(list.offset+list.limit,list.total)} / ${list.total}`),button('next',()=>load(list.offset+list.limit),list.offset+list.limit>=list.total)):h('p',{className:'csscean-muted'},t('noDocuments')));
        const uploadFile=file=>guard(()=>run(async()=>{
          if(!file)return;if(!/\.(json|png)$/i.test(file.name)||file.size<1||file.size>32*1024*1024)throw new Error(t('uploadLimit'));
          const job={id:null,cancelled:false};uploadRef.current=job;setUpload({name:file.name,percent:0});
          try{const start=await call('upload_begin',{name:file.name,size:file.size,type:state.current.type});job.id=start.upload_id;
            for(let offset=0;offset<file.size;offset+=start.chunk_bytes){if(job.cancelled||!valid())throw new Error(t('cancelled'));const bytes=new Uint8Array(await file.slice(offset,offset+start.chunk_bytes).arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));await call('upload_chunk',{upload_id:job.id,offset,base64:btoa(binary)});if(valid())setUpload({name:file.name,percent:Math.round(Math.min(offset+bytes.length,file.size)/file.size*100)});}
            if(job.cancelled||!valid())throw new Error(t('cancelled'));const result=await call('upload_finish',{upload_id:job.id});job.id=null;await read(result.id);
          }finally{if(job.id)await call('upload_abort',{upload_id:job.id}).catch(()=>{});if(uploadRef.current===job)uploadRef.current=null;if(valid())setUpload(null);}
        },t('uploading')));
        const openFolder=()=>run(async()=>{const folder=await call('export_folder');if(typeof folder.path!=='string')throw new Error(t('folderUnavailable'));if(!desktopRemote)throw new Error(t('folderUnavailable'));const result=await desktopRemote.openWorkspacePath({path:folder.path});if(!result?.ok)throw new Error(result?.error?.message??t('folderUnavailable'));});
        const openEntry=entryId=>run(async()=>{const row=await call('book_read',{document_id:v.doc.id,entry_id:entryId});if(row.revision!==state.current.doc.revision)throw new Error(t('staleEntry'));setV({entry:entryDraft(row),route:'entry',scroll:bookList.current?.scrollTop??v.scroll});});
        const editEntry=(key,value)=>setV(previous=>({entry:{...previous.entry,[key]:value}}));

        const fieldLabel=(key,child)=>h('label',null,t(key),child);
        const create=h('section',{className:'csscean-box csscean-view','data-view':'create'},sectionTitle(t('createCard'),'overview'),h('p',{className:'csscean-muted'},'先替故事取個名字（之後可以改）。建立後，和助理聊你的構想就好。'),fieldLabel('createName',h('input',{value:v.createName??'','data-editor':'create-name',onChange:e=>setV({createName:e.target.value}),maxLength:120,placeholder:'例如：霧港燈塔'})),h('details',{className:'csscean-muted small'},h('summary',null,'進階：角色卡格式'),fieldLabel('createFormat',h('select',{value:v.createFormat??'v3',onChange:e=>setV({createFormat:e.target.value})},h('option',{value:'v3'},'CCv3（建議）'),h('option',{value:'v2'},'CCv2')))),button('createNow',saveCurrent,!(v.createName??'').trim(),true,{className:'csscean-primary'}));
        const codeEditor=(label,value,onChange,editor)=>fieldLabel(label,h('textarea',{className:'csscean-code',value,onChange:e=>onChange(e.target.value),'aria-label':t(label),'data-editor':editor,spellCheck:false}));
        const tabs=['source','dynamic','fixture','visual','assets','preview'];
        const stateObject=()=>{const value=JSON.parse(a.state);return value&&typeof value==='object'&&!Array.isArray(value)?value:{};};
        let contractView={};try{contractView=JSON.parse(a.contract);}catch{}
        const castIds=Object.keys(contractView?.characters??{});
        const contractSample=()=>setA({contract:json({schemaVersion:1,contractRevision:1,characters:{[a.character||'maliyah']:{displayName:v.doc?.card.data.name||'Character',expressions:[...expressions],defaultExpression:'neutral',dimensions:{outfit:['casual','uniform']},variants:[]}},scene:{locations:['courtyard','shop'],lighting:['day','evening']}})});
        const sampleVariant=kind=>{const fixture=JSON.parse(a.fixture);if(kind==='high')fixture.values.affection=90;else if(kind==='long')fixture.values.inventory=Array.from({length:24},(_,i)=>'notebook '+(i+1));else{fixture.bindings.affection={...fixture.bindings.affection,display:'label',bands:[{min:0,label:'陌生'},{min:40,label:'親近'},{min:80,label:'信任'}]};}setA({fixture:json(fixture),preview:null});};
        const selectVisual=(character,expression)=>{const current=stateObject();setA({character,expression,state:json({...current,mode:'patch',characters:{...current.characters,[character]:{...current.characters?.[character],expression}}}),preview:null});};
        const visualSelectors=h('div',{className:'csscean-state-grid'},fieldLabel('characterId',castIds.length?h('select',{value:castIds.includes(a.character)?a.character:castIds[0],'aria-label':t('characterId'),onChange:e=>{try{selectVisual(e.target.value,'neutral');}catch(error){notify(error);}}},...castIds.map(value=>h('option',{key:value,value},value))):h('input',{value:a.character,onChange:e=>setA({character:e.target.value}),maxLength:64,'data-editor':'visual-character'})),fieldLabel('expression',h('select',{value:a.expression,onChange:e=>{try{selectVisual(a.character,e.target.value);}catch(error){notify(error);}},'aria-label':t('expression')},...expressions.map(value=>h('option',{key:value,value},t('expr_'+value)+' ('+value+')')))),...Object.entries(contractView?.scene??{}).map(([key,values])=>h('label',{key},t('scene_'+key),h('select',{'aria-label':t('scene_'+key),value:(()=>{try{return stateObject().scene?.[key==='locations'?'location':key]??'';}catch{return '';}})(),onChange:e=>{try{const current=stateObject();setA({state:json({...current,mode:'patch',scene:{...current.scene,[key==='locations'?'location':key]:e.target.value||null}}),preview:null});}catch(error){notify(error);}}},h('option',{value:''},t('sceneDefault')),...(Array.isArray(values)?values:[]).map(value=>h('option',{key:value,value},value))))));
        // A UI check is evidence for one context, never an export permission cache.
        const checkKey=check=>JSON.stringify([check.document_id,check.revision,check.target??null,check.export_action,check.format,check.cases_hash]);
        const checkAction=v.doc?.delivery?.primaryAction??'export';
        const expectedCheck=v.doc?{document_id:v.doc.id,revision:v.doc.revision,target:v.doc.check_context?.target??null,export_action:checkAction,format:checkAction==='export'&&v.exportName?.endsWith('.json')?'json':v.doc.format,cases_hash:v.doc.check_context?.cases_hash}:null;
        const checkCurrent=!!v.preflight&&checkKey(v.preflight)===checkKey(expectedCheck);
        const blockers=v.preflight?.items?.filter(item=>item.severity==='FAIL')??[];
        const checkPanel=v.doc?h('section',{'data-preflight':true,className:'csscean-section-space'},
          button('preflight',async()=>setV({preflight:await call('check',{...args(),export_action:state.current.doc.delivery?.primaryAction??'export',...(checkAction==='export'?{name:state.current.exportName}:{})})})),
          v.preflight?h('div',{'data-check-status':checkCurrent?'current':'stale','data-check-key':checkKey(v.preflight)},
            h('p',{role:'status'},busy?t('checkPending'):!checkCurrent?t('checkStale'):blockers.length?t('checkBlocked'):t('checkReady')),
            blockers.length?h('div',{'data-check-blocking':true},h('p',null,blockers.slice(0,3).map(item=>item.message).join(' ')),...blockers.slice(0,3).filter(item=>item.object?.entry_id).map((item,index)=>h('button',{key:index,className:'csscean-button',disabled:busy,onClick:()=>guard(()=>openEntry(item.object.entry_id))},t('checkObject')))):null,
            h('details',{key:checkKey(v.preflight),'data-details':'check-diagnostics'},h('summary',null,t('checkDetails')),
              h('p',{className:'csscean-muted'},t('checkScope')),h('strong',null,v.preflight.overall+' · r'+v.preflight.revision+' · '+v.preflight.export_action),
              h('p',null,Object.entries(v.preflight.counts).map(([key,n])=>key+' '+n).join(' · ')),
              h('div',{className:'csscean-diagnostics'},...v.preflight.items.map((item,index)=>h('details',{key:index},h('summary',null,item.severity+' · '+item.code),h('p',null,item.message),h('code',null,json(item.object)),item.object.entry_id?h('button',{className:'csscean-button',disabled:busy,onClick:()=>guard(()=>openEntry(item.object.entry_id))},t('checkObject')):null,item.nextAction?h('pre',null,t('checkNext')+': '+json(item.nextAction)):null))),
              h('details',{'data-details':'check-raw'},h('summary',null,t('checkRaw')),h('pre',null,json(v.preflight)))))
          :null):null;
        const deliverExport=async(action,values)=>{
          downloadRef.current.clear();
          const result=await call(action,values),receipt=result.download;
          setV({output:json(presentDiagnostics(result))});
          if(!receipt)throw new Error('成品已留在 Host；此檔案超過瀏覽器下載上限或未取得下載收據。');
          const request={receipt_id:receipt.receipt_id,document_id:receipt.document_id,expected_revision:receipt.revision,sha256:receipt.sha256},chunks=[];
          try{
            let offset=0;
            while(offset<receipt.size){
              if(!valid()||state.current.doc?.id!==receipt.document_id||state.current.doc?.revision!==receipt.revision)throw new Error('選卡或版本已變更，下載已停止；請重新匯出。');
              const part=await controller.downloadExport({...request,mode:'chunk',offset},sequence);
              const bytes=Uint8Array.from(atob(part.base64),c=>c.charCodeAt(0));
              if(!bytes.length||bytes.length>receipt.chunk_bytes||offset+bytes.length>receipt.size)throw new Error('下載內容不完整，請重新匯出。');
              chunks.push(bytes);offset+=bytes.length;
            }
            const blob=new Blob(chunks,{type:receipt.media_type});
            if(blob.size!==receipt.size)throw new Error('下載長度不符。');
            if(!crypto.subtle)throw new Error('下載驗證需要安全的瀏覽器連線。');
            const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),v=>v.toString(16).padStart(2,'0')).join('');
            if(digest!==receipt.sha256)throw new Error('下載驗證失敗，請重新匯出。');
            if(!valid())throw new Error('Download page changed. Export the selected saved revision again.');
            downloadRef.current.publish(blob,receipt,downloadIdentity());
          }finally{await controller.downloadExport({...request,mode:'release'},sequence).catch(()=>{});}
        };
        const rawExportForm=(backup=false)=>h('div',null,h('label',null,t('exportName')),v.doc.format==='png'?h('p',{className:'csscean-muted'},t('pngExportHint')):null,h('div',{className:'csscean-row'},h('input',{value:v.exportName,'aria-label':t('exportName'),onChange:e=>setV({exportName:e.target.value})}),button(backup?'rawBackup':'export',async()=>deliverExport(backup?'export_backup':'export',{...args(),name:v.exportName}),false,true,{className:backup?'csscean-maintenance':'csscean-primary'})));
        const primaryDelivery=v.doc?.delivery?.targetProfile?h('section',{'data-delivery':'target'},h('p',null,t('targetDeliveryHint')),button('targetExport',async()=>deliverExport('export_target',{...args(),name:'tauritavern'}),false,true,{className:'csscean-primary'})):v.doc?.delivery?.requiresTargetPreparation?h('p',{'data-delivery':'unprepared'},t('prepareTargetHint')):null;
        const backupOptions=v.doc?h('details',{'data-details':'authoring-backups'},h('summary',null,t('backupOptions')),rawExportForm(true),v.doc.type==='card'?button('bundleExport',async()=>deliverExport('export_bundle',{...args(),name:'authoring-backup'}),false,true,{className:'csscean-maintenance'}):null):null;
        const authoring=h('section',{className:'csscean-box csscean-view','data-view':'authoring'},sectionTitle('編輯狀態與面板','overview'),h('p',{className:'csscean-muted'},t('authoringHint')),h('div',{className:'csscean-authoring-tabs',role:'navigation','aria-label':t('authoring')},...tabs.map(tab=>h('button',{key:tab,className:'csscean-button',disabled:busy,'aria-pressed':a.tab===tab,'data-tab':tab,onClick:()=>guard(()=>{const fresh=state.current.authoring;setA({tab,source:fresh.sourceBase,fixture:fresh.fixtureBase,contract:fresh.contractBase,dynamic:fresh.dynamicBase});})},tab==='dynamic'?'SCEAN 動態前端':t(tab)))),
          a.tab==='source'?h(React.Fragment,null,button('inspectFrontend',()=>loadAuthoring({tab:'source',reset:true})),h('button',{className:'csscean-button',disabled:busy,onClick:()=>guard(()=>setA({component:null,source:'',sourceBase:'',preview:null}))},t('newFragment')),h('div',{className:'csscean-list csscean-sources'},...a.components.map(row=>h('button',{key:componentId(row),className:'csscean-button','aria-pressed':componentId(a.component)===componentId(row),disabled:busy,onClick:()=>guard(()=>run(()=>loadComponent(componentId(row))))},componentId(row)+' · '+(row.target??row.locator?.target??'')))),!a.components.length?h('p',{className:'csscean-muted'},t('noComponents')):null,h('div',{className:'csscean-fields'},fieldLabel('sourceTarget',h('select',{value:a.target,onChange:e=>setA({target:e.target.value})},...['first_mes','worldbook_entry','regex'].map(value=>h('option',{key:value,value},t('source_'+value))))),a.target!=='first_mes'?fieldLabel('entryId',h('input',{value:a.entryId,onChange:e=>setA({entryId:e.target.value}),maxLength:128})):null),a.component?h('p',{className:'csscean-muted csscean-path csscean-mono'},componentId(a.component)+' · '+(a.component.source_hash??a.component.sourceHash??'')):null,codeEditor('sourceCode',a.source,value=>setA({source:value,preview:null}),'frontend-source'),h('div',{className:'csscean-row'},button(a.component?'patchFrontend':'createFrontend',()=>authoringMutation('frontend',a.component?{action:'patch',component_id:componentId(a.component),expected_source_hash:a.component.source_hash??a.component.sourceHash,old_text:a.sourceBase,new_text:a.source}:{action:'create',target:a.target,...a.target==='regex'?{regex_id:a.entryId}:a.target==='worldbook_entry'?{entry_id:a.entryId}:{},source:a.source},'source'),!a.source||!!a.component&&a.source===a.sourceBase,true,{className:'csscean-primary'})),a.component?h('details',null,h('summary',null,t('localPatch')),fieldLabel('oldText',h('input',{value:a.oldText,onChange:e=>setA({oldText:e.target.value})})),fieldLabel('newText',h('input',{value:a.newText,onChange:e=>setA({newText:e.target.value})})),button('localPatch',()=>authoringMutation('frontend',{action:'patch',component_id:componentId(a.component),expected_source_hash:a.component.source_hash??a.component.sourceHash,old_text:a.oldText,new_text:a.newText},'source'),!a.oldText||a.source!==a.sourceBase,true,{className:'csscean-primary'})):null,a.component?.dependencies?h('details',null,h('summary',null,t('diagnostics')),h('pre',null,json(a.component.dependencies))):null):null,
          a.tab==='dynamic'?h(React.Fragment,null,h('p',null,'自由 HTML/CSS + Blueprint 綁定。先確認變數、型別、public/restricted 及初值；可同次補充 Blueprint。此處預覽使用初始值，正式 Run 只使用已提交狀態。'),codeEditor('Blueprint / InitialState / Frontend JSON',a.dynamic,value=>setA({dynamic:value,preview:null}),'dynamic-frontend'),h('div',{className:'csscean-row'},button('驗證綁定',async()=>{const d=JSON.parse(a.dynamic);setV({output:json(await call('frontend',{...args(),action:'dynamic_validate',blueprint:d.stateBlueprint,initial_state:d.initialState,frontend:d.frontend,...(d.derivedFacts?{derived_facts:d.derivedFacts}:{})}))});}),button('預覽動態前端',async()=>{const d=JSON.parse(a.dynamic);const result=await call('frontend',{...args(),action:'dynamic_preview',blueprint:d.stateBlueprint,initial_state:d.initialState,frontend:d.frontend,...(d.derivedFacts?{derived_facts:d.derivedFacts}:{})});setA({preview:result});}),button('保存動態前端版本',async()=>{const d=JSON.parse(a.dynamic);await authoringMutation('frontend',{action:'dynamic_save',blueprint:d.stateBlueprint,initial_state:d.initialState,frontend:d.frontend,...(d.derivedFacts?{derived_facts:d.derivedFacts}:{})},'dynamic');},a.dynamic===a.dynamicBase,true,{className:'csscean-primary'})),a.preview?h(React.Fragment,null,h('p',null,'草稿預覽 · 作者初值，非遊玩狀態 · '+a.preview.frontend_hash),h('iframe',{title:'SCEAN 動態前端預覽',sandbox:'',srcDoc:a.preview.html,referrerPolicy:'no-referrer',className:'csscean-preview-frame',style:{width:'100%'}}),h('pre',null,json(a.preview.diagnostics))):null):null,
          a.tab==='fixture'?h(React.Fragment,null,button('sample',()=>setA({fixture:json({schemaVersion:1,fixtureId:'default',values:{affection:42,time:'18:30',location:'courtyard',outfit:'casual',mood:'embarrassed',inventory:['notebook']},bindings:{affection:{type:'number',min:0,max:100,display:'value'},time:{type:'string',maxLength:64},location:{type:'string',maxLength:120},outfit:{type:'string',maxLength:120},mood:{type:'string',maxLength:120},inventory:{type:'array',maxItems:64}}})})),h('div',{className:'csscean-row'},h('button',{className:'csscean-button',onClick:()=>run(()=>sampleVariant('high'))},t('highAffection')),h('button',{className:'csscean-button',onClick:()=>run(()=>sampleVariant('long'))},t('longInventory')),h('button',{className:'csscean-button',onClick:()=>run(()=>sampleVariant('labels'))},t('hideNumbers'))),codeEditor('fixtureJSON',a.fixture,value=>setA({fixture:value,preview:null}),'fixture'),button('saveFixture',()=>authoringMutation('fixture',{action:'patch',fixture_id:'default',fixture:JSON.parse(a.fixture)},'fixture'),a.fixture===a.fixtureBase,true,{className:'csscean-primary'})):null,
          a.tab==='visual'?h(React.Fragment,null,h('button',{className:'csscean-button',onClick:contractSample},t('contractSample')),codeEditor('contractJSON',a.contract,value=>setA({contract:value,preview:null}),'contract'),h('div',{className:'csscean-row'},button(a.contractBase==='{}'?'createContract':'saveContract',()=>authoringMutation('visual_contract',{action:a.contractBase==='{}'?'create':'patch',contract:JSON.parse(a.contract),changes:Object.fromEntries(Object.entries(JSON.parse(a.contract)).filter(([key])=>['characters','scene'].includes(key)))},'visual'),a.contract===a.contractBase,true,{className:'csscean-primary'})),visualSelectors,codeEditor('stateJSON',a.state,value=>setA({state:value,preview:null}),'visual-state'),button('validateState',async()=>setV({output:json(await call('visual_contract',{action:'validate',document_id:v.doc.id,state:JSON.parse(a.state)}))}))):null,
          a.tab==='assets'?h(React.Fragment,null,h('p',{className:'csscean-muted'},t('assetHint')),visualSelectors,h('div',{className:'csscean-row'},button('generatedArm',async()=>setV({output:json(await call('asset',{...args(),action:'arm_generated',character_id:a.character,expression:a.expression}))})),button('generatedStatus',async()=>{const result=await call('asset',{action:'generated_status'});await read(v.doc.id,{route:'authoring'});await loadAuthoring({tab:'assets'});setV({output:json(presentDiagnostics(result))});}),button('generatedCancel',async()=>setV({output:json(await call('asset',{action:'cancel_generated'}))}))),h('label',null,t('uploadAsset'),h('input',{type:'file',accept:'.png,.jpg,.jpeg,.webp',disabled:busy,'data-upload':'asset',onChange:e=>{const file=e.target.files?.[0];e.target.value='';if(file)guard(()=>run(()=>assetFile(file),t('uploading')));}})),h('div',{className:'csscean-list'},...a.assets.map(asset=>h('div',{key:asset.asset_id??asset.assetId,className:'csscean-asset-row'},h('code',null,asset.asset_id??asset.assetId),h('span',{className:'csscean-muted'},`${asset.width??''} × ${asset.height??''} ${asset.mediaType??asset.mime??''}`),button('linkAsset',()=>authoringMutation('asset',{action:'link',asset_id:asset.asset_id??asset.assetId,character_id:a.character,expression:a.expression},'assets'))))),button('unlinkAsset',()=>authoringMutation('asset',{action:'unlink',asset_id:contractView.characters?.[a.character]?.variants?.find(row=>row.expression===a.expression&&!Object.keys(row.dimensions??{}).length)?.assetId,character_id:a.character,expression:a.expression},'assets'),!contractView.characters?.[a.character]?.variants?.some(row=>row.expression===a.expression&&!Object.keys(row.dimensions??{}).length))):null,
          a.tab==='preview'?h(React.Fragment,null,h('p',{className:'csscean-muted'},t('previewHint')),visualSelectors,h('div',{className:'csscean-row'},h('select',{value:a.viewport,'aria-label':t('viewportLabel'),className:'csscean-preview-width',onChange:e=>setA({viewport:Number(e.target.value),preview:null})},...[[360,'360 '+t('mobile')],[390,'390 '+t('mobile')],[1024,'1024 '+t('desktop')]].map(([width,label])=>h('option',{key:width,value:width},label))),button('renderPreview',refreshPreview,!a.component)),a.preview?h(React.Fragment,null,a.preview.diagnostics?.length?h('p',{role:'status',className:'csscean-muted'},t('previewWarnings')+' ('+a.preview.diagnostics.length+')'):null,h('p',{className:'csscean-muted'},`r${a.preview.revision} · ${a.preview.sourceHash??a.preview.source_hash??''}`),h('div',{className:'csscean-preview-shell'},h('iframe',{title:t('previewTitle'),sandbox:'',srcDoc:a.preview.html,referrerPolicy:'no-referrer',className:'csscean-preview-frame',style:{width:a.viewport},'data-preview':'static'})),h('div',{className:'csscean-diagnostics',role:'note'},h('h3',null,t('diagnostics')),h('pre',null,json(presentDiagnostics(a.preview.diagnostics??[]))))):null):null,
          checkPanel,a.diagnostics?.length?h('details',null,h('summary',null,t('diagnostics')),h('pre',null,json(presentDiagnostics(a.diagnostics)))):null,h('div',{className:'csscean-row csscean-footer'},nav('history',()=>setV({route:'history'})),button('targetCheck',async()=>setV({output:json(presentDiagnostics(await call('target',{action:'check',document_id:v.doc.id})))})),button('targetRebuild',()=>authoringMutation('target',{action:'rebuild'}),false,true,{className:'csscean-maintenance'}),button('targetPreview',async()=>{const preview=await call('preview',{document_id:v.doc.id,component_id:'target',viewport:a.viewport});setA({tab:'preview',preview});}),primaryDelivery,backupOptions,h('button',{className:'csscean-button',disabled:busy,onClick:()=>go('overview')},t('cancel'))));
        const fieldTile=field=>h('button',{key:field,className:'csscean-button csscean-tile','data-field':field,disabled:busy||!ready,onClick:()=>guard(()=>setV({field,text:v.doc.card.data[field]??'',route:'field'}))},h('strong',null,t('field_'+field)),h('span',{className:'csscean-muted'},String(v.doc.card.data[field]??'').slice(0,80)||t('emptyField')));
        const savedContents=savedWorkContents(v.doc);
        const contentReader=v.doc?h('section',{className:'csscean-box csscean-view','data-view':'saved-contents'},sectionTitle('已保存作品內容 · 唯讀','overview'),h('p',null,'工作卡 r'+v.doc.revision+'；不包含尚未保存的編輯，也不代表演出中的狀態。'),h('div',{className:'csscean-row'},...Object.entries({characters:'角色',settings:'世界設定',openings:'開場'}).map(([key,label])=>h('button',{key,className:'csscean-button','data-saved-count':key,'aria-pressed':v.readSection===key,onClick:()=>setV({readSection:key})},label+' '+savedContents[key].length))),h('h3',null,({characters:'已保存角色名冊',settings:'卡內世界設定條目',openings:'有效開場候選'})[v.readSection??'characters']),savedContents[v.readSection??'characters'].length?h('div',null,...savedContents[v.readSection??'characters'].map((row,index)=>h('details',{key:index},h('summary',null,row.title??row.name??row.comment??('第 '+(index+1)+' 項')),h('pre',null,typeof row.text==='string'?row.text:json(row))))):h('p',null,'目前沒有已保存項目。')):null;
        const cardPreview=v.doc?h('section',{className:'csscean-box csscean-view','data-view':'card-preview'},sectionTitle('卡片與面板預覽','overview'),h('p',null,'以下是已保存工作卡 r'+v.doc.revision+' 的唯讀內容。草稿預覽在「編輯狀態與面板」；固定保存回執預覽只呈現該回執的作者初值。'),h(ReadonlyDocumentViewer,{projection:v.doc.readonlyDocument}),v.savedPanelArtifact?.document_id===v.doc.id?h(EditorSavedPanelPreview,{artifact:v.savedPanelArtifact,panelSessionId:sessionId}):h('p',null,'目前頁面尚無面板保存回執；既有對話訊息的精確版本預覽仍可展開。'),h('button',{className:'csscean-button',disabled:busy||!ready,onClick:()=>guard(()=>run(async()=>{await loadAuthoring({tab:'preview'});if(surface!=='editor')ctx.layout.selectPanel('local-cardstudio-scean');}))},'開啟草稿預覽工具')):null;
        const overview=v.doc?h('section',{className:'csscean-view csscean-box','data-view':'overview'},h('h3',null,'編輯卡片'),h('div',{className:'csscean-tiles'},...(v.doc.type==='card'?['name','description','personality','scenario','first_mes','mes_example'].map(fieldTile):[]),h('button',{className:'csscean-button csscean-tile',disabled:busy||!ready,onClick:()=>go('book')},h('strong',null,t('book')),h('span',{className:'csscean-muted'},v.entries.length+' '+t('entries')))),v.doc.type==='card'?h('details',{'data-details':'instructions'},h('summary',null,'作者備註與進階指令'),h('div',{className:'csscean-tiles'},...['creator_notes','system_prompt','post_history_instructions'].map(fieldTile))):null):h('section',{className:'csscean-box','data-view':'overview'},h('h3',null,'開始創作'),h('p',null,'建立新卡或修改現有工作卡；選定後會固定為目前對話的工作卡。'),h('div',{className:'csscean-tiles'},h('button',{className:'csscean-button csscean-tile',disabled:busy||!ready,onClick:()=>setV({route:'create',createName:'',createFormat:'v3'})},'建立新卡'),h('button',{className:'csscean-button csscean-tile',disabled:busy||!ready,onClick:()=>run(async()=>{setV({route:'picker'});await lists();})},'修改現有卡'),h('button',{className:'csscean-button csscean-tile',onClick:openStage},'前往舞台')));
        const more=v.doc?h('section',{className:'csscean-box csscean-view','data-view':'more'},sectionTitle(t('more'),'overview'),h('div',{className:'csscean-row'},nav('history',()=>setV({route:'history'})),v.doc.type==='card'?nav('authoring',()=>run(()=>loadAuthoring())):null),h('details',{'data-details':'export-tools'},h('summary',null,'匯出與成品'),checkPanel,primaryDelivery,backupOptions,rawExportForm(),h('button',{className:'csscean-button',disabled:busy||!ready||!folderAvailable,onClick:openFolder},t('openExports'))),h('details',{'data-view':'shared-readonly'},h('summary',null,t('libraryReadonly')),h(ReadonlyDocumentViewer,{projection:v.doc.readonlyDocument}))):null;
        const book=h('section',{className:'csscean-box csscean-view','data-view':'book'},sectionTitle(t('book'),'overview'),h('div',{className:'csscean-row'},h('input',{value:v.query,'aria-label':t('search'),placeholder:t('searchHint'),onChange:e=>setV({query:e.target.value}),onKeyDown:e=>{if(e.key==='Enter')run(async()=>setV({entries:(await call('book_search',{document_id:v.doc.id,query:v.query})).entries,scroll:0}));}}),button('search',async()=>setV({entries:(await call('book_search',{document_id:v.doc.id,query:v.query})).entries,scroll:0})),button('newEntry',async()=>setV({entry:entryDraft(),route:'entry',scroll:bookList.current?.scrollTop??v.scroll})),nav('config',()=>setV({route:'config'}))),h('p',{className:'csscean-muted'},v.entries.length+' '+t('entries')),h('div',{className:'csscean-list csscean-booklist',ref:bookList},...v.entries.map(entry=>h('button',{key:entry.entry_id,className:'csscean-button csscean-bookrow',disabled:busy||!ready,onClick:()=>openEntry(entry.entry_id)},h('span',null,h('strong',null,entry.comment||entry.keys.join(', ')||entry.entry_id),h('small',{className:'csscean-muted'},entry.keys.join(', ')||t('noKeywords')),h('small',{className:'csscean-muted csscean-mono'},entry.entry_id),entry.warnings?.some(w=>w.code==='SELECTIVE_SECONDARY_EMPTY')?h('small',{role:'status','data-warning':'selective-secondary'},'次要關鍵字未設定'):null),h('span',{className:'csscean-muted'},t(entry.enabled?'enabled':'disabled')+' · '+entry.contentLength))),!v.entries.length?h('p',{className:'csscean-muted'},t('noEntries')):null));
        const entry=v.entry?h('section',{className:'csscean-box csscean-view','data-view':'entry'},sectionTitle(v.entry.id?t('editEntry'):t('newEntry'),'book'),h('p',{className:'csscean-muted csscean-mono'},v.entry.id||t('newEntryHint')),h('div',{className:'csscean-fields'},fieldLabel('entryName',h('input',{value:v.entry.name,onChange:e=>editEntry('name',e.target.value)})),fieldLabel('comment',h('input',{value:v.entry.comment,onChange:e=>editEntry('comment',e.target.value)})),fieldLabel('keywords',h('textarea',{className:'csscean-keys',value:v.entry.keys,onChange:e=>editEntry('keys',e.target.value)})),fieldLabel('secondaryKeywords',h('textarea',{className:'csscean-keys','data-editor':'secondary-keys',value:v.entry.secondary,onChange:e=>editEntry('secondary',e.target.value)}))),h('label',null,h('input',{type:'checkbox',checked:v.entry.selective,'data-editor':'selective',onChange:e=>{const value=e.target.checked;if(!value)confirm('關閉後，不再檢查此條目的次要關鍵字；主關鍵字、啟用、常駐與可見範圍等其他規則仍保留。只影響這個條目；保存為新版本後，新開局才採用。要繼續編輯這項草稿嗎？',()=>editEntry('selective',false));else editEntry('selective',true);}}),' 同時檢查次要關鍵字'),entrySecondaryWarning(v.entry)?h('div',{className:'csscean-box','data-warning':'selective-secondary',role:'status'},h('strong',null,'次要關鍵字尚未設定'),h('p',null,'這個條目開啟了次要條件。即使主關鍵字命中，舞臺仍會排除它。你可以補填次要關鍵字、明確關閉此條目的次要條件，或保留原設定。'),v.entry.secondaryChoice==='keep'?h('p',null,'已選擇保留原設定；這不代表條目一定會觸發。'):null,h('div',{className:'csscean-row'},h('button',{className:'csscean-button',disabled:busy,onClick:()=>document.querySelector('[data-editor=secondary-keys]')?.focus()},'填寫次要關鍵字'),h('button',{className:'csscean-button',disabled:busy,onClick:()=>editEntry('secondaryChoice','keep')},'保留原設定')),h('p',{className:'csscean-muted'},'這裡只修改草稿；按「保存目前修改」才建立新版本。')):null,h('label',null,h('input',{type:'checkbox',checked:v.entry.enabled,onChange:e=>editEntry('enabled',e.target.checked)}),' '+t('enabled')),fieldLabel('content',h('textarea',{className:'csscean-body',value:v.entry.content,onChange:e=>editEntry('content',e.target.value),'data-editor':'entry-content'})),
          h('details',{'data-details':'advanced'},h('summary',null,t('advanced')),h('p',{className:'csscean-muted'},t('mergeHint')),h('textarea',{className:'csscean-code csscean-mono','aria-label':t('advanced'),value:v.entry.extra,onChange:e=>editEntry('extra',e.target.value)}),h('details',null,h('summary',null,t('originalJSON')),h('pre',null,json(v.entry.base)))),
          h('div',{className:'csscean-row csscean-footer'},h('button',{className:'csscean-button',disabled:busy,onClick:()=>go('book')},t('cancel')),h('span',{className:'csscean-spacer'}),v.entry.id?h('button',{className:'csscean-button csscean-danger',disabled:busy,onClick:()=>confirm(t('deletePrompt'),()=>run(()=>mutate('book_delete',{entry_id:v.entry.id},'book')))},t('deleteEntry')):null)):null;
        const field=h('section',{className:'csscean-box csscean-view','data-view':'field'},sectionTitle(t('field_'+v.field),'overview'),fieldLabel('fields',h('select',{value:v.field,onChange:e=>{const key=e.target.value;guard(()=>setV({field:key,text:v.doc.card.data[key]??''}));}},...cardFields.map(key=>h('option',{key,value:key},t('field_'+key))))),h('textarea',{className:'csscean-body',value:v.text,onChange:e=>setV({text:e.target.value}),'aria-label':t('field_'+v.field),'data-editor':'field'}),h('div',{className:'csscean-row csscean-footer'},h('button',{className:'csscean-button',disabled:busy,onClick:()=>go('overview')},t('cancel'))));
        const config=h('section',{className:'csscean-box csscean-view','data-view':'config'},sectionTitle(t('config'),'book'),h('p',{className:'csscean-muted'},t('mergeHint')),h('textarea',{className:'csscean-code csscean-mono',value:v.config,onChange:e=>setV({config:e.target.value}),'aria-label':t('config')}),h('div',{className:'csscean-row csscean-footer'},h('button',{className:'csscean-button',disabled:busy,onClick:()=>go('book')},t('cancel'))));
        const history=h('section',{className:'csscean-box csscean-view','data-view':'history'},sectionTitle(t('history'),'overview'),h('div',{className:'csscean-row'},button('history',async()=>setV({output:json(await call('history',{document_id:v.doc.id}))})),fieldLabel('target',h('input',{value:v.target,inputMode:'numeric',onChange:e=>setV({target:e.target.value})})),button('diff',async()=>setV({output:json(await call('diff',{document_id:v.doc.id,from:Number(v.target),to:v.doc.revision}))})),h('button',{className:'csscean-button csscean-danger',disabled:busy,onClick:()=>confirm(t('rollbackPrompt'),()=>run(()=>mutate('rollback',{to:Number(v.target)},'history')))},t('rollback'))));
        const picker=h('section',{className:'csscean-box csscean-view','data-view':'picker'},sectionTitle(t('chooseCard'),'overview'),h('div',{className:'csscean-row'},h('strong',null,t('workCards')),h('button',{className:'csscean-button',disabled:busy||!ready,onClick:()=>guard(()=>ctx.layout.selectPanel('local-cardstudio-scean-library'))},t('externalCards'))),h('p',{className:'csscean-muted'},'選定後會固定綁定此對話；之後要改另一張卡，請另開對話。原始卡片來源保持唯讀。'),nav('createCard',()=>setV({route:'create',createName:'',createFormat:'v3'})),h('section',{className:'csscean-box'},h('h3',null,t('documents')),copies(v.documents,async offset=>setV({documents:await call('documents',{offset})})),h('details',{'data-details':'all',open:v.allOpen,onToggle:e=>{const open=e.currentTarget.open;if(open===state.current.allOpen)return;setV({allOpen:open});if(open)run(()=>refreshAll(0));}},h('summary',null,t('allDocuments')),v.allOpen?copies(v.allDocuments,refreshAll):null)),h('details',{'data-details':'import-working'},h('summary',null,'匯入工作卡副本'),h('section',{className:'csscean-box'},h('h3',null,t('files')),h('select',{'aria-label':t('files'),value:v.chosen,onChange:e=>setV({chosen:e.target.value})},h('option',{value:''},'—'),...v.files.map(file=>h('option',{key:file,value:file},file))),h('div',{className:'csscean-row'},h('select',{'aria-label':t('importType'),value:v.type,onChange:e=>setV({type:e.target.value})},h('option',{value:'card'},t('card')),h('option',{value:'worldbook'},t('worldbook'))),h('button',{className:'csscean-button',disabled:busy||!ready||!v.chosen,onClick:()=>guard(()=>run(async()=>{const result=await call('import',{path:v.chosen,type:v.type});await read(result.id);}))},t('import'))),h('p',{className:'csscean-muted'},'匯出成功後會由此瀏覽器下載；Host 成品仍保留。'),h('p',{className:'csscean-muted csscean-path'},controller.root+'/imports'),h('input',{type:'file',accept:'.json,.png',ref:fileInput,style:{display:'none'},onChange:e=>{const file=e.target.files?.[0];e.target.value='';if(file)uploadFile(file);}}),
              h('div',{className:'csscean-drop',role:'button',tabIndex:busy||!ready?-1:0,'aria-disabled':busy||!ready,'data-drag':drag,onClick:()=>{if(!busy&&ready)fileInput.current?.click();},onKeyDown:e=>{if((e.key==='Enter'||e.key===' ')&&!busy&&ready){e.preventDefault();fileInput.current?.click();}},onDragOver:e=>{e.preventDefault();if(!busy&&ready)setDrag(true);},onDragLeave:()=>setDrag(false),onDrop:e=>{e.preventDefault();setDrag(false);if(busy||!ready)return;const files=[...e.dataTransfer.files];if(files.length!==1){notify(new Error(t('oneFile')));return;}uploadFile(files[0]);}},t('dropHint')),
              upload?h('div',null,h('p',null,upload.name+' · '+upload.percent+'%'),h('progress',{max:100,value:upload.percent}),h('button',{className:'csscean-button',onClick:()=>{if(uploadRef.current)uploadRef.current.cancelled=true;}},t('cancel'))):null)));
        const confirmation=dialog?h('div',{className:'csscean-overlay'},h('section',{ref:dialogRef,role:'dialog','aria-modal':true,'aria-labelledby':'csscean-confirm-title',className:'csscean-dialog csscean-box',onKeyDown:e=>{if(e.key==='Escape'){e.preventDefault();setDialog(null);}if(e.key==='Tab'){const buttons=[...dialogRef.current.querySelectorAll('button')],index=buttons.indexOf(document.activeElement);e.preventDefault();buttons[(index+(e.shiftKey?-1:1)+buttons.length)%buttons.length].focus();}}},h('h3',{id:'csscean-confirm-title'},t('confirmTitle')),h('p',null,dialog.message),h('div',{className:'csscean-row'},h('button',{className:'csscean-button',onClick:()=>setDialog(null)},t('keepEditing')),dialog.guard?h('button',{className:'csscean-button csscean-primary',disabled:busy||!ready,onClick:async()=>{const ok=await run(saveCurrent);if(ok&&valid()&&dialogState.current===dialog&&!isDirty(state.current)){setDialog(null);dialog.fn();}}},t('saveSwitch')):null,h('button',{className:'csscean-button',disabled:busy,onClick:()=>{const fn=dialog.fn;if(dialog.guard)discardDraft();setDialog(null);fn();}},t(dialog.guard?'discardSwitch':'continue'))))):null;
        if(surface!=='editor'){
          const title=v.doc?.card.data.name||'你的下一個世界',workDisabled=busy||!ready||v.doc?.type!=='card'||isDirty(v)||!rosterHandoffReady(v)||!v.presetRecord||!!v.presetConflict||!!v.presetAttempt;
          const conversationSettled=id=>{if(id===sessionId&&valid()&&controller.current?.id===id){setV({workspaceRefreshTick:(state.current.workspaceRefreshTick??0)+1});
            // A pending AI review may have just completed: re-read review status locally (no model call).
            const pending=state.current.workPreparation;if(pending&&pending.prepared!==true&&!state.current.workReviewAutoBusy)setTimeout(()=>{const now=state.current.workPreparation;if(!valid()||!now||now.prepared===true||isDirty(state.current))return;
              // R1: the Agent may have closed readiness gaps in a new revision; re-check the newest saved version.
              const stale=now.key!==workPreparationKey(state.current)||(now.readiness&&!now.readiness.ready);setV({workReviewAutoBusy:true});void run(async()=>{if(stale)await refresh({restore:true});await prepareWork();}).finally(()=>setV({workReviewAutoBusy:false}));},1200);}};
          const cancelEntry=()=>{setV({entryIntent:null,workspaceIntent:null,architectBase:null,architectDraft:null,architectRevision:null});setWorkspaceOverlay(null);};
          const move=panel=>guard(()=>{setV({entryIntent:null,workspaceIntent:null});ctx.layout.selectPanel(panel);});
          const openOverlay=kind=>guard(()=>{setV({workspaceIntent:['create','picker'].includes(kind)?kind:null,entryIntent:['create','picker'].includes(kind)?entryNavigation.begin(sessionId,kind):null});setWorkspaceOverlay(kind);if(kind==='create')setV({route:'create',createName:'',createFormat:'v3'});if(kind==='picker')void run(async()=>{setV({route:'picker'});await lists();});if(kind==='settings')setV({route:'stage'});if(kind==='architect')void run(readArchitect);});
          const begin=kind=>guard(()=>run(async()=>{
            if(cardBound){
              const workspace=ctx.workspaces.list.getSnapshot().items.find(row=>row.sessionIds.includes(sessionId));
              if(!workspace)throw new Error('請先在 DSH 選定這個製卡工作區，再建立新的創作對話。');
              const id=await ctx.sessions.create({workspaceId:workspace.workspaceId});
              viewCache.set(id,createEditorView({workspaceIntent:kind,entryIntent:entryNavigation.begin(id,kind),route:kind==='create'?'create':'picker',createName:'',createFormat:'v3'}));
              ctx.uiWorkspace.openSession(id);return;
            }
            setWorkspaceOverlay(kind);setV({workspaceIntent:kind,entryIntent:entryNavigation.begin(sessionId,kind),route:kind==='create'?'create':'picker',createName:'',createFormat:'v3'});if(kind==='picker')await lists();
          }));
          const action=(label,onClick,attributes={})=>h('button',{type:'button',className:'sw-button',onClick,...attributes},label);
          const appearanceButton=action('設定',()=>setAppearanceOpen(true),{'data-scean-settings-open':true,className:'sw-button scean-settings-open'});
          const nav=h('nav',{className:'product-nav','aria-label':'SCEAN'},action(h(React.Fragment,null,h('span',{className:'brand-mark'},'S'),'SCEAN'),()=>move('local-scean-home'),{className:'sw-button brand'}),h('div',{className:'nav-links'},action('書架',()=>move('local-scean-home'),{'data-product-screen':'home',className:'sw-button'+(surface==='home'?' active':'')}),action('創作',()=>v.doc?move('local-scean-studio'):openOverlay('picker'),{'data-product-screen':'studio',className:'sw-button'+(surface==='studio'?' active':'')}),action('舞台',()=>guard(openStage),{'data-product-screen':'stage'})),surface==='home'?appearanceButton:null);
          // SCEAN v2 product layer: one pipeline (創作 → 檢查 → AI 審閱 → 劇本 → 演出) shared by 作品 and 創作.
          const prep=v.workPreparation,prepCurrent=!!prep&&prep.key===workPreparationKey(v),reviewed=prepCurrent&&prep.prepared===true,published=workPublicationCurrent(v);
          // R1: gaps from the shared readiness contract, in author language.
          const peek=v.readinessPeek&&v.readinessPeek.documentId===v.doc?.id&&v.readinessPeek.revision===v.doc?.revision?v.readinessPeek.readiness:null;
          const gapSource=prepCurrent?prep.readiness:peek,gaps=gapSource&&!gapSource.ready?gapSource.items.filter(i=>i.status==='missing'):[];
          const gapAsk=gaps.length?'請先用開演檢查（cardstudio_scean_readiness）補齊：'+gaps.map(g=>g.title).join('、')+'。需要我決定的創作選擇再問我；補齊並保存後，請審閱這份作品。':'請審閱這份作品';
          const gapList=gaps.length?h('div',{className:'sw2-gaps','data-scean-gaps':true},h('p',{className:'small'},'還缺這些演出必需的設定（助理可以自己補齊）：'),h('ul',{className:'small'},gaps.map(g=>h('li',{key:g.id},h('strong',null,g.title),'：',g.detail))),action('複製給助理的請求',()=>copyText(gapAsk),{className:'sw-button primary'})):null;
          const pipeline=[['創作',!!v.doc],['檢查',prepCurrent],['AI 審閱',reviewed],['劇本',published],['演出',!!v.sceanRun]];
          const copyText=text=>{try{void navigator.clipboard?.writeText(text);}catch{}};
          const pipelineView=h('ol',{className:'sw2-pipeline','aria-label':'作品進度'},pipeline.map(([label,done],i)=>h('li',{key:label,className:done?'done':pipeline.slice(0,i).every(x=>x[1])?'now':''},h('span',null,String(i+1)),label)));
          // A new work is a new creation conversation; land on 作品 with the start choices.
const SAMPLE_PATH='imports/SCEAN 範例｜放學後的天台.json';
          // 試玩範例故事: the bundled sample goes through the ordinary import, then the existing direct start
          // (no script save, so no AI review and no model call before playing). One Seed per conversation:
          // a conversation that already has a work opens a new one first and continues there.
          const importSample=()=>run(async()=>{const result=await call('import',{path:SAMPLE_PATH,type:'card'});await read(result.id);setV({quickStart:'pending'});});
          const startSample=()=>{if(v.doc){try{sessionStorage.setItem('scean.quick.sample','1');}catch{}startAnother();}else void importSample();};
          const startAnother=(portableIntent=null)=>guard(()=>run(async()=>{const workspace=ctx.workspaces.list.getSnapshot().items.find(row=>row.sessionIds.includes(sessionId));if(!workspace)throw new Error('請先在 DSH 選定這個製卡工作區，再開始新作品。');const id=await ctx.sessions.create({workspaceId:workspace.workspaceId});if(portableIntent)sessionStorage.setItem(portableIntentKey(id),JSON.stringify(portableIntent));ctx.uiWorkspace.openSession(id);ctx.layout.selectPanel('local-scean-home');}));
          const PORTABLE_ACK='export-private-script-asset';
          const PORTABLE_BYTES=32*1024*1024;
          const portableBytes=async(file,max=PORTABLE_BYTES)=>{
            if(!file||file.size<1||file.size>max)throw new Error('請選擇有效的檔案（上限 '+(max/1024/1024)+' MiB）。');
            const bytes=new Uint8Array(await file.arrayBuffer()), blocks=[];
            for(let i=0;i<bytes.length;i+=0x8000)blocks.push(String.fromCharCode(...bytes.subarray(i,i+0x8000)));
            return btoa(blocks.join(''));
          };
          const savePortable=(asset,format)=>{
            const mime=format==='png'?'image/png':'application/json';
            if(!asset?.bytesBase64||asset.mediaType!==mime)throw new Error('舞台沒有回傳有效的劇本檔案。');
            const bytes=Uint8Array.from(atob(asset.bytesBase64),ch=>ch.charCodeAt(0));
            const url=URL.createObjectURL(new Blob([bytes],{type:mime})),a=document.createElement('a');
            a.href=url;a.download=(asset.name||'SCEAN 劇本.'+format).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_');
            document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);
          };
          const portableIntentKey=id=>'scean.portable.intent.'+id;
          const portableId=()=>globalThis.crypto?.randomUUID?.()??('portable-'+Date.now()+'-'+Math.random().toString(36).slice(2));
          const requireFresh=()=>!!(state.current.doc?.id||controller.selectionStatus?.document_id);
          const portableOpen=result=>{window.dispatchEvent(new CustomEvent('scean:open',{detail:{authoringSessionId:sessionId,documentId:result.documentId,scriptId:result.scriptId}}));ctx.layout.selectPanel('local-scean');};
          const openPortableAsset=assetId=>{
            if(requireFresh()){startAnother({assetId,requestId:portableId()});return;}
            portableDialog('restore',{assetId});
          };
          React.useEffect(()=>{
            if(surface!=='home'||busy||controller.phase!=='ready'||!valid())return;
            let intent;
            try{const raw=sessionStorage.getItem(portableIntentKey(sessionId));if(!raw)return;intent=JSON.parse(raw);sessionStorage.removeItem(portableIntentKey(sessionId));}catch{return;}
            if(intent?.assetId&&!requireFresh())portableDialog('restore',intent);
            else if(intent?.revisions?.length&&typeof intent.documentId==='string')portableDialog('export',{document_id:intent.documentId},intent.revisions);
          },[surface,busy,controller.phase,sessionId]);
          // A native modal keeps the file input out of shared Studio state and never persists file bytes.
          const portableDialog=(kind,source={},revisions=[])=>{
            if(!valid()||lock.current||document.querySelector('[data-scean-portable-dialog]'))return;
            const isExport=kind==='export', fromLibrary=kind==='restore', opener=document.activeElement, dialog=document.createElement('dialog');
            dialog.className='csscean-dialog csscean-box';
            dialog.dataset.sceanPortableDialog=kind;
            dialog.setAttribute('aria-label',isExport?'匯出劇本':'匯入劇本');
            dialog.style.cssText='width:min(92vw,36rem);max-height:85dvh;overflow:auto;background:Canvas;color:CanvasText';
            const add=(tag,text,parent=dialog)=>{const el=document.createElement(tag);if(text)el.textContent=text;parent.append(el);return el;};
            const row=(label)=>{const p=add('p');return add('label',label+' ',p);};
            const choice=(label,options)=>{const select=add('select',null,row(label));for(const [value,text] of options)add('option',text,select).value=value;return select;};
            add('h3',isExport?'匯出劇本':fromLibrary?'建立劇本工作副本':'匯入劇本');
            add('p',isExport?'劇本包含完整作者資料，也可能含幕後設定及劇透。不會包含任何演出進度。':fromLibrary?'從已收藏的劇本建立獨立工作副本，可以接著編輯或開新演出。':'選擇 SCEAN 劇本 PNG 或 JSON。一般酒館角色卡請使用「匯入角色卡」。');
            const revision=revisions.length>1?choice('劇本版本',revisions.map(r=>[r.scriptId,'r'+r.revision+' · '+(r.title||'已保存劇本')])):null;
            const format=isExport?choice('格式',[['png','PNG 封面'],['json','JSON 資料']]):null;
            const destination=!isExport&&!fromLibrary?choice('匯入方式',[['library','收藏至素材庫'],['working','建立可編輯的工作副本']]):null;
            const fileRow=fromLibrary?null:row(isExport?'PNG 封面（可選，預設沿用作品封面）':'劇本檔案');
            const file=fileRow?add('input',null,fileRow):null;if(file){file.type='file';file.accept=isExport?'.png,image/png':'.png,.json,image/png,application/json';file.required=!isExport;}
            if(format)format.onchange=()=>{fileRow.parentNode.hidden=format.value!=='png';};
            let ack;
            if(isExport){const label=row('我了解完整劇本可能含未公開作者資料');ack=add('input',null,label);ack.type='checkbox';}
            const info=add('p');info.setAttribute('role','status');
            const buttons=add('div');buttons.className='csscean-row';
            const cancel=add('button','關閉',buttons), submit=add('button',isExport?'下載劇本':'匯入劇本',buttons);
            for(const button of [cancel,submit]){button.type='button';button.className='csscean-button';}
            submit.classList.add('csscean-primary');
            let pending=false,lastFile=null,lastDestination=null,requestId=null;
            cancel.onclick=()=>dialog.close();
            dialog.addEventListener('cancel',event=>{if(pending)event.preventDefault();});
            dialog.addEventListener('close',()=>{dialog.remove();if(opener?.isConnected)opener.focus();},{once:true});
            submit.onclick=()=>void (async()=>{
              if(pending||!valid()||lock.current)return;
              if(isExport&&!ack.checked){info.textContent='請先確認劇本可包含未公開作者資料。';ack.focus();return;}
              if(!isExport&&!fromLibrary&&!file.files?.length){info.textContent='請先選擇劇本檔案。';file.focus();return;}
              pending=true;cancel.disabled=true;submit.disabled=true;info.textContent=isExport?'正在封裝劇本…':'正在驗證並匯入劇本…';
              try{
                if(isExport){
                  const script_id=revision?.value||revisions[0]?.scriptId||source.script_id,formatValue=format.value;
                  const cover_base64=formatValue==='png'&&file.files?.[0]?await portableBytes(file.files[0],8*1024*1024):undefined;
                  const result=await controller.sceanControl({mode:'portableExport',...source,...(script_id?{script_id}:{}),format:formatValue,acknowledgement:PORTABLE_ACK,...(cover_base64?{cover_base64}:{})},sequence);
                  if(valid()&&dialog.open){savePortable(result,formatValue);info.textContent='已下載劇本。';}
                }else{
                  const picked=file?.files[0],target=fromLibrary?'working':destination.value;
                  const needsSession=target==='working'&&requireFresh();
                  if(fromLibrary&&needsSession){dialog.close();openPortableAsset(source.assetId);return;}
                  if(!requestId||lastFile!==picked||lastDestination!==target){lastFile=picked;lastDestination=target;requestId=source.requestId??portableId();}
                  const bytes=picked?{name:picked.name,bytes_base64:await portableBytes(picked)}:{asset_id:source.assetId};
                  const result=await controller.sceanControl({mode:'portableImport',destination:needsSession?'library':target,...bytes,request_id:requestId},sequence);
                  if(needsSession&&result.assetId&&valid()){dialog.close();openPortableAsset(result.assetId);return;}
                  if(!valid()||!dialog.open)return;
                  await loadWorks();
                  info.textContent=result.alreadyPresent?'《'+result.title+'》已在素材庫，未重複收藏。':'已匯入《'+result.title+'》。';
                  submit.hidden=true;if(file)file.disabled=true;if(destination)destination.disabled=true;
                  if(result.assetId&&target==='library'){
                    const restore=add('button','建立工作副本／開演',buttons);restore.type='button';restore.className='csscean-button';
                    restore.onclick=()=>{dialog.close();openPortableAsset(result.assetId);};
                  }
                  if(result.documentId&&target==='working'){
                    const edit=add('button','繼續編輯',buttons);edit.type='button';edit.className='csscean-button csscean-primary';
                    edit.onclick=()=>{dialog.close();guard(()=>void run(async()=>{await read(result.documentId);ctx.layout.selectPanel('local-scean-studio');}));};
                  }
                  if(result.documentId&&result.scriptId&&target==='working'){
                    const play=add('button','前往舞台開新演出',buttons);play.type='button';play.className='csscean-button';
                    play.onclick=()=>{dialog.close();guard(()=>void run(async()=>{await read(result.documentId);portableOpen(result);}));};
                  }
                }
              }catch(error){if(dialog.open)info.textContent=error?.message??'無法完成劇本操作。';}
              finally{pending=false;cancel.disabled=false;submit.disabled=false;}
            })();
            document.body.append(dialog);dialog.showModal();
          };
const startCard=(key,heading,copy,onClick)=>h('button',{key,type:'button',className:'sw2-start','data-scean-home-action':key,disabled:busy||controller.phase!=='ready',onClick},h('strong',null,heading),h('span',null,copy));
          // R2 書架: the product home is organised by works and performances, not by DSH conversations.
          const ago=iso=>{const t=Date.parse(iso??'');if(!Number.isFinite(t))return '';const m=Math.round((Date.now()-t)/60000);return m<1?'剛剛':m<60?m+' 分鐘前':m<1440?Math.round(m/60)+' 小時前':Math.round(m/1440)+' 天前';};
          const shelf=(works?.works??[]).map(w=>({...w,lastRun:w.runs[0]??null,owner:w.sessions.includes(sessionId)?sessionId:w.sessions.at(-1)})).sort((a,b)=>String(b.lastRun?.updatedAt??b.savedAt).localeCompare(String(a.lastRun?.updatedAt??a.savedAt)));
          const latest=shelf.filter(w=>w.lastRun).sort((a,b)=>String(b.lastRun.updatedAt).localeCompare(String(a.lastRun.updatedAt)))[0]??null;
          const goWork=(work,panel,runId)=>guard(()=>{const ticket=++shelfNavigationTicket;setV({entryIntent:null,workspaceIntent:null});
            const fire=()=>{if(panel==='local-scean')window.dispatchEvent(new CustomEvent('scean:open',{detail:{authoringSessionId:work.owner,documentId:work.documentId,...(runId?{runId}:{})}}));ctx.layout.selectPanel(panel);};
            const activeOwner=()=>{const rows=Object.values(ctx.sessions.list.getSnapshot().byId).filter(r=>(r.retainedBy?.mainView??0)>0);return rows.length===1?rows[0].id:null;};
            if(work.owner===sessionId&&activeOwner()===work.owner){fire();return;}
            ctx.uiWorkspace.openSession(work.owner);let tries=0;const wait=()=>{if(ticket!==shelfNavigationTicket)return;if(activeOwner()===work.owner){setTimeout(()=>{if(ticket===shelfNavigationTicket&&activeOwner()===work.owner)fire();},150);return;}if(++tries>40){if(valid())setWorks(w=>({...w,error:'未能切換至作品的對話，沒有開啟演出。'}));return;}setTimeout(wait,50);};wait();});
          const exportShelfWork=work=>{
            if(work.owner===sessionId){portableDialog('export',{document_id:work.documentId},work.scripts);return;}
            guard(()=>{
              try{sessionStorage.setItem(portableIntentKey(work.owner),JSON.stringify({documentId:work.documentId,revisions:work.scripts}));}
              catch(error){notify(error);return;}
              ctx.uiWorkspace.openSession(work.owner);
              ctx.layout.selectPanel('local-scean-home');
            });
          };
          const showPortableLibrary=()=>void run(async()=>{
            const value=await controller.sceanControl({mode:'portableLibrary'},sequence);
            if(!valid())return;
            const dialog=document.createElement('dialog'),opener=document.activeElement;
            dialog.className='csscean-dialog csscean-box';dialog.dataset.sceanPortableDialog='library';
            dialog.setAttribute('aria-label','已收藏劇本');dialog.style.cssText='width:min(92vw,36rem);max-height:85dvh;overflow:auto;background:Canvas;color:CanvasText';
            const add=(tag,text,parent=dialog)=>{const el=document.createElement(tag);if(text)el.textContent=text;parent.append(el);return el;};
            add('h3','已收藏劇本');add('p','從素材庫建立工作副本，不影響原本收藏的檔案或其他作品。');
            const assets=value?.assets??[];
            if(!assets.length)add('p','目前沒有已收藏的劇本。請使用「匯入劇本」加入 PNG 或 JSON。');
            else{const list=add('ul');for(const asset of assets){const li=add('li',null,list);const b=add('button',asset.title||'未命名劇本',li);b.type='button';b.className='csscean-button';b.disabled=!!asset.error||typeof asset.assetId!=='string';b.onclick=()=>{dialog.close();openPortableAsset(asset.assetId);};if(asset.error)add('small',' 檔案無法讀取',li);else add('small',' '+String(asset.format||'').toUpperCase()+' · '+String(asset.assetId).slice(0,8),li);}}
            const close=add('button','關閉');close.type='button';close.className='csscean-button';close.onclick=()=>dialog.close();
            dialog.addEventListener('close',()=>{dialog.remove();if(opener?.isConnected)opener.focus();},{once:true});
            document.body.append(dialog);dialog.showModal();
          });
          const runRow=(work,run)=>h('li',{key:run.runId,className:'sw3-run'},h('div',null,h('strong',null,(run.playerName?run.playerName+' 的故事':'未命名演出')),h('span',{className:'muted small'},[run.turnCount+' 段',run.clockLabel,ago(run.updatedAt)].filter(Boolean).join(' · ')),run.excerpt?h('p',{className:'sw3-excerpt'},'…'+run.excerpt):null),action('繼續',()=>goWork(work,'local-scean',run.runId),{className:'sw-button small primary','data-scean-run-open':run.runId}));
          const workCard=work=>{const open=worksOpen===work.documentId,playable=work.scripts.length>0||work.runs.length>0;
            return h('article',{key:work.documentId,className:'sw3-work'+(work.owner===sessionId?' is-current':''),'data-scean-work':work.documentId},
              h('div',{className:'sw3-work-head'},h('div',{className:'sw3-cover','aria-hidden':true},work.title.slice(0,1)),h('div',null,h('h3',null,work.title),h('p',{className:'muted small'},[playable?(work.runs.length?work.runs.length+' 場演出':'劇本已保存，尚未開演'):'創作中',work.lastRun?'上次 '+ago(work.lastRun.updatedAt):'保存於 '+ago(work.savedAt)].join(' · ')))),
              work.lastRun?.excerpt?h('p',{className:'sw3-excerpt'},'…'+work.lastRun.excerpt):null,
              h('div',{className:'sw3-actions'},work.lastRun?action('繼續演出',()=>goWork(work,'local-scean',work.lastRun.runId),{className:'sw-button primary small'}):playable?action('開演',()=>goWork(work,'local-scean'),{className:'sw-button primary small'}):null,
                action(playable?'修改作品':'繼續創作',()=>goWork(work,'local-scean-studio'),{className:'sw-button small'+(playable?'':' primary')}),
                work.scripts.length?action('匯出劇本',()=>exportShelfWork(work),{className:'sw-button small','data-scean-portable-export':true,disabled:busy||controller.phase!=='ready'}):null,
                work.runs.length>1||(work.runs.length&&work.scripts.length)?action(open?'收起演出':'所有演出',()=>setWorksOpen(open?null:work.documentId),{className:'sw-button small ghost','aria-expanded':String(open)}):null),
              open?h('ul',{className:'sw3-runs'},work.runs.map(run=>runRow(work,run)),playable?h('li',{className:'sw3-run sw3-run-new'},h('span',{className:'muted small'},'用同一份劇本再開一場，不影響既有演出。'),action('開一場新的演出',()=>goWork(work,'local-scean'),{className:'sw-button small'})):null):null);};
          const home=h('div',{className:'home-body sw3-home','data-scean-shelf':true},
            h('header',{className:'sw3-head'},h('div',null,h('p',{className:'eyebrow'},'SCEAN 舞台'),h('h1',null,'你的書架'),h('p',{className:'muted'},'你寫的故事和進行中的演出都在這裡。')),
              h('div',{className:'sw3-starts'},action('＋ 開始新故事',()=>begin('create'),{className:'sw-button primary','data-scean-home-action':'create',disabled:busy||controller.phase!=='ready'}),action('試玩範例',startSample,{className:'sw-button','data-scean-home-action':'sample',disabled:busy||controller.phase!=='ready'}),action('匯入角色卡',()=>begin('picker'),{className:'sw-button','data-scean-home-action':'edit',disabled:busy||controller.phase!=='ready'}),action('匯入劇本',()=>portableDialog('import'),{className:'sw-button','data-scean-home-action':'portable-import',disabled:busy||controller.phase!=='ready'}),action('已收藏劇本',showPortableLibrary,{className:'sw-button','data-scean-home-action':'portable-library',disabled:busy||controller.phase!=='ready'}))),
            latest?h('section',{className:'sw3-hero','data-scean-continue':true},h('p',{className:'eyebrow'},'繼續讀'),h('h2',null,latest.title),h('p',{className:'muted small'},[(latest.lastRun.playerName?latest.lastRun.playerName+' 的故事':null),latest.lastRun.turnCount+' 段',latest.lastRun.clockLabel,ago(latest.lastRun.updatedAt)].filter(Boolean).join(' · ')),latest.lastRun.excerpt?h('blockquote',null,'…'+latest.lastRun.excerpt):null,action('繼續閱讀',()=>goWork(latest,'local-scean',latest.lastRun.runId),{className:'sw-button primary','data-scean-home-continue':true})):null,
            shelf.length?h('section',{className:'sw3-shelf','aria-label':'作品'},h('div',{className:'sw3-shelf-head'},h('h2',null,'作品'),h('span',{className:'muted small'},shelf.length+' 部')),h('div',{className:'sw3-grid'},shelf.map(workCard)))
              :works?h('section',{className:'sw2-starts','data-region':'home.main'},startCard('sample','試玩範例故事','一部放學後的校園小謎團。不用設定，直接開始玩；之後也能拿來當範本修改。',startSample),startCard('create','和 AI 一起創作','說出角色、關係或世界的雛形，助理會整理成可演出的作品。',()=>begin('create')),startCard('edit','使用角色卡開始','匯入 PNG／JSON 角色卡。匯入後可以直接試玩，或和 AI 一起修改後再開演。',()=>begin('picker')),cardBinding?.legacy_document_id?startCard('legacy','沿用這個對話原本的卡','此對話先前選過工作卡，確認後即可繼續。',()=>choose(cardBinding.legacy_document_id)):null)
              :h('p',{className:'muted',role:'status'},'正在讀取書架…'),
            works?.error?h('p',{role:'alert',className:'muted small'},'書架暫時讀不到：'+works.error+'。',action('重新讀取',()=>void loadWorks(),{className:'sw-button small'})):null,
            works&&!works.stageAvailable&&shelf.length?h('p',{className:'muted small'},'舞台服務暫時沒有回應，演出資訊稍後會出現。'):null,
            h('section',{className:'sw2-tools','data-region':'home.more'},h('span',{className:'eyebrow'},'進階工具'),action('角色卡管理庫',()=>move('local-cardstudio-scean-library')),action('素材中途站',()=>move('local-cardstudio-scean-materials')),action('進階編輯室',()=>move('local-cardstudio-scean'))));
          const prompts=['改寫開場，讓第一句更抓人','新增一位配角，並寫進角色名冊','替這部作品設定故事時間與時段','整理世界設定，標出哪些是公開的','檢查每個角色的說話方式是否一致'];
          // R1 開演: one explicit author action. The assistant closes system gaps and reviews;
          // the page prepares the exact saved version, and when that version has passed review it
          // saves the fixed script and opens the stage. Nothing is published without this click.
          const GAP_LABEL={opening:'開場',roster:'登場角色',character_cognition:'角色一開始知道的事',saved_card:'保存的作品'};
          const rStatus=(prepCurrent?prep?.readiness?.items:null)??peek?.items??[],reviewState=reviewed?'done':prepCurrent&&prep?.review?.status==='completed'&&prep.review.verdict==='needs_changes'?'changes':prepCurrent&&!gaps.length?'waiting':'idle';
          const steps=[
            ...(['opening','roster','character_cognition'].map(id=>{const it=rStatus.find(x=>x.id===id);return {label:GAP_LABEL[id],state:!prepCurrent&&!peek?'unknown':!it||it.status==='ok'?'done':'todo'};})),
            {label:'系統檢查',state:prepCurrent&&!gaps.length?'done':'unknown'},
            {label:'AI 審閱',state:reviewState==='done'?'done':reviewState==='changes'?'todo':reviewState==='waiting'?'now':'unknown'},
            {label:'保存劇本並開演',state:published?'done':'unknown'}];
          const launch=()=>guard(()=>run(async()=>{
            if(isDirty(state.current))throw new Error('先保存目前的編輯，再準備開演。');
            await refresh({restore:true});await prepareWork();
            const p=state.current.workPreparation;
            if(p?.prepared===true&&p.key===workPreparationKey(state.current)){setV({launchIntent:null,launchNote:'正在保存劇本…'});const published=await publishWork();setV({launchNote:null});if(published)openStage();return;}
            setV({launchIntent:{at:Date.now(),tries:0},launchNote:null});
          }));
          const ask='請審閱這份作品';
          const launchCard=v.doc?h('section',{className:'sw3-launch'+(reviewed||published?' is-ready':''),'data-scean-readiness':true,'aria-label':'開演'},
            h('p',{className:'eyebrow'},'開演'),
            published&&!v.launchIntent?h('p',null,'劇本已保存。之後修改作品不會影響已開始的演出；想用新版本，再按一次「準備開演」。')
              :v.launchIntent?h('p',{className:'sw3-progress',role:'status'},gaps.length?'還差幾項由助理補齊。請在對話裡說一聲「'+ask+'」，助理補好、審閱完，這裡會自動接著保存並開演。':reviewState==='changes'?'審閱發現需要修改。請助理修正（說「'+ask+'」即可），修好後會自動繼續。':'正在等助理審閱這個版本。如果助理還沒開始，請在對話裡說「'+ask+'」。完成後會自動保存劇本並開演。')
              :h('p',{className:'muted small'},'和助理把故事談好之後，按一次「準備開演」。需要補的設定和審閱由助理處理，你只會在需要做選擇時被問到。'),
            artworkPanel,
          reviewIssuesPanel(),
            worldbookWarningPanel(true),
            h('ol',null,steps.map((st,k)=>h('li',{key:k,className:st.state},(st.state==='done'?'✓ ':st.state==='todo'?'• ':st.state==='now'?'… ':'○ ')+st.label))),
            gapSource?.workflow?.trial==='precheck_passed'&&gapSource.workflow.publish==='blocked'
              ?h('p',{className:'muted small'},'下列設定會擋住正式發布與開團，但不會擋住試玩；試玩仍會檢查目前版本。'):null,
            gaps.length?h('details',null,h('summary',{className:'small'},'待補的內容'),h('ul',{className:'small'},gaps.map(g=>h('li',{key:g.id},(GAP_LABEL[g.id]??g.title)+'：'+g.detail)))):null,
            h('div',{className:'sw2-row'},
              v.launchIntent?action('取消自動開演',()=>setV({launchIntent:null}),{className:'sw-button'}):action(published&&workPublicationCurrent(v)?'開演':'準備開演',()=>published&&workPublicationCurrent(v)?guard(openStage):launch(),{className:'sw-button primary','data-scean-step':'launch',disabled:busy||!ready||isDirty(v)}),
              v.launchIntent||gaps.length||reviewState==='changes'?action('複製「'+ask+'」',()=>copyText(ask),{className:'sw-button'}):null,
              action('先試玩目前版本',()=>guard(()=>run(startScean)),{className:'sw-button ghost small',title:'不保存劇本、不需審閱，用目前保存的版本直接開一場試玩'})),
            v.launchNote?h('p',{className:'sw3-progress',role:'status'},v.launchNote):null)
          :null;
          const rail=launchCard;
          // 作品外觀: an author choice stored in the card as a closed enum; Stage v2 applies it.
const themeNow=v.doc?.card?.data?.extensions?.scean?.presentationTheme??'neutral';
const setTheme=value=>guard(()=>run(async()=>{const data=state.current.doc.card.data,ext=data.extensions??{},scean=ext.scean;
  const patches=!data.extensions?[{op:'add',path:'/data/extensions',value:{scean:{presentationTheme:value}}}]:!scean?[{op:'add',path:'/data/extensions/scean',value:{presentationTheme:value}}]:[{op:Object.hasOwn(scean,'presentationTheme')?'replace':'add',path:'/data/extensions/scean/presentationTheme',value}];
  await mutate('patch',{patches});}));
const themePicker=v.doc?h('section',{className:'sw2-theme','aria-label':'作品外觀'},h('p',{className:'eyebrow'},'作品外觀'),h('div',{className:'sw2-row',role:'radiogroup','aria-label':'作品外觀'},[['neutral','中性'],['campus','校園'],['road','公路'],['fantasy','奇幻']].map(([value,label])=>action(label,()=>value!==themeNow&&setTheme(value),{key:value,role:'radio','aria-checked':String(value===themeNow),'data-scean-theme':value,className:'sw-button small'+(value===themeNow?' active':''),disabled:busy||isDirty(v)}))),h('p',{className:'muted small'},'舞台會用這個外觀呈現作品；玩家仍可在顯示設定改回中性。保存後的新劇本才會套用。')):null;
const promptList=v.doc?h('section',{className:'sw2-prompts','aria-label':'可以這樣請助理幫忙'},h('p',{className:'eyebrow'},'可以這樣請助理幫忙'),h('ul',null,prompts.map(text=>h('li',{key:text},h('span',null,text),action('複製',()=>copyText(text),{className:'sw-button small','aria-label':'複製：'+text}))))):null;
          const workbench=h(React.Fragment,null,h('section',{className:'page-heading'},h('div',null,h('p',{className:'eyebrow'},'創作'),h('h1',{'data-working-title':true},title),h('p',null,v.workPreparation&&!workPreparationCurrent(v)?'作品有更新，請重新檢查；舊劇本仍可開演。':'和助理對話來修改作品；「開演前」會帶你完成檢查、審閱與保存劇本。')),h('div',{className:'workspace-actions'},action('卡片與面板預覽',()=>openOverlay('preview'),{'data-workbench-preview':true,disabled:busy||!v.doc}),published?action('匯出劇本',()=>portableDialog('export',{document_id:v.doc.id,script_id:v.workPublication.scriptId}),{'data-scean-portable-export':true,disabled:busy||controller.phase!=='ready'}):null)),v.doc?h('div',{className:'studio-grid'},h('section',{className:'conversation'},h('div',{className:'binding'},h('span',{className:'dot'}),'此對話綁定「'+title+'」',h('span',null,'工作卡可自主修改 · 原始來源唯讀')),renderSlot?.('scean.studio.conversation',{onSettled:conversationSettled}),h('div',{className:'zone','data-region':'studio.bottom'},action('進階編輯室',()=>move('local-cardstudio-scean'),{'data-workbench-advanced':true}),action('故事架構師',()=>openOverlay('architect'),{'data-workbench-architect':true}),action('作品設定與完整 Preset',()=>openOverlay('settings'),{'data-workbench-settings':true}),action('回到原生對話',()=>move(null)),appearanceButton)),h('aside',{className:'studio-side'},rail,v.stageReceipt?h('div',{className:'review-receipt','data-stage-receipt':true,role:'status'},h('strong',null,workPublicationCurrent(v)?'已保存固定劇本':workPreparationCurrent(v)?'此版本已完成檢查':'準備進度'),h('p',null,v.stageReceipt)):null,h('section',{className:'zone','data-region':'studio.side'},h('div',{className:'small-cover','aria-hidden':true},h('span',null,'S'),h('i',null,'每個世界，都有自己的故事')),h('p',{className:'eyebrow'},'正在創作'),h('h2',null,title),h('p',{className:'muted small'},'工作卡 · 已保存 r'+v.doc.revision),h('div',{className:'mini-list'},...Object.entries({characters:'角色',settings:'世界設定',openings:'開場'}).map(([key,label])=>action(h(React.Fragment,null,label,h('b',null,savedContents[key].length)),()=>guard(()=>{setV({readSection:key});setWorkspaceOverlay('contents');}),{key,'data-work-count':key,disabled:busy||selectionStale}))),h('div',{className:'scope'},'這個對話只操作此張工作卡。',h('br'),'原始來源唯讀；完整 Preset 獨立保存，送往舞台時固定到新劇本。'),action('Preset 與名冊設定',()=>openOverlay('settings'),{'data-work-tab':'prepare'}),action('重新讀取保存版本',()=>guard(()=>run(()=>refresh({restore:true}))),{'data-editor-refresh':true,disabled:busy})),themePicker,promptList)):h('div',{className:'home-body workspace-empty'},h('p',null,'請先明確選定這個對話的工作卡。'),action('建立新卡',()=>begin('create')),action('選擇工作卡',()=>begin('picker')),appearanceButton));
          const overlayContent=workspaceOverlay==='create'?create:workspaceOverlay==='picker'?picker:workspaceOverlay==='preview'?cardPreview:workspaceOverlay==='contents'?contentReader:workspaceOverlay==='settings'?sceanPanel:workspaceOverlay==='architect'?architectPanel:null;
          const overlayTitle={create:'開始新故事',picker:'選定本對話的工作卡',preview:'卡片與面板預覽',contents:'已保存內容 · 唯讀',settings:'準備作品與保存設定',architect:'故事架構師 · 作者工作區'}[workspaceOverlay];
          return h('main',{className:'scean-workspace',...appearance.attributes,[surface==='home'?'data-scean-home':'data-scean-workbench']:true},h('style',null,css+workspaceCss+productAppearanceCss+productV2Css+shelfCss+studioReadingHeightCss),nav,h(productAppearance.Settings,{open:appearanceOpen,onClose:()=>setAppearanceOpen(false),appearance}),
            notice?h('p',{role:'alert',className:'workspace-notice'},notice):null,controller.phase!=='ready'?h('p',{role:'status',className:'workspace-notice'},'正在連線至本對話工作區；未保存內容仍保留。'):null,
            (selectionStale||v.workspaceRefreshPending)&&!(isDirty(v)||rosterDraftDirty(v))?h('div',{role:'status',className:'workspace-notice','data-studio-selection-refreshing':true},'工作卡在其他地方更新過，正在讀取最新保存版本…',action('立即讀取',()=>run(async()=>{await refresh({restore:true});setV({workspaceRefreshPending:false});}),{'data-workbench-refresh':true,disabled:busy})):selectionStale||v.workspaceRefreshPending?h('div',{role:'status',className:'workspace-notice','data-studio-selection-stale':true},'工作卡有較新的保存版本。你未保存的編輯仍保留，請先保存或複製，再重新讀取。',action('重新讀取保存版本',()=>guard(()=>run(async()=>{await refresh({restore:true});setV({workspaceRefreshPending:false});})),{'data-workbench-refresh':true,disabled:busy})):null,
            v.hydration?.status==='error'?h('div',{role:'alert',className:'workspace-notice','data-authoring-hydration-error':true},'工作卡已綁定；附加資料讀取失敗。',h('button',{type:'button',onClick:()=>setV({hydration:{...v.hydration,status:'pending'}})},'重試讀取附加資料')):v.hydration?.status==='pending'?h('p',{role:'status','data-authoring-hydration-pending':true},'工作卡已綁定；正在讀取附加資料。'):null,
            surface==='home'?home:workbench,
            overlayContent?h('div',{className:'workspace-modal','data-studio-saved-modal':workspaceOverlay==='contents'?true:undefined,onKeyDown:e=>{if(e.key==='Escape'){e.preventDefault();guard(()=>cancelEntry());}if(e.key==='Tab'){const nodes=[...workspaceModal.current.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]')].filter(n=>n.getClientRects().length);if(!nodes.length)return;const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}}},h('section',{ref:workspaceModal,className:'csscean-panel',role:'dialog','aria-modal':true,'aria-label':overlayTitle},h('header',{className:'workspace-modal-header'},h('h2',null,overlayTitle),action('關閉',()=>guard(()=>cancelEntry()),{'data-workspace-close':true})),notice?h('p',{role:'alert',className:'csscean-error'},notice):null,selectionStale?h('p',{role:'status',className:'csscean-warn'},'保存版本已變更。請關閉設定，比較草稿後重新讀取工作卡。'):null,h('fieldset',{disabled:busy,className:'csscean-editor-form','aria-busy':busy},overlayContent))):null,confirmation);
        }
        return h('div',{className:'csscean-panel csscean-editor-a'},h('style',null,css),h('div',{className:'csscean-shell'},
          selectionStale?h('section',{role:'alert',className:'csscean-box csscean-warn','data-w19-selection-conflict':true},h('p',null,'選卡或保存版本已變更，草稿仍保留。請先讀取新版再決定要保存的內容。'),v.route==='field'&&v.doc.id===selection.document_id?h('button',{'data-recover-draft':true,className:'csscean-button',disabled:busy||controller.phase!=='ready',onClick:()=>run(async()=>{const text=state.current.text,id=state.current.doc.id,field=state.current.field;await read(id,{select:false,route:'field'});setV({text,recoveryDiff:{field,saved:state.current.doc.card.data[field]??''}});})},'保留草稿並讀取新版'):null,h('button',{className:'csscean-button',disabled:busy,onClick:()=>guard(()=>run(async()=>{const list=await lists();if(list.selectedId)await read(list.selectedId,{select:false});else setV({doc:null,entry:null,sceanInspector:null});}))},'重新讀取目前選卡')):null,
          h('div',{className:'csscean-row csscean-head csscean-toolbar'},h('h2',null,'Card Studio · 編輯室'),h('span',{className:'csscean-spacer'}),h('button',{className:'csscean-button',disabled:busy,onClick:()=>guard(()=>ctx.layout.selectPanel(null))},t('back')),h('details',null,h('summary',null,'更多 ⋯'),h('div',{className:'csscean-row'},h('button',{className:'csscean-button',disabled:busy,onClick:()=>guard(()=>ctx.layout.selectPanel('local-cardstudio-scean-materials'))},t('materials')),h('button',{className:'csscean-button',disabled:busy,onClick:()=>guard(()=>ctx.layout.selectPanel('local-cardstudio-scean-library'))},t('externalCards')),h('button',{'data-editor-refresh':true,className:'csscean-button',disabled:busy||controller.phase!=='ready',onClick:()=>guard(()=>run(async()=>{discardDraft();await refresh({restore:true});},t('refreshing')))},t('refresh')),controller.phase==='error'?button('retry',()=>controller.retry(),false,false):null),h('p',{className:'csscean-muted',id:'studio-source-offer'},'SCEAN · AGPL-3.0-only · ',h('a',{href:'https://github.com/zeola0187/scean/tree/v1.7.0-local.stagev2.1.dsh022.3',target:'_blank',rel:'noopener noreferrer'},'穩定版原碼與授權')))),
          !cardBound?h('nav',{className:'csscean-row','aria-label':'創作入口'},h('button',{'data-product-entry':'create',className:'csscean-button',disabled:busy||!ready,onClick:()=>guard(()=>setV({route:'create',createName:'',createFormat:'v3'}))},'建立新卡'),h('button',{'data-product-entry':'edit',className:'csscean-button',disabled:busy||!ready,onClick:()=>guard(()=>run(async()=>{setV({route:'picker'});await lists();}))},'修改現有卡'),h('button',{'data-product-entry':'stage',className:'csscean-button',disabled:busy,onClick:()=>guard(openStage)},'前往舞台')):h('p',{'data-card-binding':'bound',className:'csscean-muted'},'此對話已固定這張工作卡。要創作另一張卡，請另開對話；同卡可由多個對話共同創作。'),
          v.doc?h('nav',{className:'csscean-row','aria-label':'創作工作區'},h('button',{'data-work-tab':'prepare',className:'csscean-button','aria-pressed':v.route==='stage',disabled:busy,onClick:()=>go('stage')},'準備作品'),h('button',{'data-work-tab':'preview',className:'csscean-button','aria-pressed':v.route==='card-preview',disabled:busy,onClick:()=>go('card-preview')},'卡片與面板預覽')):null,
          h('header',{className:'csscean-identity'},h('div',null,h('h2',{'data-working-title':true},v.doc?.card.data.name||'選一張工作卡，繼續創作'),h('span',{className:'csscean-badge'},v.doc?t('saved')+' r'+v.doc.revision:controller.phase==='ready'?'已連線':t(controller.phase==='error'?'connectionError':'connecting')),isDirty(v)?h('span',{className:'csscean-badge'},t('unsaved')):null,v.doc?h('details',{'data-details':'identity'},h('summary',null,t('identity')),h('p',{className:'csscean-path'},v.doc.id+' · '+v.doc.type+' · '+v.doc.format),h('p',{className:'csscean-path'},v.doc.source??v.doc.librarySource?.relative_path??'獨立工作副本'),h('p',{className:'csscean-path'},v.doc.sha256),[...v.documents.items,...v.allDocuments.items].find(d=>d.id===v.doc.id)?.shared?h('p',{className:'csscean-notice'},t('shared')):null):null),!cardBound?h('button',{'data-working-picker':true,className:'csscean-button',disabled:busy||!ready,onClick:()=>guard(()=>run(async()=>{setV({route:'picker'});await lists();}))},t('chooseCard')):null),
          !cardBound?h('p',{'data-card-binding':cardBinding?.legacy_document_id?'legacy':'unbound',className:'csscean-notice'},cardBinding?.legacy_document_id?'這是尚未確認綁卡的既有對話。請明確選定工作卡，才開始製卡操作。':'此對話尚未綁定工作卡。',cardBinding?.legacy_document_id?h('button',{className:'csscean-button',disabled:busy||!ready,onClick:()=>choose(cardBinding.legacy_document_id)},'確認本對話使用這張卡'):null):null,
          controller.phase!=='ready'?h('p',{'data-studio-connection':controller.phase,role:'status','aria-live':'polite',className:'csscean-muted'},controller.blocked?'編輯室暫時無法連線；請確認對話未封存，並仍在原製卡工作區。未保存文字仍保留。':'編輯室正在自動重新連線；未保存文字仍保留，不會自動重送修改或開局。'):null,
          selectionStale?h('p',{'data-studio-selection-stale':true,role:'status',className:'csscean-muted'},'已保存的工作卡或版本有變更；本頁草稿仍保留，請比較後再重新讀取。'):null,
          notice?h('div',{role:'alert',className:'csscean-error'},t('error')+': '+notice):null,h('p',{role:'status','aria-live':'polite',className:'csscean-muted csscean-status'+(status.startsWith(t('done'))?' csscean-complete':'')},status),v.listWarning?h('p',{role:'alert'},v.listWarning):null,
          v.saveReceipt&&v.doc&&v.saveReceipt.revision>v.doc.revision?h('p',{className:'csscean-receipt','data-save-receipt':true},'保存回執 · r'+v.saveReceipt.revision+' · '+v.saveReceipt.time):null,
          v.recoveryDiff?h('details',{'data-recovery-diff':true,open:true},h('summary',null,'草稿已保留 · 請比較新版內容後保存'),h('p',null,'後端目前已保存的欄位：'),h('pre',null,v.recoveryDiff.saved)):null,
          v.stageReceipt&&(v.route==='stage'||v.sceanOpeningPending)?h('p',{className:'csscean-receipt','data-stage-receipt':true,role:'status'},v.stageReceipt):null,
          verifiedDownload&&!selectionStale?h('section',{className:'csscean-box','data-verified-export-ready':true},h('p',{role:'status','aria-live':'polite'},t(verifiedDownload.requested?'verifiedDownloadRequested':'verifiedDownloadReady')),h('a',{className:'csscean-button csscean-primary csscean-verified-download',href:verifiedDownload.url,download:verifiedDownload.filename,'data-verified-download':'ready',onClick:event=>{if(!valid()||!downloadRef.current.usable(downloadIdentity())){event.preventDefault();return;}downloadRef.current.requested();}},t('verifiedDownload')),h('p',{className:'csscean-path'},verifiedDownload.filename+' · '+verifiedDownload.size.toLocaleString()+' bytes'),h('code',{className:'csscean-mono'},'SHA-256 '+verifiedDownload.sha256)):null,

          v.doc?.compatibilityWarnings?.some(w=>w.code==='PNG_ALTERNATE_METADATA')&&!compatibilityDismissed.has(v.doc.id)?h('div',{className:'csscean-box','data-notice':'png-compatibility',role:'note'},h('p',null,t('pngCompatibility')),h('button',{className:'csscean-button',onClick:()=>{compatibilityDismissed.add(v.doc.id);setV({});}},t('compatibilityDismiss'))):null,
          capabilities.archiveRecycle?.state==='error'?h('p',{role:'alert',className:'csscean-error'},t('archiveError')):capabilities.archiveRecycle?.state==='unavailable'?h('p',{className:'csscean-muted'},t('archiveUnavailable')):null,
          h('div',{className:'csscean-grid'},h('aside',{className:'csscean-side'},v.doc?h('section',{className:'csscean-box'},h('strong',null,v.doc.card.data.name||t('card')),h('p',{className:'csscean-muted'},'工作卡 · r'+v.doc.revision),[...v.documents.items,...v.allDocuments.items].find(d=>d.id===v.doc.id)?.shared?h('p',{className:'csscean-notice'},t('shared')):null):null,h('nav',{'aria-label':'編輯室'},nav('overview',()=>go('overview')),v.doc?h('button',{className:'csscean-button',disabled:busy,onClick:()=>guard(()=>run(()=>loadAuthoring()))},'編輯狀態與面板'):null,h('button',{className:'csscean-button',disabled:busy||!ready,onClick:()=>guard(()=>setV({route:'diagnosis'}))},'和 AI 一起檢查'),v.doc?nav('book',()=>go('book')):null,v.doc?nav('more',()=>go('more')):null),h('details',null,h('summary',null,'編輯設定與能力'),h(ScopeControl,{sequence}),h(CharacterMethodControl,{sequence}),h('p',{className:'csscean-muted'},t('skillHint')),button('capabilities',async()=>{capabilities=await call('capabilities');changed();}),...capabilities.skills.map(skill=>h('p',{key:skill.name},'/'+skill.name+' · '+skill.description)))),h('main',{className:'csscean-main'},v.route==='diagnosis'?diagnosisPanel:v.route==='picker'?picker:v.route==='create'?create:v.doc?h('fieldset',{disabled:busy,className:'csscean-editor-form','aria-busy':busy},({book,entry,field,config,history,authoring,more,stage:sceanPanel,'saved-contents':contentReader,'card-preview':cardPreview}[v.route]??overview)):overview),v.doc?h('aside',{className:'csscean-work-facts','aria-label':'已保存內容快捷查看'},h('h3',null,'作品內容'),h('p',{className:'csscean-muted'},'已保存 r'+v.doc.revision),...Object.entries({characters:'角色',settings:'世界設定',openings:'開場'}).map(([key,label])=>h('button',{key,className:'csscean-button','data-work-count':key,disabled:busy||selectionStale,onClick:()=>guard(()=>setV({route:'saved-contents',readSection:key}))},label+' '+savedContents[key].length)),h('p',{className:'csscean-muted'},'數量來自已保存名冊、卡內設定條目與非空開場。僅供查看。')):null),
          h('div',{className:'csscean-actionbar','data-editor-actions':true},h('div',{'aria-live':'polite'},h('strong',null,isDirty(v)?t('unsaved'):v.doc?t('saved')+' r'+v.doc.revision:'先選擇工作卡'),h('small',null,v.route==='stage'?'檢查 → AI 審閱 → 保存固定劇本 → 進入舞台':v.saveReceipt&&v.doc&&v.saveReceipt.revision===v.doc.revision?'保存已確認 · '+v.saveReceipt.time:'保存目前編輯器的修改')),h('button',{'data-editor-save':true,className:'csscean-button',disabled:busy||!ready||!isDirty(v),onClick:()=>run(saveCurrent)},t('saveCurrent')),h('button',{'data-scean':'start',className:'csscean-button csscean-primary',disabled:busy||!ready||v.doc?.type!=='card'||isDirty(v)||!!rosterIssue||!rosterHandoffReady(v)||!v.presetRecord||!!v.presetConflict||!!v.presetAttempt,onClick:()=>v.route==='stage'?workAction():go('stage')},v.route==='stage'?workActionLabel:'準備作品')),
          v.output?h('details',{'data-details':'receipt'},h('summary',null,t('lastResult')),h('pre',null,v.output)):null,
          confirmation));
      }
      const {MaterialPanel}=createMaterialComponents({React,h,ctx,t,controller,useUpdates,css,ScopeControl});
      const {LibraryPanel,ReadonlyDocumentViewer}=createLibraryComponents({React,h,ctx,t,controller,useUpdates,css,viewCache,isDirty,notify,getFolderRemote:()=>desktopRemote,getDirectoryPicker:()=>directoryPicker});
      const sync=()=>{
        try{
          const row=Object.values(ctx.sessions.list.getSnapshot().byId).find(r=>(r.retainedBy.mainView??0)>0);
          mark('session',{mainSelected:!!row,hasCwd:typeof row?.cwd==='string',rootMatches:controller.matches(row),blank:row?.blank===true,scopeAvailable:!!row&&typeof ctx.sessions.scope==='function'&&!!ctx.sessions.scope(row.id)});
          controller.task(controller.transition(row)).then(()=>{
            const current=Object.values(ctx.sessions.list.getSnapshot().byId).find(r=>(r.retainedBy.mainView??0)>0);
            if(current?.id===row?.id)mark('session',{mainSelected:!!row,hasCwd:typeof row?.cwd==='string',rootMatches:controller.matches(row),blank:row?.blank===true,scopeAvailable:!!row&&typeof ctx.sessions.scope==='function'&&!!ctx.sessions.scope(row.id)});
          }).catch(error=>markError('transition-rejected',error));
        }catch(error){markError('session-read-error',error);throw error;}
      };
      const unsubscribe=ctx.sessions.list.subscribe(sync);sync();
      ctx.effect(()=>()=>{unsubscribe();window.removeEventListener('beforeunload',leaveWithDraft);window.removeEventListener('scean:started',receiptListener);window.removeEventListener('scean:diagnose',diagnoseListener);window.removeEventListener('focus',resumeStudio);window.removeEventListener('pageshow',resumeStudio);window.removeEventListener('online',resumeStudio);document.removeEventListener('visibilitychange',resumeStudio);return controller.close();},'cardstudio-client cleanup');
    }
    // A small outer plugin observes service availability even while the original
    // functional plugin waits. Its inner body retains the original dependencies.
    return {name:'cardstudio-client-diagnostics',apply(ctx){
      mark('apply-enter');
      // send() captures this injected child. The mounted Card Studio namespace has
      // its own Cordis dependency; remote alone does not grant access to it.
      const required=['slots','layout','sessions','workspaces','uiWorkspace','remote','remote.cardstudioScean','locale'];
      const observe=()=>{
        try{mark('services',Object.fromEntries(required.map(name=>[name,ctx.get(name)!==undefined])));}
        catch(error){markError('services-read-error',error);}
      };
      observe();
      ctx.on('internal/service',name=>{if(required.includes(name))observe();});
      ctx.inject(['remote','typert'],async function cardstudioTransport(scope){
        try{
          await scope.remote.$mount(cardstudioRemote);
          scope.inject(required,function cardstudioClient(child){start(child);});
        }catch(error){markError('apply-error',error);throw error;}
      });
      ctx.effect(()=>()=>mark('disposed'),'cardstudio diagnostics cleanup');
    }};
  }
});
})();
