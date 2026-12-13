// Build input: kept separate from generated client.js so shared UI has one source.
export function nativeClientFactory(React,sharedHTML,createNativeBridge,createNotificationClient,showNotificationToast){
  const h=React.createElement;
  const remote={package:'@local/dsh-scean',descriptors:[{id:'@local/dsh-scean#scean/request',service:'scean',namespace:'scean',method:'request',invocation:{kind:'direct'},parameters:[{name:'request',wire:'request',source:'json',codec:{mode:'strict',typeSymbol:'@local/dsh-scean#Request',create:()=>({parse(value){if(!value||typeof value!=='object'||Array.isArray(value)||typeof value.action!=='string')throw new TypeError('Expected SCEAN action object.');return value;}})}}],cancellation:{parameter:'signal'},result:{mode:'src-json'}}]};
  return {name:'scean-client',apply(ctx){ctx.inject(['remote','typert'],async scope=>{
    await scope.remote.$mount(remote);
    scope.inject(['remote.scean','slots','layout','sessions','uiWorkspace'],child=>{
      let selected=null,sessionId=null,gap=false,gapTimer=null;const selections=new Set(),panels=new Set(),viewers=new Map(),readerRuns=new Map();
      const validId=v=>typeof v==='string'&&/^[\w-]{1,160}$/.test(v),readerKey='scean.reader-selection.v1';
      try{const raw=sessionStorage.getItem(readerKey);if(raw&&raw.length<24000){const rows=JSON.parse(raw);if(Array.isArray(rows))for(const r of rows.slice(-64))if(Array.isArray(r)&&r.length===2&&r.every(validId))readerRuns.set(...r);}}catch{}
      const remember=(id,runId)=>{if(!validId(id)||!(runId===null||validId(runId)))return;readerRuns.delete(id);if(runId)readerRuns.set(id,runId);while(readerRuns.size>64)readerRuns.delete(readerRuns.keys().next().value);try{sessionStorage.setItem(readerKey,JSON.stringify([...readerRuns]));}catch{}};
      const viewerKey='scean.page-viewers.v1';
      try{if(['reload','back_forward'].includes(performance.getEntriesByType('navigation')[0]?.type)){const raw=sessionStorage.getItem(viewerKey);if(raw&&raw.length<24000){const rows=JSON.parse(raw);if(Array.isArray(rows))for(const row of rows.slice(-64))if(Array.isArray(row)&&row.length===2&&row.every(v=>typeof v==='string'&&/^[\w-]{1,160}$/.test(v)))viewers.set(row[0],row[1]);}}}catch{}
      const getViewerId=id=>{if(!id)return null;if(!viewers.has(id)){viewers.set(id,crypto.randomUUID());while(viewers.size>64)viewers.delete(viewers.keys().next().value);try{sessionStorage.setItem(viewerKey,JSON.stringify([...viewers]));}catch{}}return viewers.get(id);};
      const currentSession=()=>Object.values(child.sessions.list.getSnapshot().byId).find(r=>(r.retainedBy?.mainView??0)>0)?.id??null;
      const call=async request=>{const response=await child.remote.scean.request(request);if(!response?.ok)throw Object.assign(new Error('無法確認 SCEAN 連線結果。'),{code:'RPC_TRANSPORT'});if(!response.value?.ok)throw Object.assign(new Error(response.value?.error?.message??'SCEAN request failed'),response.value?.lastFailure??response.value?.error);return response.value.value;};
      let notificationTarget=null;
      const notifications=createNotificationClient?.({call:(action,payload)=>call({action,...payload}),getScope:async()=>{const id=currentSession();if(!id)return null;const value=await call({action:'context',sessionId:id});if(currentSession()!==id||!value.cardScope)return null;return {sessionId:id,cardScope:value.cardScope};},showToast:value=>{
        // Stage v2 confirms saves inline (and via aria-live) while it is on screen;
        // a parent toast there would cover its header on phones.
        try{if(child.layout.panelInfo.getSnapshot().activePanelId==='local-scean'&&readUi()==='next'&&document.visibilityState==='visible')return;}catch{}
        showNotificationToast?.({...value,placement:'top'});},onTarget:async target=>{notificationTarget=target;reset(target.runId);child.layout.selectPanel('local-scean');}});
      const enableNotifications=()=>{showNotificationToast?.({placement:'top',message:'背景桌面通知預設關閉。請按啟用以要求此裝置的通知權限。',openLabel:'啟用',open:async()=>{const value=await notifications?.enable();showNotificationToast?.({placement:'top',message:value?.backgroundEnabled?'背景桌面通知已開啟；僅限頁面持續執行時。':'背景桌面通知未開啟；保留頁內保存提示。'});for(const panel of panels)panel.port.postMessage({kind:'notification-settings',value});}});return {...notifications?.capabilities(),status:'confirm_in_parent'};};
      const reset=runId=>{selected=runId??null;remember(sessionId,selected);showNotificationToast?.({clear:true});for(const notify of selections)notify(selected);};
      // R2: a shelf open may arrive before the host finishes switching to the work's own
      // conversation; keep it briefly and apply it when that conversation becomes current.
      let pendingOpen=null;
      const sync=(expired=false)=>{
        const next=currentSession();
        if(!next&&sessionId&&!expired){
          // A temporarily unretained Session (background/reconnect) is not a home navigation.
          if(!gap){gap=true;for(const panel of panels)panel.bridge.clearContext();}
          if(document.visibilityState!=='hidden'&&!gapTimer)gapTimer=setTimeout(()=>{gapTimer=null;sync(document.visibilityState!=='hidden');},1800);
          return;
        }
        if(gapTimer){clearTimeout(gapTimer);gapTimer=null;}gap=false;
        if(next!==sessionId){sessionId=next;notificationTarget=null;const p=pendingOpen;pendingOpen=null;
          if(p&&p.sessionId===next&&Date.now()-p.at<15000){reset(p.runId);child.layout.selectPanel('local-scean');}
          else {selected=readerRuns.get(next)??null;for(const notify of selections)notify(selected);}
          notifications?.scopeChanged();
        }
      };
      const syncRetained=()=>sync();const unsubscribe=child.sessions.list.subscribe(syncRetained);sync();
      document.addEventListener('visibilitychange',syncRetained);window.addEventListener('focus',syncRetained);window.addEventListener('pageshow',syncRetained);
      const context=event=>{if(sessionId&&event.detail?.authoringSessionId===sessionId){notificationTarget=null;
        // Studio emits this on lease acquisition too; reauthorize the run, do not navigate home first.
        for(const notify of selections)notify(selected);notifications?.scopeChanged();}};
      const open=event=>{sync();const target=event.detail?.authoringSessionId,runId=typeof event.detail?.runId==='string'&&event.detail.runId.length<=160?event.detail.runId:null;if(typeof target!=='string'||!target)return;if(target!==sessionId||!sessionId){pendingOpen={sessionId:target,runId,at:Date.now()};return;}pendingOpen=null;reset(runId);child.layout.selectPanel('local-scean');};
      window.addEventListener('scean:open',open);
      window.addEventListener('scean:context',context);
      const uiKey='scean.stageUi.v1',documents=typeof sharedHTML==='string'?{legacy:sharedHTML,next:null}:sharedHTML;
      const readUi=()=>{try{const v=localStorage.getItem(uiKey);return v==='legacy'||!documents.next?'legacy':'next';}catch{return documents.next?'next':'legacy';}};
      function Panel(){
        const frame=React.useRef(null),session=React.useRef(null),[ui,setUi]=React.useState(readUi);
        // Workshop = legacy management tools for one Run; the remembered preference stays legacy/next.
        const switchUi=(next,runId=null)=>{if(next!=='workshop'){try{localStorage.setItem(uiKey,next);}catch{}}if(runId)selected=runId;setUi(next);};
        const close=()=>{const old=session.current;session.current=null;if(old){selections.delete(old.notify);panels.delete(old);old.stopPresentation?.();old.port.onmessage=null;old.port.close();void old.bridge.dispose();}};
        React.useEffect(()=>close,[]);const leaseTick=React.useRef(null);
        // The stage's card scope comes from Card Studio's per-conversation record, which only lives while some
        // page holds a Studio lease (90 s, renewed). Studio panels hold one only while they are mounted, so a
        // stage left open on its own lost its scope (CARD_CONTEXT_REQUIRED, then CHANGED once Studio reopened).
        // Hold an ordinary page lease while the stage panel is mounted, through the same Studio API.
        React.useEffect(()=>{
          let claim=null,leaseSession=null,stopped=false,busy=false;const page='scean-stage-'+globalThis.crypto.randomUUID();
          // Card Studio mounts its own remote (service 'remote.cardstudioScean'); look it up at use time.
          const studio=()=>{for(const scope of [child,ctx]){try{const svc=scope.get?.('remote.cardstudioScean');if(svc?.request)return svc;}catch{}}return child.remote?.cardstudioScean;};
          // Diagnostics only (no ids or claims): lets tests and support see whether the lease is held.
          const status=window.__SCEAN_STAGE_LEASE__={available:false,held:false,acquires:0,renewals:0,error:null};
          // Every Studio call is bounded: one hung request must never stall the keeper for good.
          const bounded=(svc,sid,request)=>{const controller=new AbortController();let timer;return Promise.race([svc.request(sid,request,controller.signal),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Object.assign(new Error('Studio lease request timed out'),{code:'LEASE_TIMEOUT'}));},10000);})]).finally(()=>clearTimeout(timer));};
          const release=(svc,sid,c)=>{if(svc&&sid&&c)void bounded(svc,sid,{action:'release',claim:c}).catch(()=>{});};
          const tick=async()=>{
            if(stopped||busy)return;const svc=studio(),now=currentSession();status.available=!!svc?.request;status.leaseFor=now?.slice(-12)??null;status.stageFor=sessionId?.slice(-12)??null;if(!svc?.request)return;
            if(leaseSession!==now&&claim){release(svc,leaseSession,claim);claim=null;}
            leaseSession=now;if(!now)return;busy=true; // Not gated on visibility: a minimised or covered window must keep its scope.
            try{
              if(claim){const r=await bounded(svc,now,{action:'renew',claim});if(!r?.ok||r.value?.active===false){claim=null;status.error=r?.error?.code??'RENEW_REJECTED';}else status.renewals++;}
              if(!claim&&!stopped){const r=await bounded(svc,now,{action:'acquire',page_id:page});if(r?.ok&&r.value){claim=r.value;status.acquires++;status.error=null;}else status.error=r?.error?.code??'ACQUIRE_REJECTED';}
            }catch(error){claim=null;status.error=error?.code??error?.name??'ERROR';}finally{busy=false;status.held=!!claim;}
          };
          leaseTick.current=tick;void tick();const timer=setInterval(tick,20000),visible=()=>{if(document.visibilityState==='visible')void tick();};
          document.addEventListener('visibilitychange',visible);
          return()=>{stopped=true;clearInterval(timer);document.removeEventListener('visibilitychange',visible);release(studio(),leaseSession,claim);};
        },[]);
        const connect=()=>{
          close();if(!frame.current?.contentWindow)return;
          const channel=new MessageChannel(),bridge=createNativeBridge({call,selectPanel:key=>child.layout.selectPanel(key),openSession:id=>child.uiWorkspace.openSession(id),getSessionId:()=>currentSession()===sessionId?sessionId:null,getViewerId,onReaderSelection:runId=>{if(!sessionId||currentSession()!==sessionId)return false;selected=runId;notificationTarget=null;remember(sessionId,runId);return true;},notifications,enableNotifications,onRunRecycled:({runId})=>{if(selected===runId){selected=null;remember(sessionId,null);}},onStageUi:(value,runId)=>switchUi(value,runId),getStageUi:()=>ui,ensureStudioLease:()=>leaseTick.current?.(),onDiagnose:detail=>window.dispatchEvent(new CustomEvent('scean:diagnose',{detail})),onOpeningStarted:({request,value})=>{if(request.sessionId!==sessionId)return;window.dispatchEvent(new CustomEvent('scean:started',{detail:{schema:1,authoringSessionId:request.sessionId,documentId:request.cardId,generation:request.cardScope?.generation,revision:request.revision,offerId:request.offerId,runId:value.runId,binding:value.binding}}));}});
          const current={port:channel.port1,bridge,notify:runId=>{bridge.clearContext();channel.port1.postMessage({kind:'context',runId,...(notificationTarget?.runId===runId?{notificationTarget}:{})});}};session.current=current;panels.add(current);selections.add(current.notify);
          channel.port1.onmessage=async event=>{
            const message=event.data;if(session.current!==current||!message||message.kind!=='request'||typeof message.id!=='string'||message.id.length>100)return;
            try{const value=await bridge.request(message.action,message.payload??{});if(session.current===current)channel.port1.postMessage({kind:'response',id:message.id,ok:true,value});}
            catch(error){if(session.current===current)channel.port1.postMessage({kind:'response',id:message.id,ok:false,error:{code:error.code??'NATIVE_RPC_FAILED',message:error.message??'SCEAN request failed',category:error.category,stage:error.stage}});}
          };
          channel.port1.start();frame.current.contentWindow.postMessage({kind:'scean-native-connect'},'*',[channel.port2]);
          // Device preference comes from the top-level document; an iframe's
          // media query may instead inherit the manually selected DSH scheme.
          const media=window.matchMedia('(prefers-color-scheme: dark)'),present=()=>channel.port1.postMessage({kind:'presentation-environment',dark:media.matches===true});
          const preferences=async event=>{if(event?.type==='storage'&&event.key!=='scean.presentation.v1')return;try{const value=await bridge.request('native.presentationGet');if(session.current===current)channel.port1.postMessage({kind:'presentation-environment',dark:media.matches===true,preferences:value});}catch{}};
          media.addEventListener('change',present);window.addEventListener('scean:presentation',preferences);window.addEventListener('storage',preferences);
          current.stopPresentation=()=>{media.removeEventListener('change',present);window.removeEventListener('scean:presentation',preferences);window.removeEventListener('storage',preferences);};present();
          current.notify(selected);
        };
        return h('iframe',{key:ui,ref:frame,title:'SCEAN 玩家介面','data-scean-native-player':true,'data-scean-stage-ui':ui,sandbox:'allow-scripts allow-downloads allow-forms',srcDoc:ui==='next'?documents.next:documents.legacy,onLoad:connect,style:{width:'100%',height:'100%',minHeight:0,border:0,display:'block',background:'transparent'}});
      }
      function Entry(){
        // The authenticated read-only status uses Studio's configured workspace
        // root and exact Session, never a title/name or a browser-provided path.
        const [target,setTarget]=React.useState(()=>currentSession()),[revision,bump]=React.useState(0),[visible,setVisible]=React.useState(false);
        React.useEffect(()=>{const changed=()=>setTarget(currentSession()),refresh=event=>{if(event.detail?.authoringSessionId===currentSession())bump(n=>n+1);};const off=child.sessions.list.subscribe(changed);window.addEventListener('scean:context',refresh);changed();return()=>{off();window.removeEventListener('scean:context',refresh);};},[]);
        React.useEffect(()=>{let active=true;setVisible(false);if(target)void call({action:'context',sessionId:target}).then(value=>{if(active&&target===currentSession())setVisible(['available','unselected','source_missing','source_recycled','source_pending','session_archived'].includes(value.playbackStatus?.status));}).catch(()=>{});return()=>{active=false;};},[target,revision]);
        const activePanel=React.useSyncExternalStore(child.layout.panelInfo.subscribe,()=>child.layout.panelInfo.getSnapshot().activePanelId);
        if(!visible||target!==currentSession()||activePanel==='local-scean-studio')return null;
        // Match Studio's dock and the host composer, including resized columns.
        return h('button',{type:'button','data-scean-stage-entry':true,style:{display:'block',boxSizing:'border-box',width:'calc(100% - var(--dsh-composer-side-clearance,16px) - var(--dsh-composer-side-clearance,16px))',maxWidth:'var(--dsh-composer-card-max-width,952px)',margin:'0 auto',flex:'none',minWidth:0,minHeight:44,whiteSpace:'normal',overflowWrap:'anywhere'},onClick:()=>{sync();reset();child.layout.selectPanel('local-scean');}},'舞臺');
      }
      const disposers=[child.slots.inject('main',()=>child.slots.register({name:'main',key:'local-scean'},Panel)),child.slots.inject('conversation.input.dock',()=>child.slots.register({name:'conversation.input.dock',id:'local-scean-entry',order:18},Entry))];
      child.effect(()=>()=>{notifications?.dispose();unsubscribe();if(gapTimer)clearTimeout(gapTimer);document.removeEventListener('visibilitychange',syncRetained);window.removeEventListener('focus',syncRetained);window.removeEventListener('pageshow',syncRetained);window.removeEventListener('scean:open',open);window.removeEventListener('scean:context',context);for(const panel of panels){panel.stopPresentation?.();panel.port.onmessage=null;panel.port.close();void panel.bridge.dispose();}panels.clear();selections.clear();disposers.reverse().forEach(fn=>fn());},'scean shared player cleanup');
    });
  });}};
}
