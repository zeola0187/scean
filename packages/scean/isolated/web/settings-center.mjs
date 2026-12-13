// SCEAN 2.0 settings center. Every management setting has exactly one home here;
// other entry points only open a section. The Host owns validation, inheritance
// and the effective values shown: this file never infers a resolved model or
// copies an inherited value into an explicit override.
export function createSettingsCenter({h,call,store,actions,friendly,uuid,renderFrontendDocument}){
  const ROLES=[
    ['director','導演','Director','決定這一輪發生什麼、要問誰、是否裁定。'],
    ['architect','故事架構師','Architect','啟用時，在導演之前提供創作綱領與諮詢。'],
    ['character','角色','Character','以角色視角回應導演的諮詢，也寫角色日記與記憶整理。'],
    ['writer','正文','Writer','把導演與角色的決定寫成你讀到的正文。'],
    ['stat','結算','PostStat','回合後整理狀態、記憶與世界變化。'],
    ['adjudicator','裁定','Adjudicator','判定行動是否成功與其後果。'],
    ['calendar','日曆','Calendar','規劃世界的公開安排。'],
    ['forum','論壇','Forum','以角色身分發文與回覆。'],
    ['summary','章節摘要','Summary','分析章界、寫章節摘要與故事摘要。'],
    ['ideas','玩家靈感','Ideas','產生「想法」「羅盤」與背景靈感。'],
  ];
  const ROLE_NAME=Object.fromEntries(ROLES.map(([k,zh,en])=>[k,zh+' '+en]));
  const INHERIT={architect:'director',adjudicator:'stat',calendar:'stat',forum:'character'};
  const WORK_ROLE={director:'director',writer:'writer',draft:'writer',prose:'writer',prose_repair:'writer',post_stat:'stat',architect:'architect',adjudicate:'adjudicator',character:'character',character_remember:'character',character_compaction:'character',diary:'character',chapter_analysis:'summary',chapter_summary:'summary',chapter_rerank:'summary',summary:'summary',calendar_plan:'calendar',forum_post:'forum',forum_reply:'forum',inspiration_plan:'ideas',inspiration:'ideas',ideas:'ideas',plot_compass:'ideas'};
  const WORK_LABEL={director:'導演交接',writer:'Writer 正文',draft:'草稿',prose:'分稿正文',prose_repair:'正文格式修復',post_stat:'PostStat 結算',architect:'架構師交接',adjudicate:'裁定',character:'角色諮詢',character_remember:'角色回顧 Remember',character_compaction:'角色記憶整理',chapter_analysis:'章節分析',chapter_summary:'章節摘要',chapter_rerank:'章節檢索重排',summary:'故事摘要',calendar_plan:'日曆規劃',forum_post:'論壇發文',forum_reply:'論壇回覆',diary:'角色日記',inspiration_plan:'靈感規劃',inspiration:'靈感注入',ideas:'玩家想法',plot_compass:'劇情羅盤'};
  const MODE_LABEL={prompt_only:'Prompt Only（不要求格式）',json_object:'JSON Mode',json_schema:'Structured Outputs（Schema 約束）'};
  const SOURCE={run_agent:['此演出','run'],run_stage:['此演出（舊版階段設定）','run'],run:['此演出（共用設定）','run'],global_agent:['全域預設','global'],global_work:['全域工作預設','global'],plugin_stage:['Host 設定','host'],plugin:['Host 設定','host'],dsh_current_selection:['DSH 目前模型','dsh'],inherit_director:['繼承 導演','inherit'],inherit_stat:['繼承 結算','inherit'],inherit_character:['繼承 角色','inherit']};
  const DETAIL=[['concise','精簡'],['auto','自動'],['precise','精確']];

  // ---- layer -------------------------------------------------------------
  const search=h('input',{type:'search',class:'sc-search',placeholder:'搜尋設定，例如：門檻、Writer、字級',autocomplete:'off','aria-label':'搜尋設定'});
  const back=h('button',{type:'button',class:'sc-back',onclick:()=>void requestClose()},'‹ 返回');
  const context=h('p',{class:'sc-context'});
  const nav=h('nav',{class:'sc-nav','aria-label':'設定分類'});
  const main=h('main',{class:'sc-main',tabIndex:-1});
  const saveCount=h('span',{class:'sc-savebar-text'});
  const saveBtn=h('button',{type:'button',class:'primary small',onclick:()=>void saveCurrent()},'保存');
  const discardBtn=h('button',{type:'button',class:'ghost small',onclick:()=>discardCurrent()},'捨棄變更');
  const saveStatus=h('span',{class:'sc-savebar-status',role:'status'});
  const savebar=h('div',{class:'sc-savebar',hidden:true},saveCount,saveStatus,h('span',{class:'sc-grow'}),discardBtn,saveBtn);
  const guard=h('div',{class:'sc-guard',hidden:true,role:'alertdialog','aria-label':'未保存的變更'});
  const layer=h('div',{class:'sc-layer',hidden:true,role:'dialog','aria-modal':'true','aria-label':'設定'},
    h('header',{class:'sc-top'},back,h('h1',null,'設定'),h('div',{class:'sc-search-wrap'},search),context),
    h('div',{class:'sc-body'},nav,main),savebar,guard);
  document.body.append(layer);

  let agentSelected=null,openState=false,current=null,section=null,lastFocus=null,scopeChoice={agents:null,memory:null},readSerial=0,origin=null;
  const run=()=>{const s=store.get();return s.screen==='reader'&&s.run?.runId?s.run:null;};
  const runLabel=()=>{const r=run();return r?(r.snapshot?.card?.name??'演出')+(r.playerIdentity?.name?'・'+r.playerIdentity.name+' 的故事':''):null;};
  const scopeOf=key=>{const r=run();const pick=scopeChoice[key];return pick==='run'&&r?'run':pick==='global'?'global':r?'run':'global';};

  // DOM replaceChildren() would print null as text; skip empty slots instead.
  const fill=(el,...kids)=>{el.replaceChildren();for(const k of kids.flat(Infinity))if(k!=null&&k!==false&&k!==true)el.append(k);return el;};
  // ---- small components ---------------------------------------------------
  const badge=(kind,text)=>h('span',{class:'sc-badge sc-badge-'+kind},text);
  const scopeBadge=key=>{const [text,kind]=SOURCE[key]??[key??'—','host'];return badge(kind,text);};
  function row(label,control,{hint,meta,id,search:terms}={}){
    return h('div',{class:'sc-row',...(id?{id:'sc-'+id,'data-sc-anchor':id}:{})},
      h('div',{class:'sc-row-label'},h('span',{class:'sc-row-title'},label),hint?h('span',{class:'sc-row-hint'},hint):null),
      h('div',{class:'sc-row-control'},control,meta?h('div',{class:'sc-row-meta'},meta):null));
  }
  function toggle(value,onchange,label){const input=h('input',{type:'checkbox',role:'switch',checked:!!value,'aria-label':label??'開關'});input.addEventListener('change',()=>onchange(input.checked));return h('label',{class:'sc-switch'},input,h('span',{class:'sc-switch-track','aria-hidden':'true'}));}
  function segmented(value,options,onchange,label){
    const group=h('div',{class:'sc-seg',role:'radiogroup','aria-label':label});
    for(const [v,t,disabled] of options){const b=h('button',{type:'button',role:'radio',...(disabled?{disabled:true}:{}),'aria-checked':String(v===value),class:v===value?'on':'',onclick:()=>{for(const x of group.children){x.classList.toggle('on',x===b);x.setAttribute('aria-checked',String(x===b));}onchange(v);}},t);group.append(b);}
    return group;
  }
  function select(value,options,onchange,label){const el=h('select',{class:'sc-select','aria-label':label});for(const [v,t,disabled] of options){const o=h('option',{value:v,...(disabled?{disabled:true}:{})},t);el.append(o);}el.value=value??'';el.addEventListener('change',()=>onchange(el.value));return el;}
  function number(value,{min,max,step=1,unit,onchange,label}){
    const input=h('input',{type:'number',class:'sc-number',min,max,step,value:String(value),inputmode:'numeric','aria-label':label});
    const note=h('span',{class:'sc-number-range'},`範圍 ${min.toLocaleString()}–${max.toLocaleString()}`);
    input.addEventListener('input',()=>{const n=Number(input.value);const ok=Number.isInteger(n)&&n>=min&&n<=max;input.toggleAttribute('aria-invalid',!ok);onchange(ok?n:null);});
    return h('span',{class:'sc-number-wrap'},input,unit?h('span',{class:'sc-unit'},unit):null,note);
  }
  const notice=(kind,...kids)=>h('div',{class:'sc-notice sc-notice-'+kind,role:kind==='bad'?'alert':'status'},...kids);
  const loading=()=>h('div',{class:'sc-loading'},h('span',{class:'sc-spinner','aria-hidden':'true'}),'讀取中…');
  const failed=(error,retry)=>notice('bad',h('strong',null,'暫時無法讀取'),h('p',null,friendly(error)),retry?h('button',{type:'button',class:'ghost small',onclick:retry},'再試一次'):null);
  const group=(title,...kids)=>h('section',{class:'sc-group'},title?h('h3',{class:'sc-group-title'},title):null,h('div',{class:'sc-group-body'},...kids));
  const scopeSwitch=(key,options,onchange)=>{const r=run();const wrap=h('div',{class:'sc-scope'},h('span',{class:'sc-scope-label'},'套用範圍'),segmented(key==='memory'&&scopeOf(key)!=='run'?'defaults':scopeOf(key),options.map(([v,t])=>[v,t,v==='run'&&!r]),v=>{scopeChoice[key]=v;onchange(v);},'套用範圍'));if(!r)wrap.append(h('span',{class:'sc-scope-note'},'目前沒有開啟的演出，只能調整全域與新演出設定。'));return wrap;};
  const runOnly=what=>notice('info',h('strong',null,'需要先開啟一場演出'),h('p',null,`${what}是逐場保存的設定。請從書架打開一場演出，再回到這裡。`));

  // ---- form model ----------------------------------------------------------
  // A section owns {saved,draft}; dirty is a deep comparison. The save bar is the
  // only way to persist, so leaving with changes always asks first.
  function form(initial){const f={saved:structuredClone(initial),draft:structuredClone(initial),set(path,value){let o=f.draft;const keys=path.split('.');for(const k of keys.slice(0,-1))o=o[k]??=({});o[keys.at(-1)]=value;refreshBar();},reset(next){if(next!==undefined)f.saved=structuredClone(next);f.draft=structuredClone(f.saved);refreshBar();},dirty(){return JSON.stringify(f.saved)!==JSON.stringify(f.draft);}};return f;}
  function refreshBar(){
    const dirty=!!section?.dirty?.();savebar.hidden=!dirty&&!saveStatus.textContent;
    saveCount.textContent=dirty?(section.dirtyText?.()??'有未保存的變更'):'';
    saveBtn.hidden=discardBtn.hidden=!dirty;const invalid=dirty&&section.invalid?.();saveBtn.disabled=!!invalid||!!section?.busy;
    if(invalid)saveCount.textContent=invalid;
  }
  async function saveCurrent(){
    if(!section?.dirty?.()||section.busy)return;section.busy=true;saveStatus.textContent='正在保存…';refreshBar();
    try{await section.save();saveStatus.textContent='已保存。';setTimeout(()=>{if(saveStatus.textContent==='已保存。'){saveStatus.textContent='';refreshBar();}},3500);}
    catch(error){saveStatus.textContent='未保存：'+saveError(error);}
    finally{section.busy=false;refreshBar();}
  }
  function discardCurrent(){if(section?.discard){section.discard();saveStatus.textContent='已捨棄未保存的變更。';setTimeout(()=>{saveStatus.textContent='';refreshBar();},2500);render();}}
  const saveError=error=>({VERSION_CONFLICT:'設定已在其他地方更新。請捨棄變更後重新調整。',IDEMPOTENCY_CONFLICT:'同一次保存的內容不一致，請重新整理後再試。',UNKNOWN_MODEL:'所選模型目前不在 DSH 的模型清單裡。',NO_ADAPTER:'所選供應商目前無法使用。',UNSUPPORTED_REASONING_EFFORT:'這個模型不支援所選的推理強度。',MODEL_SETTINGS_REVISION_REQUIRED:'請重新讀取設定後再保存。',INVALID_CHAPTER_SETTINGS:'數值超出範圍，請檢查門檻與回合數。'}[error?.code]??friendly(error));
  function askLeave(){
    if(!section?.dirty?.())return Promise.resolve(true);
    return new Promise(resolve=>{
      const done=v=>{guard.hidden=true;guard.replaceChildren();resolve(v);};
      guard.replaceChildren(h('div',{class:'sc-guard-card'},h('h2',null,'還有未保存的變更'),h('p',null,'離開前要保存嗎？未保存的變更不會生效。'),
        h('div',{class:'row'},h('button',{type:'button',class:'primary small',onclick:async()=>{await saveCurrent();done(!section?.dirty?.());}},'保存並離開'),h('button',{type:'button',class:'ghost small',onclick:()=>{section.discard?.();done(true);}},'捨棄'),h('button',{type:'button',class:'ghost small',onclick:()=>done(false)},'留在這裡'))));
      guard.hidden=false;guard.querySelector('button')?.focus();
    });
  }

  // ---- host operations -----------------------------------------------------
  // Run-scoped writes that go through the Host operation ledger (same identity
  // rules as the reader). A receipt, never a timeout, decides the outcome.
  async function runOperation(kind,payload){
    const r=run();if(!r)throw Object.assign(Error('沒有開啟的演出。'),{code:'RUN_NOT_FOUND'});
    if(store.get().op?.phase==='running')throw Object.assign(Error('這一輪還在處理中，請等它完成後再保存。'),{code:'RUN_BUSY'});
    const fresh=await call('runView',{runId:r.runId}),operationId=uuid(),viewerId=store.get().viewerId;
    await call('operationSubmit',{...payload,kind,runId:r.runId,operationId,...(viewerId?{viewerId}:{}),baseVersion:fresh.version,baseHead:fresh.head??fresh.lastTurn?.commitId??null,expectedLifecycleRevision:fresh.lifecycleRevision??0});
    for(let i=0;i<200;i++){
      const receipt=await call('operationStatus',{runId:r.runId,operationId}).catch(()=>null);
      if(receipt&&['completed','committed','retired'].includes(receipt.status)){await actions.reload?.().catch(()=>{});return receipt;}
      if(receipt&&['failed','cancelled','rejected'].includes(receipt.status))throw Object.assign(Error(receipt.failure?.message??'操作沒有完成。'),{code:receipt.failure?.code??'OPERATION_FAILED'});
      await new Promise(r=>setTimeout(r,i<10?400:1000));
    }
    throw Object.assign(Error('保存結果尚未確認，請稍後重新讀取。'),{code:'CONNECTION_UNKNOWN'});
  }

  // ---- sections ------------------------------------------------------------
  const SECTIONS=[
    {key:'general',group:'遊玩',title:'一般',icon:'◎',desc:'預設主角名稱。',terms:'主角 名字 預設 玩家 player name'},
    {key:'appearance',group:'遊玩',title:'外觀',icon:'◐',desc:'介面明暗、閱讀主題與字級。舞台、書架與創作頁共用。',terms:'外觀 主題 字級 大字 深色 淺色 底色 配色 森林綠 theme size dark'},
    {key:'agents',group:'AI 與模型',title:'Agent 中心',icon:'✦',desc:'每個 Agent 使用的模型、推理強度、輸出格式與職責參數。',terms:'Agent 模型 供應商 Director Writer Character PostStat 結算 裁定 Architect 架構師 推理 Reasoning effort Structured Outputs JSON Schema 輸出格式 靈感 想法 查書 世界書 Ideas 摘要模型'},
    {key:'memory',group:'AI 與模型',title:'記憶與摘要',icon:'≡',desc:'自動章節摘要、分章 Token 門檻、保留近期回合與詳細程度。',terms:'記憶 摘要 章節 Token 門檻 分章 保留 回合 詳細 歸檔 滾動摘要 3+8 新演出 預設 chapter summary threshold'},
    {key:'writing',group:'AI 與模型',title:'寫作規則',icon:'✎',desc:'寫作方式、文風 Preset 與禁用詞。',terms:'寫作 文風 Preset Skill 禁用詞 BanList 單一 Writer 寫作方式 style'},
    {key:'services',group:'AI 與模型',title:'記憶檢索服務',icon:'⌁',desc:'章節回憶使用的向量模型、排序模型與服務金鑰。',terms:'向量 Embedding 排序 Rerank 金鑰 API Key OpenRouter 服務 摘要服務 檢索'},
    {key:'panel',group:'這場演出',title:'狀態面板',icon:'▣',desc:'套用、預覽或還原這場演出的狀態面板。',terms:'面板 狀態面板 前端 frontend 工作卡 套用 還原'},
    {key:'backup',group:'這場演出',title:'備份與匯入',icon:'⇅',desc:'完整演出備份檔的匯出與匯入。',terms:'備份 匯出 匯入 JSON 存檔 backup import export'},
    {key:'notify',group:'系統',title:'通知',icon:'◔',desc:'保存完成時的頁內提示與背景桌面通知。',terms:'通知 桌面 提示 notification'},
    {key:'diagnostics',group:'系統',title:'診斷',icon:'⚑',desc:'最近問題、回合計時、生效路由與詳細診斷。',terms:'診斷 問題 失敗 錯誤 計時 Inspector 路由 原始 JSON debug'},
    {key:'about',group:'系統',title:'關於',icon:'ⓘ',desc:'版本、授權、操作須知與相容模式。',terms:'關於 版本 授權 AGPL 原碼 舊版舞台 相容 Card Studio 取消本輪'},
  ];
  const ANCHORS=[
    ['general','player-name','預設主角名稱','主角 名字'],['appearance','theme','介面明暗與底色','深色 淺色 底色 森林綠'],['appearance','genre','閱讀主題','校園 公路 奇幻 中性'],['appearance','size','字級','大字 標準'],
    ['agents','overview','Agent 總覽','模型 總覽 生效'],['agents','role-writer','正文 Writer','Writer 正文'],['agents','role-director','導演 Director','Director 導演 查書 世界書'],['agents','role-stat','結算 PostStat','PostStat 結算策略 精簡上下文'],['agents','role-adjudicator','裁定 Adjudicator','裁定'],['agents','role-architect','故事架構師 Architect','Architect 諮詢 預算'],['agents','role-ideas','玩家靈感 Ideas','靈感 想法 羅盤 外部搜尋'],['agents','role-summary','章節摘要 Summary','摘要模型'],
    ['memory','auto','自動章節摘要','自動 摘要 開關'],['memory','threshold','分章 Token 門檻','門檻 Token 分章 16000'],['memory','buffer','保留近期回合','保留 回合 buffer'],['memory','detail','摘要詳細程度','詳細 精簡 精確'],['memory','chapters','章節管理','結束 歸檔 本章'],['memory','legacy','舊式滾動摘要','滾動 rolling'],
    ['writing','mode','寫作方式','單一 Writer'],['writing','style','文風 Preset','文風 Preset Skill'],['writing','banlist','禁用詞 BanList','禁用詞 BanList'],
    ['services','embedding','向量模型 Embedding','Embedding 向量'],['services','rerank','排序模型 Rerank','Rerank 排序'],['services','danger','清除共用設定與金鑰','清除 金鑰'],
    ['diagnostics','timing','回合計時','計時 秒'],['diagnostics','routes','生效路由','路由 生效'],['diagnostics','private','詳細診斷','詳細 授權'],
    ['about','legacy','使用舊版舞台','舊版 相容'],['about','cancel','取消正在生成的一輪','取消 本輪'],
  ];

  function renderNav(){
    nav.replaceChildren();let last=null,list=null;
    for(const s of SECTIONS){
      if(s.group!==last){last=s.group;list=h('ul',{class:'sc-nav-list'});nav.append(h('p',{class:'sc-nav-group'},s.group),list);}
      const runOnlyHere=['panel','backup'].includes(s.key)&&!run();
      list.append(h('li',null,h('button',{type:'button',class:'sc-nav-item'+(s.key===current?' on':''),'aria-current':s.key===current?'page':null,onclick:()=>void go(s.key)},h('span',{class:'sc-nav-icon','aria-hidden':'true'},s.icon),h('span',{class:'sc-nav-text'},h('span',null,s.title),runOnlyHere?h('small',null,'需開啟演出'):null))));
    }
  }
  async function go(key,anchor){
    if(key!==current&&!(await askLeave()))return;
    current=key;layer.dataset.view='section';renderNav();await render();
    if(anchor)requestAnimationFrame(()=>{const el=main.querySelector(`[data-sc-anchor="${anchor}"]`);if(el){el.scrollIntoView({block:'center'});el.classList.add('sc-flash');setTimeout(()=>el.classList.remove('sc-flash'),1600);}});
    else main.scrollTop=0;
  }
  async function render(){
    const token=++readSerial,meta=SECTIONS.find(s=>s.key===current);
    section=null;saveStatus.textContent='';refreshBar();
    const body=h('div',{class:'sc-section-body'});
    fill(main,h('button',{type:'button',class:'sc-mobile-back',onclick:()=>{layer.dataset.view='nav';}},'‹ 設定'),h('header',{class:'sc-section-head'},h('h2',null,meta.title),h('p',null,meta.desc)),body);
    const built=BUILD[current];const result=built?await built(body,token):null;
    if(token!==readSerial)return;section=result??{};refreshBar();
  }
  const live=token=>token===readSerial&&openState;

  // ---- 一般 ------------------------------------------------------------------
  const BUILD={};
  BUILD.general=async(body,token)=>{
    body.append(loading());let value;
    try{value=await call('playerDefaults');}catch(error){if(live(token))fill(body,failed(error,()=>render()));return;}
    if(!live(token))return;const f=form({name:value.name??''});
    const input=h('input',{type:'text',class:'sc-text',maxlength:80,value:f.draft.name,placeholder:'留空表示每次開演時填寫','aria-label':'預設主角名稱'});
    input.addEventListener('input',()=>f.set('name',input.value));
    fill(body,group(null,row('預設主角名稱',input,{id:'player-name',hint:'只預填之後新開的演出；既有演出的主角名字不會改變。'})));
    let saved=value;
    return {dirty:f.dirty,discard:()=>f.reset(),save:async()=>{const name=f.draft.name.trim();saved=await call('playerDefaultsSave',{name:name||null,expectedRevision:saved.revision,operationId:uuid()});f.reset({name:saved.name??''});input.value=f.draft.name;}};
  };

  // ---- 外觀 ------------------------------------------------------------------
  BUILD.appearance=async(body,token)=>{
    let p;try{p=await call('native.presentationGet');}catch{p={theme:'system',readingSize:'large',darkPalette:'forest',persistence:'unavailable'};}
    if(!live(token))return;const prefs=store.get().prefs;
    const base=p.theme==='dark'?p.darkPalette:p.theme;
    const status=h('p',{class:'sc-inline-status',role:'status'},p.persistence==='unavailable'?'這個瀏覽器無法保存外觀偏好；變更只在本頁有效。':'');
    const applyBase=async v=>{const patch=v==='system'?{theme:'system'}:v==='light'?{theme:'light'}:{theme:'dark',darkPalette:v};try{const latest=await call('native.presentationGet');const {persistence,...rest}=latest;const saved=await call('native.presentationSave',{...rest,...patch});store.set(x=>({...x,prefs:{...x.prefs,base:patch.theme,dark:patch.theme==='dark'||(patch.theme==='system'&&x.prefs.systemDark===true)}}));status.textContent=saved.persistence==='saved'?'已保存。舞台、書架與創作頁會一起套用。':'已套用；這個瀏覽器無法保存。';}catch(error){status.textContent=friendly(error);}};
    fill(body,
      group('介面',row('介面明暗與底色',segmented(base,[['system','跟隨系統'],['light','淺色'],['forest','深色・森林綠'],['black','深色・黑'],['wine','深色・酒紅']],v=>void applyBase(v),'介面明暗'),{id:'theme',hint:'舞台依明暗切換；深色配色套用在書架、創作頁與 Card Studio。'})),
      group('閱讀',row('閱讀主題',segmented(prefs.theme,[['auto','跟隨作品'],['neutral','中性'],['campus','校園'],['road','公路'],['fantasy','奇幻']],v=>actions.setPref('theme',v),'閱讀主題'),{id:'genre',hint:'只改變遊玩畫面的配色與字體氣氛；「跟隨作品」使用作者設定的主題。'}),
        row('字級',segmented(prefs.size,[['normal','標準'],['large','大字']],v=>actions.setPref('size',v),'字級'),{id:'size',hint:'也可以在遊玩頁 ⋯ › 外觀快速切換，兩處是同一個設定。'}),
        row('快捷鍵',h('span',{class:'sc-kbd-list'},h('kbd',null,'Ctrl'),'＋',h('kbd',null,'Enter'),' 送出・',h('kbd',null,'Enter'),' 換行・',h('kbd',null,'Esc'),' 關閉面板'))),
      status);
    return {};
  };

  // ---- Agent 中心 ------------------------------------------------------------
  BUILD.agents=async(body,token)=>{
    body.append(loading());
    const scope=scopeOf('agents'),r=run();
    let catalog,globalSnap,runSnap,inspiration=null;
    try{
      [catalog,globalSnap,runSnap,inspiration]=await Promise.all([call('agentModelCatalog',{}),call('agentModelDefaults',{}),scope==='run'?call('agentModels',{runId:r.runId}):null,scope==='run'?call('inspirationSettings',{runId:r.runId,expectedLifecycleRevision:r.lifecycleRevision??0}).catch(()=>null):null]);
    }catch(error){if(live(token))fill(body,failed(error,()=>render()));return;}
    if(!live(token))return;
    const snap=scope==='run'?runSnap:globalSnap;
    const initial={roles:structuredClone(snap.settings.roles),outputModes:structuredClone(snap.settings.outputModes??{}),architectPolicy:snap.settings.architectPolicy??null,settlementMode:snap.settings.settlementMode??'legacy',inspiration:inspiration?{mode:inspiration.mode,interval:inspiration.interval,loreEnabled:inspiration.loreEnabled===true,contextual:inspiration.contextual===true}:null};
    const f=form(initial);let selected=agentSelected,efforts=new Map();
    const pair=x=>x?JSON.stringify([x.provider,x.model]):'';
    const modelOptions=saved=>{const out=[['', scope==='run'?'不在此演出指定（沿用全域）':'不指定（沿用 Host／DSH 目前模型）']];const seen=new Set();for(const p of catalog.providers){for(const m of p.models){const v=JSON.stringify([p.id,m.id]);seen.add(v);out.push([v,`${p.name} / ${m.name||m.id}`]);}}if(saved&&!seen.has(pair(saved)))out.push([pair(saved),`已保存但目前無法選用：${saved.provider} / ${saved.model}`,true]);return out;};
    const unavailable=catalog.providers.filter(p=>p.status!=='ready');
    const overview=h('div',{class:'sc-table-wrap','data-sc-anchor':'overview'}),detail=h('div',{class:'sc-agent-detail'});
    function effectiveCell(role){
      const eff=snap.effective?.[role],draftSel=f.draft.roles[role],savedSel=f.saved.roles[role],changed=pair(draftSel)!==pair(savedSel)||(draftSel?.reasoningEffort??'')!==(savedSel?.reasoningEffort??'');
      if(changed)return h('span',{class:'sc-eff'},draftSel?`${draftSel.model}`:'（恢復繼承）',badge('pending','未保存'));
      return eff?h('span',{class:'sc-eff'},h('span',{class:'sc-mono'},eff.model),h('small',null,eff.provider)):h('span',{class:'sc-muted'},'無可用模型');
    }
    function drawOverview(){
      const tbody=h('tbody');
      for(const [role,zh,en] of ROLES){
        const own=f.draft.roles[role],eff=snap.effective?.[role],key=snap.sourceKeys?.[role];
        tbody.append(h('tr',{class:role===selected?'on':'',onclick:()=>pick(role)},
          h('th',{scope:'row'},h('button',{type:'button',class:'sc-agent-name',onclick:e=>{e.stopPropagation();pick(role);}},h('strong',null,zh),h('small',null,en)),INHERIT[role]&&!own?h('small',{class:'sc-inherit'},'↳ 未設定時沿用'+ROLE_NAME[INHERIT[role]].split(' ')[0]):null),
          h('td',null,effectiveCell(role)),
          h('td',{class:'sc-hide-narrow'},eff?(eff.reasoningEffort??'供應商預設'):'—'),
          h('td',null,key?scopeBadge(key):'—'),
          h('td',{class:'sc-hide-narrow'},own?badge(scope==='run'?'run':'global',scope==='run'?'此演出已指定':'全域已指定'):h('span',{class:'sc-muted'},'—'))));
      }
      fill(overview,h('table',{class:'sc-table'},h('thead',null,h('tr',null,h('th',null,'Agent'),h('th',null,'生效模型'),h('th',{class:'sc-hide-narrow'},'Reasoning'),h('th',null,'來源'),h('th',{class:'sc-hide-narrow'},scope==='run'?'此演出':'全域'))),tbody));
    }
    async function loadEfforts(sel){const k=pair(sel);if(!k)return null;if(!efforts.has(k))efforts.set(k,call('agentModelCatalog',{selection:{provider:sel.provider,model:sel.model}}).then(v=>v.efforts??[],()=>null));return efforts.get(k);}
    async function drawDetail(){
      if(!selected){fill(detail,h('p',{class:'sc-empty-hint'},'點選上方任一個 Agent，查看與調整它的設定。'));return;}
      const role=selected,[,zh,en,desc]=ROLES.find(x=>x[0]===role),own=f.draft.roles[role];
      const effSel=h('span'),effortHost=h('span');
      const kinds=(snap.outputModeKinds??[]).filter(k=>WORK_ROLE[k]===role);
      const modelSel=select(pair(own),modelOptions(f.saved.roles[role]),v=>{if(!v){f.set('roles.'+role,null);}else{const [provider,model]=JSON.parse(v);f.set('roles.'+role,{provider,model});}drawOverview();void drawEffort();},zh+' 模型');
      async function drawEffort(){
        const sel=f.draft.roles[role];effortHost.replaceChildren();
        if(!sel){effortHost.append(h('span',{class:'sc-muted'},'沿用繼承來源的設定'));return;}
        effortHost.append(h('span',{class:'sc-muted'},'正在讀取支援的推理強度…'));const list=await loadEfforts(sel);if(selected!==role)return;
        const opts=[['','依路由預設（不指定）'],['provider_default','供應商預設（不送出推理參數）'],...(list??[]).map(v=>[v,v])];
        if(sel.reasoningEffort&&!opts.some(o=>o[0]===sel.reasoningEffort))opts.push([sel.reasoningEffort,`已保存但目前不支援：${sel.reasoningEffort}`,true]);
        fill(effortHost,select(sel.reasoningEffort??'',opts,v=>{const next={...f.draft.roles[role]};if(v)next.reasoningEffort=v;else delete next.reasoningEffort;f.set('roles.'+role,next);drawOverview();},'Reasoning'),list===null?h('small',{class:'sc-muted'},'無法確認此模型支援的推理強度。'):(!list.length?h('small',{class:'sc-muted'},'此模型沒有可調的推理強度。'):null));
      }
      const eff=snap.effective?.[role],key=snap.sourceKeys?.[role];
      const workRoutes=kinds.filter(k=>snap.effectiveWorkRoutes?.[k]?.requested).map(k=>{const route=snap.effectiveWorkRoutes[k],model=route.requested;return row(WORK_LABEL[k]??k,h('span',{'data-sc-work-route':k},h('span',{class:'sc-mono'},model.provider+' / '+model.model),' ・ ',model.reasoningEffort??'供應商預設',' ',scopeBadge(route.selectionSource)));});
      effSel.append(eff?h('span',null,h('span',{class:'sc-mono'},`${eff.provider} / ${eff.model}`),' ',key?scopeBadge(key):null):h('span',{class:'sc-muted'},'目前沒有可用的模型'));
      const formats=kinds.map(kind=>{
        const supported=snap.outputModeOptions?.[kind]??['prompt_only'],ownMode=f.draft.outputModes[kind]??'';
        const options=[['',scope==='run'?'沿用全域設定':'沿用系統預設'],...supported.map(m=>[m,MODE_LABEL[m]??m])];
        const mode=snap.effectiveOutputModes?.[kind]??'prompt_only',from=snap.outputModeSources?.[kind]??'default';
        return row(WORK_LABEL[kind]??kind,supported.length===1?h('span',{class:'sc-muted'},'這項工作只使用 Prompt Only'):select(ownMode,options,v=>{f.set('outputModes.'+kind,v||null);},WORK_LABEL[kind]),{meta:h('span',null,'目前：'+(MODE_LABEL[mode]??mode)+'・',badge(from==='run'?'run':from==='global'?'global':'host',{run:'此演出',global:'全域',default:'系統預設'}[from]??from))});
      });
      const extras=[];
      if(role==='stat'){
        if(scope==='run')extras.push(row('PostStat 結算策略',segmented(f.draft.settlementMode,[['legacy','完整上下文'],['optimized','精簡上下文（試用）'],['shadow','完整＋影子比對（另計用量）']],v=>f.set('settlementMode',v),'PostStat 結算策略'),{hint:'只對這場演出生效。「恢復預設」會回到完整上下文。'}));
        else extras.push(notice('info',h('p',null,'PostStat 結算策略只能逐場設定（Runtime 只讀取演出層的值）。請在「套用範圍：此演出」調整。')));
      }
      if(role==='architect'){
        const pol=f.draft.architectPolicy??snap.architectPolicy;
        const setPol=(k,v)=>{const base=f.draft.architectPolicy??{maxConsultations:snap.architectPolicy.maxConsultations,timeoutMs:snap.architectPolicy.timeoutMs,...(snap.architectPolicy.maxReadCalls!==undefined?{maxReadCalls:snap.architectPolicy.maxReadCalls}:{})};f.set('architectPolicy',v==null?base:{...base,[k]:v});};
        extras.push(row('每輪最多諮詢次數',number(pol.maxConsultations,{min:1,max:8,onchange:v=>setPol('maxConsultations',v),label:'每輪最多諮詢次數'}),{hint:f.draft.architectPolicy?(scope==='run'?'此演出已指定':'全域已指定'):'目前沿用'+(scope==='run'?'全域或系統預設':'系統預設')}),
          row('每次期限',number(Math.round(pol.timeoutMs/1000),{min:1,max:600,unit:'秒',onchange:v=>setPol('timeoutMs',v==null?null:v*1000),label:'每次期限'})),
          row('每次最多查詢資料',number(pol.maxReadCalls??6,{min:1,max:12,unit:'次',onchange:v=>setPol('maxReadCalls',v),label:'每次最多查詢資料'})));
        if(scope==='run'&&!r.architect?.enabled)extras.push(notice('info',h('p',null,'這場演出沒有啟用故事架構師；設定會保存，但目前不會被使用。')));
      }
      if((role==='ideas'||role==='director')&&scope==='run'&&f.draft.inspiration){
        const insp=f.draft.inspiration,labels={off:'關閉',model:'模型聯想',search:'外部搜尋（DeepSeek）'},avail=inspiration.availableModes??[];
        if(role==='director')extras.push(row('導演可按需查世界書',toggle(insp.loreEnabled,v=>f.set('inspiration.loreEnabled',v),'導演可按需查世界書'),{hint:'單一 Writer 模式時，導演可以主動查閱作品世界書。'}));
        else extras.push(row('背景靈感來源',select(insp.mode,[...new Set([...avail,insp.mode])].map(k=>[k,labels[k]??k,!avail.includes(k)]),v=>f.set('inspiration.mode',v),'背景靈感來源')),
          row('每幾個回合準備一批',number(insp.interval,{min:1,max:1000,unit:'回合',onchange:v=>f.set('inspiration.interval',v),label:'靈感間隔'})),
          row('允許送出近期行動與正文節錄',toggle(insp.contextual,v=>f.set('inspiration.contextual',v),'允許送出近期行動與正文節錄'),{hint:'開啟後，靈感模型會收到近期玩家行動與正文節錄；外部搜尋只送經檢查的抽象查詢。'}));
      }
      if((role==='ideas'||role==='director')&&scope!=='run')extras.push(notice('info',h('p',null,role==='director'?'「導演查世界書」是逐場設定，請在「此演出」範圍調整。':'背景靈感來源與頻率是逐場設定，請在「此演出」範圍調整。')));
      const restore=h('button',{type:'button',class:'ghost small',onclick:()=>{f.set('roles.'+role,null);for(const k of kinds)f.set('outputModes.'+k,null);if(role==='architect')f.set('architectPolicy',null);if(role==='stat'&&scope==='run')f.set('settlementMode','legacy');drawOverview();void drawDetail();}},scope==='run'?'恢復繼承（移除此演出的指定）':'恢復預設（移除全域指定）');
      fill(detail,h('div',{class:'sc-detail-head','data-sc-anchor':'role-'+role},h('div',null,h('h3',null,zh,' ',h('span',{class:'sc-en'},en)),h('p',null,desc)),restore),
        group('模型',row('模型與供應商',modelSel,{meta:h('span',null,workRoutes.length?'職位代表路由：':'目前生效：',effSel)}),row('推理強度 Reasoning',effortHost),INHERIT[role]&&!own?notice('info',h('p',null,`沒有指定時，${zh}沿用 ${ROLE_NAME[INHERIT[role]]} 的模型。`)):null),
        workRoutes.length?group('分工作生效路由',...workRoutes):null,
        extras.length?group('職責參數',...extras):null,
        kinds.length?group('輸出格式 Structured Outputs',h('p',{class:'sc-group-hint'},'設為 JSON／Schema 前請確認實際路線支援；不支援時會明確報錯，不會默默降級或換模型。'),...formats):null);
      void drawEffort();
    }
    function pick(role){selected=agentSelected=role;drawOverview();void drawDetail();requestAnimationFrame(()=>detail.scrollIntoView({block:'nearest'}));}
    fill(body,
      scopeSwitch('agents',[['global','全域預設'],['run','此演出']],()=>void render()),
      scope==='run'?notice('info',h('p',null,'正在調整「',runLabel(),'」。沒有指定的 Agent 沿用全域預設；修改全域不會覆蓋這裡的指定。')):notice('info',h('p',null,'全域預設套用到所有沒有逐場指定的演出。已在演出層指定的 Agent 不受影響。')),
      unavailable.length?notice('warn',h('p',null,'部分供應商目前沒有可選的模型清單：'+unavailable.map(p=>p.name||p.id).join('、')+'。已保存的選擇會保留，不會自動換模型。')):null,
      snap.previewUnavailable?notice('warn',h('p',null,'目前無法計算生效路由；列表只顯示已保存的設定。')):null,
      overview,detail,
      h('div',{class:'sc-actions'},h('button',{type:'button',class:'ghost small',onclick:()=>{for(const [role] of ROLES)f.set('roles.'+role,null);for(const k of Object.keys(f.draft.outputModes))f.set('outputModes.'+k,null);f.set('architectPolicy',null);if(scope==='run')f.set('settlementMode','legacy');drawOverview();void drawDetail();}},scope==='run'?'全部恢復繼承':'全部恢復預設'),h('span',{class:'sc-muted'},'只會修改未保存的草稿；按「保存」才生效。'))
    );
    drawOverview();void drawDetail();
    const changedRoles=()=>ROLES.filter(([role])=>JSON.stringify(f.draft.roles[role]??null)!==JSON.stringify(f.saved.roles[role]??null)).length;
    return {dirty:f.dirty,discard:()=>f.reset(),
      dirtyText:()=>{const n=changedRoles();return n?`${n} 個 Agent 有未保存的變更`:'有未保存的變更';},
      invalid:()=>{const p=f.draft.architectPolicy;if(p&&[p.maxConsultations,p.timeoutMs,p.maxReadCalls].some(v=>v==null))return '架構師諮詢預算有不合法的數值';const i=f.draft.inspiration;if(i&&i.interval==null)return '靈感間隔必須是 1–1000';return null;},
      save:async()=>{
        const d=f.draft,s=f.saved,modes=Object.fromEntries(Object.entries(d.outputModes).map(([k,v])=>[k,v??null]));
        const modelChanged=JSON.stringify(d.roles)!==JSON.stringify(s.roles)||JSON.stringify(d.outputModes)!==JSON.stringify(s.outputModes)||JSON.stringify(d.architectPolicy)!==JSON.stringify(s.architectPolicy)||d.settlementMode!==s.settlementMode;
        if(modelChanged){
          const payload={roles:d.roles,outputModes:modes,expectedRevision:snap.settings.revision,operationId:uuid(),...(JSON.stringify(d.architectPolicy)!==JSON.stringify(s.architectPolicy)?{architectPolicy:d.architectPolicy}:{}),...(scope==='run'&&d.settlementMode!==s.settlementMode?{settlementMode:d.settlementMode}:{})};
          if(scope==='run')await call('agentModelsSave',{runId:r.runId,expectedLifecycleRevision:r.lifecycleRevision??0,...payload});else await call('agentModelDefaultsSave',payload);
        }
        if(d.inspiration&&JSON.stringify(d.inspiration)!==JSON.stringify(s.inspiration))await call('inspirationSettingsSave',{runId:r.runId,expectedLifecycleRevision:r.lifecycleRevision??0,mode:d.inspiration.mode,interval:d.inspiration.interval,loreEnabled:d.inspiration.loreEnabled,contextual:d.inspiration.contextual,expectedRevision:inspiration.revision,expectedLookupRevision:inspiration.lookupRevision});
        await render();
      }};
  };

  // ---- 記憶與摘要 ------------------------------------------------------------
  BUILD.memory=async(body,token)=>{
    body.append(loading());const scope=scopeOf('memory')==='run'?'run':'defaults',r=run();
    let defaults,status=null,legacy=null;
    try{[defaults,status,legacy]=await Promise.all([call('chapterDefaults'),scope==='run'?call('chapterStatus',{runId:r.runId}):null,scope==='run'?call('summaryStatus',{runId:r.runId}).catch(()=>null):null]);}
    catch(error){if(live(token))fill(body,failed(error,()=>render()));return;}
    if(!live(token))return;
    const pick=s=>({autoEnabled:s.autoEnabled===true,tokenThreshold:s.tokenThreshold,bufferTurns:s.bufferTurns,detail:s.detail});
    const f=form(pick(scope==='run'?status.settings:defaults.settings));
    const fields=h('div',{class:'sc-stack-groups'});
    function draw(){
      const d=f.draft;
      fill(fields,group('什麼時候整理',
        row('自動章節摘要',toggle(d.autoEnabled,v=>f.set('autoEnabled',v),'自動章節摘要'),{id:'auto',hint:scope==='run'?'關閉後，這場演出不再自動整理新章節，也不使用章節上下文。':'新演出建立時是否開啟自動章節摘要。'}),
        row('分章 Token 門檻',number(d.tokenThreshold,{min:4000,max:100000,step:1000,unit:'tokens',onchange:v=>f.set('tokenThreshold',v),label:'分章 Token 門檻'}),{id:'threshold',hint:'未歸檔原文估算累積到這個量時，開始尋找自然章界；超過 1.5 倍會在完整回合結尾收尾。越大，每章越長。'}),
        row('保留近期回合',number(d.bufferTurns,{min:0,max:50,unit:'回合',onchange:v=>f.set('bufferTurns',v),label:'保留近期回合'}),{id:'buffer',hint:'最近這幾回合保留原文、不納入章節。原文很長時會自動縮減。'})),
        group('摘要寫多細',row('摘要詳細程度',segmented(d.detail,DETAIL,v=>f.set('detail',v),'摘要詳細程度'),{id:'detail',hint:'決定摘要內容的詳細程度，不是 Token 數。'})));
    }
    draw();
    const parts=[scopeSwitch('memory',[['defaults','新演出預設'],['run','此演出']],v=>{scopeChoice.memory=v==='run'?'run':'global';void render();})];
    if(scope==='defaults'){
      parts.push(notice('info',h('p',null,'這裡的值只會用在之後新建立的演出。已存在的演出保留各自的設定，不會被改動。')),fields,
        h('div',{class:'sc-actions'},h('button',{type:'button',class:'ghost small',onclick:()=>{const sys=defaults.system;for(const k of Object.keys(sys))f.set(k,sys[k]);draw();}},'恢復系統預設值'),h('span',{class:'sc-muted'},`系統預設：開啟、${defaults.system.tokenThreshold.toLocaleString()} tokens、保留 ${defaults.system.bufferTurns} 回合、自動`)));
    }else{
      const cov=status.capacity?.coverage??{},uncovered=cov.uncoveredEstimatedTokens,thr=f.saved.tokenThreshold;
      const pct=Number.isFinite(uncovered)?Math.min(100,Math.round(uncovered/thr*100)):null;
      parts.push(notice('info',h('p',null,'正在調整「',runLabel(),'」。修改新演出預設值不會影響這裡。')),
        h('div',{class:'sc-progress-card'},h('div',{class:'sc-progress-head'},h('strong',null,'目前進度'),h('span',null,Number.isFinite(uncovered)?`未歸檔原文 ≈ ${uncovered.toLocaleString()} / ${thr.toLocaleString()} tokens`:'尚無可估算的未歸檔原文')),
          pct!==null?h('div',{class:'sc-progress',role:'progressbar','aria-valuemin':0,'aria-valuemax':100,'aria-valuenow':pct},h('span',{style:{width:pct+'%'}})):null,
          h('p',{class:'sc-muted'},status.settings.autoEnabled?`已整理 ${status.chapters?.length??0} 章。${(cov.uncoveredTurns??0)>0?`還有 ${cov.uncoveredTurns} 回合未歸檔。`:''}`:'自動章節摘要目前關閉。')),
        fields,
        h('div',{class:'sc-actions'},h('button',{type:'button',class:'ghost small',onclick:()=>{for(const k of Object.keys(defaults.settings))f.set(k,defaults.settings[k]);draw();}},'改用目前的新演出預設值'),h('span',{class:'sc-muted'},'只修改草稿；保存後才套用到這場演出。')));
      const title=h('input',{type:'text',class:'sc-text',maxlength:80,placeholder:'例如：抵達研究站','aria-label':'本章標題'}),chapterMsg=h('p',{class:'sc-inline-status',role:'status'});
      const closeBtn=h('button',{type:'button',class:'ghost small',onclick:async()=>{if(!title.value.trim()){chapterMsg.textContent='請填寫章節標題。';title.focus();return;}closeBtn.disabled=true;chapterMsg.textContent='正在結束並歸檔本章…';try{await runOperation('chapterClose',{title:title.value.trim()});chapterMsg.textContent='已送出歸檔；摘要完成後會出現在「回顧」。';title.value='';}catch(error){chapterMsg.textContent=friendly(error);}finally{closeBtn.disabled=false;}}},'結束並歸檔本章');
      const autoBtn=h('button',{type:'button',class:'ghost small',onclick:async()=>{autoBtn.disabled=true;chapterMsg.textContent='正在檢查可歸檔的章界…';try{await runOperation('chapterAuto',{});chapterMsg.textContent='已檢查；若達到門檻會開始整理。';}catch(error){chapterMsg.textContent=friendly(error);}finally{autoBtn.disabled=false;}}},'立即檢查可歸檔章界');
      parts.push(group('章節管理',row('結束目前這一章',h('div',{class:'sc-inline'},title,closeBtn),{id:'chapters',hint:'在故事告一段落時手動收章，不必等到門檻。'}),row('自動整理',autoBtn,{hint:'只在達到門檻時才會整理；不會補算已歸檔的章節。'}),row('查看章節',h('button',{type:'button',class:'link',onclick:()=>{void close(true).then(()=>actions.sheet('recap'));}},'打開「回顧」›')),chapterMsg));
      if(legacy){
        const rw={value:6};const legacyMsg=h('p',{class:'sc-inline-status',role:'status'},legacy.contextMode==='chapter_3_plus_8'?'這場演出已使用章節上下文；舊式滾動摘要只保留為相容資料，不會重複送入。':'');
        const lbtn=h('button',{type:'button',class:'ghost small',onclick:async()=>{lbtn.disabled=true;legacyMsg.textContent='正在更新滾動摘要…';try{await runOperation('summaryStart',{recentWindow:rw.value});legacyMsg.textContent='已更新。';}catch(error){legacyMsg.textContent=friendly(error);}finally{lbtn.disabled=false;}}},'更新滾動摘要');
        parts.push(h('details',{class:'sc-details','data-sc-anchor':'legacy'},h('summary',null,'相容：舊式滾動摘要（手動）'),
          h('p',{class:'sc-group-hint'},'舊版的單段滾動摘要。新的章節摘要已涵蓋這個功能；只有舊演出需要時才使用。'),
          row('摘要時保留的近期回合',number(6,{min:1,max:50,unit:'回合',onchange:v=>{rw.value=v??6;},label:'舊式摘要保留回合'}),{hint:'只用於這次手動更新，不會保存成設定。'}),lbtn,legacyMsg));
      }
    }
    parts.push(group('由系統控管（唯讀）',
      row('寫正文時參考的章節',h('span',null,'最近 3 章摘要＋最多 8 章相關回憶（3＋8）'),{hint:'章節回憶需要「記憶檢索服務」可用；不可用時保留原文。'}),
      row('摘要輸出上限',h('span',null,'每章約 16,000 字元'),{hint:'Runtime 的安全上限，不開放調整。'}),
      row('摘要與正文的輸入預算',h('span',null,'由 Runtime 依模型上下文自動分配'),{hint:'與分章門檻不同：門檻決定「什麼時候切章」，輸入預算決定「一次送多少內容」。'})));
    fill(body,...parts);
    return {dirty:f.dirty,discard:()=>{f.reset();draw();},
      invalid:()=>[f.draft.tokenThreshold,f.draft.bufferTurns].some(v=>v==null)?'門檻需為 4,000–100,000、保留回合 0–50 的整數':null,
      save:async()=>{const settings={...f.draft};
        if(scope==='defaults'){const v=await call('chapterDefaultsSave',{settings,expectedRevision:defaults.revision,operationId:uuid()});defaults=v;f.reset(pick(v.settings));}
        else{await runOperation('chapterSettings',{settings});f.reset({...settings});}
        await render();}};
  };

  // ---- 寫作規則 --------------------------------------------------------------
  BUILD.writing=async(body,token)=>{
    const r=run();if(!r){body.append(runOnly('寫作流程、文風、寫作方法與禁用詞'));return {};}
    body.append(loading());let mode,style,fresh,method;
    try{[mode,style,fresh,method]=await Promise.all([call('writingMode',{runId:r.runId}),call('proseStyle',{runId:r.runId}),call('runView',{runId:r.runId}),call('writingMethod',{runId:r.runId})]);}
    catch(error){if(live(token))fill(body,failed(error,()=>render()));return;}
    if(!live(token))return;
    const banText=list=>(list??[]).map(x=>typeof x==='string'?x:x.text??x.phrase??'').join('\n');
    const styleChoice=style.skill?.id??(style.text?'custom':'preset');
    const f=form({mode:mode.mode,style:{choice:styleChoice,text:style.text??'',skill:style.skill?{id:style.skill.id,label:style.skill.label,version:style.skill.version,sha256:style.skill.sha256}:null},ban:banText(fresh.banList)});
    const modeLabel={current:'舊版三階段（相容）',materials:'舊版素材整理（相容）',single_writer:'單一 Writer'};
    const lib=style.library?.styles??[];
    const text=h('textarea',{class:'sc-textarea',rows:6,placeholder:'自由寫下節奏、用字或描寫方式；可隨時改寫。','aria-label':'文風內容'},f.draft.style.text);
    const styleSel=select(styleChoice,[['preset','沿用卡片／Preset'],['custom','自訂文風'],...lib.map(s=>[s.id,s.label]),...(style.skill&&!lib.some(s=>s.id===style.skill.id)?[[style.skill.id,'原選風格（未安裝或已變更）',true]]:[])],v=>{const row=lib.find(s=>s.id===v);if(row){text.value=row.text;f.set('style',{choice:v,text:row.text,skill:{id:row.id,label:row.label,version:row.version,sha256:row.sha256}});}else{if(v==='preset')text.value='';f.set('style',{choice:v,text:text.value,skill:null});}},'寫作風格');
    text.addEventListener('input',()=>{styleSel.value=text.value?'custom':'preset';f.set('style',{choice:styleSel.value,text:text.value,skill:null});});
    const importInput=h('input',{type:'file',accept:'.json,application/json',hidden:true}),importMsg=h('p',{class:'sc-inline-status',role:'status'});
    importInput.addEventListener('change',async()=>{const file=importInput.files?.[0];if(!file)return;if(file.size>1024*1024){importMsg.textContent='文風包過大，請選擇 1 MiB 以內的 JSON。';return;}importMsg.textContent='正在匯入文風包…';try{const pack=JSON.parse(await file.text());await call('writingStylesImport',{runId:r.runId,pack,expectedRevision:style.library?.revision??0,operationId:uuid()});importMsg.textContent='已匯入；可在上方選擇並保存。';await render();}catch(error){importMsg.textContent='未匯入：'+(error instanceof SyntaxError?'不是有效的 JSON 文風包。':friendly(error));}finally{importInput.value='';}});
    const ban=h('textarea',{class:'sc-textarea',rows:5,placeholder:'每行一項；正文出現時會改寫','aria-label':'禁用詞'},f.draft.ban);ban.addEventListener('input',()=>f.set('ban',ban.value));
    // Management stays separate from prose style; never round-trip a frozen built-in via a DOM textarea.
    const methods=method.library?.methods??[], methodOpts=()=>[
      ['off','不使用'],['custom','自訂文字'],...methods.map(m=>[m.id,m.label+' · v'+m.version]),
    ];
    const pinned=method.method;
    const pinnedChoice=method.selection==='library'&&pinned?'pinned':method.selection??'off';
    const libraryChoice=(m)=>({selection:'library',methodId:m.id,methodVersion:m.version,methodHash:m.sha256,text:m.text});
    const methodBase=pinnedChoice==='pinned'?libraryChoice(pinned):{selection:pinnedChoice,text:pinned?.text??''};
    f.saved.method=f.draft.method=methodBase;
    f.saved.catalog=f.draft.catalog=null;
    let methodRev=method.revision, libraryRev=method.library?.revision, pendingMethod=null,pendingCatalog=null;
    const methodStatus=h('p',{class:'sc-inline-status',role:'status'});
    const availableMode=()=>f.draft.mode==='single_writer';
    const describeMethod=()=>{methodStatus.textContent=(!availableMode()?'此寫作流程不適用；仍保留本團設定。':'')+(f.draft.method.selection==='off'?'不追加任何寫作方法。':f.draft.method.selection==='custom'?'使用本團自訂文字。':'使用獨立的寫作方法，不變更文風或模型。')+(method.library?.status==='unavailable'?' 方法庫目前無法讀取。':'');};
    let methodText, methodFull, cloneMethod, updateMethod, methodSelect, editor, editorName, editorText, editorStatus;
    function showMethod(){
      const current=f.draft.method;
      methodText.value=current.text??'';methodText.readOnly=current.selection!=='custom';
      methodFull.hidden=current.selection==='off';
      cloneMethod.hidden=current.selection!=='library';
      const listed=methods.find(m=>m.id===current.methodId&&m.version===current.methodVersion&&m.sha256===current.methodHash);
      updateMethod.hidden=!listed||listed.id.startsWith('builtin-');
      updateMethod.disabled=!Number.isSafeInteger(libraryRev);
      describeMethod();
    }
    function selectMethod(value){
      const row=methods.find(m=>m.id===value);
      const priorDraft=f.draft.method;
      const next=value==='pinned'?methodBase:value==='off'?{selection:'off',text:''}:value==='custom'?{selection:'custom',text:priorDraft.text??''}:row?libraryChoice(row):methodBase;
      f.set('method',next);showMethod();
    }
    function openMethodEditor(existing){
      const current=f.draft.method;
      const row=existing?methods.find(m=>m.id===current.methodId&&m.version===current.methodVersion&&m.sha256===current.methodHash&&!m.id.startsWith('builtin-')):null;
      if(existing&&!row)return;
      const draft={id:row?.id,label:row?.label??'',text:row?.text??current.text??''};
      f.set('catalog',draft);
      editorName.value=draft.label;editorText.value=draft.text;editor.hidden=false;
      editorStatus.textContent=row?'保存成新版；已選用的舊副本不會更動。':'另存到共用方法庫，不會自動套用到本團。';
      editorName.focus();
    }
    const opts=[...methodOpts()];
    if(pinnedChoice==='pinned')opts.splice(2,0,['pinned','本團已保存：'+pinned.label+' · v'+pinned.version]);
    methodSelect=select(pinnedChoice,opts,selectMethod,'寫作方法');
    const initialMethodLabel=pinnedChoice==='pinned'?pinned.label+' · v'+pinned.version:pinnedChoice==='custom'?'本團自訂文字':'不使用';
    methodText=h('textarea',{class:'sc-textarea',rows:6,'aria-label':'寫作方法全文',placeholder:'只提供寫作方法，不會改變文風、玩家控制或角色權限。'});
    methodText.addEventListener('input',()=>{if(f.draft.method.selection==='custom')f.set('method',{selection:'custom',text:methodText.value});});
    cloneMethod=h('button',{type:'button',class:'ghost small',onclick:()=>{methodSelect.value='custom';selectMethod('custom');methodText.focus();}},'複製為本團自訂');
    updateMethod=h('button',{type:'button',class:'ghost small',onclick:()=>openMethodEditor(true)},'編輯並另存新版');
    const newMethod=h('button',{type:'button',class:'ghost small',disabled:!Number.isSafeInteger(libraryRev),onclick:()=>openMethodEditor(false)},'另存新方法');
    methodFull=h('details',null,h('summary',null,'檢視／編輯方法全文'),methodText,h('div',{class:'sc-inline'},cloneMethod,newMethod,updateMethod));
    editorName=h('input',{type:'text',class:'sc-input',maxlength:100,'aria-label':'方法名稱'});
    editorText=h('textarea',{class:'sc-textarea',rows:6,'aria-label':'方法庫正文'});
    editorStatus=h('p',{class:'sc-inline-status',role:'status'});
    const cancelEditor=h('button',{type:'button',class:'ghost small',onclick:()=>{f.set('catalog',null);editor.hidden=true;}},'取消方法庫編輯');
    editor=h('div',{hidden:true},editorStatus,row('方法名稱',editorName),row('方法庫正文',editorText),cancelEditor);
    editorName.addEventListener('input',()=>f.set('catalog.label',editorName.value));
    editorText.addEventListener('input',()=>f.set('catalog.text',editorText.value));
    showMethod();
    const methodGroup=group('寫作方法',
      row('本團方法',methodSelect,{id:'writing-method',hint:'目前保存：'+initialMethodLabel+'。本團獨立，和文風、模型及 Provider 無關。',meta:methodStatus}),
      methodFull,editor);
    async function saveMethodChanges(d,s){
      // Keep the immutable, currently pinned copy unless the user changes selection.
      if(JSON.stringify(d.method)!==JSON.stringify(s.method)){
        const {selection,methodId,methodVersion,methodHash,text}=d.method,key=JSON.stringify(d.method);
        if(pendingMethod?.key!==key)pendingMethod={key,op:uuid()};
        const saved=await call('writingMethodSave',{runId:r.runId,expectedLifecycleRevision:r.lifecycleRevision??0,selection,...(selection==='library'?{methodId,methodVersion,methodHash}:selection==='custom'?{text}:{}),expectedRevision:methodRev,operationId:pendingMethod.op});
        methodRev=saved.revision;pendingMethod=null;f.saved.method=structuredClone(d.method);
      }
      if(d.catalog){
        const {id,label,text}=d.catalog,key=JSON.stringify(d.catalog);
        if(pendingCatalog?.key!==key)pendingCatalog={key,op:uuid(),id:id??'local-'+uuid()};
        const updated=await call('writingMethodLibrarySave',{runId:r.runId,expectedLifecycleRevision:r.lifecycleRevision??0,id:pendingCatalog.id,label:label.trim(),text,expectedRevision:libraryRev,operationId:pendingCatalog.op});
        libraryRev=updated.revision;pendingCatalog=null;f.saved.catalog=null;f.draft.catalog=null;
      }
    }
    const canSwitch=mode.mode!=='single_writer'&&mode.availability?.single_writer?.status!=='unavailable';
    fill(body,
      notice('info',h('p',null,'以下設定只套用到「',runLabel(),'」，從下一個新回合開始生效。')),
      group('寫作流程',row('目前的寫作流程',h('span',null,modeLabel[mode.mode]??mode.mode),{id:'mode',hint:mode.mode==='single_writer'?'單一 Writer：導演判斷後，由 Writer 一次寫出完整正文。':'這場演出使用舊版流程。'}),canSwitch?row('改用單一 Writer',toggle(f.draft.mode==='single_writer',v=>{f.set('mode',v?'single_writer':mode.mode);describeMethod();},'改用單一 Writer'),{hint:'改用後，舊版流程不會再使用。'}):null),
      group('文風 Preset',row('寫作風格',styleSel,{id:'style',hint:'選擇完整文風 Skill，或寫下自訂文風。自訂內容優先於卡片 Preset，不改變事件、行動者或結果。'}),row('文風內容',text),row('文風包',h('div',{class:'sc-inline'},h('button',{type:'button',class:'ghost small',onclick:()=>importInput.click()},'匯入文風包…'),importInput),{meta:importMsg})),
      methodGroup,
      group('禁用詞 BanList',row('禁用詞',ban,{id:'banlist',hint:'只套用到這場演出。每行一個詞或短語。'})));
    return {dirty:f.dirty,invalid:()=>f.draft.method.selection==='custom'&&!f.draft.method.text.trim()?'請輸入本團自訂文字。':f.draft.catalog&&(!f.draft.catalog.label.trim()||!f.draft.catalog.text.trim())?'請填寫方法名稱及方法內容。':null,discard:()=>{f.reset();},save:async()=>{
      const d=f.draft,s=f.saved;
      await saveMethodChanges(d,s);
      if(d.mode!==s.mode)await call('writingModeSave',{runId:r.runId,expectedLifecycleRevision:r.lifecycleRevision??0,mode:d.mode,expectedRevision:mode.revision,operationId:uuid()});
      if(JSON.stringify(d.style)!==JSON.stringify(s.style))await call('proseStyleSave',{runId:r.runId,expectedLifecycleRevision:r.lifecycleRevision??0,text:d.style.choice==='preset'?'':d.style.text,...(d.style.skill?{skillId:d.style.skill.id,skillHash:d.style.skill.sha256}:{}),expectedRevision:style.revision,operationId:uuid()});
      if(d.ban!==s.ban){const latest=await call('runView',{runId:r.runId});await call('banList',{runId:r.runId,banList:d.ban.split('\n').map(x=>x.trim()).filter(Boolean),expectedVersion:latest.version,expectedLifecycleRevision:latest.lifecycleRevision??0});}
      await render();}};
  };

  // ---- 記憶檢索服務 ----------------------------------------------------------
  const text8=value=>new TextEncoder().encode(value),b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)));
  async function sealKeys(transport,request,keys){
    if(!Object.keys(keys).length)return null;
    if(!transport?.publicKey||!crypto?.subtle)throw Object.assign(Error('此頁無法安全封裝金鑰。'),{code:'CHAPTER_SETTINGS_CRYPTO_UNAVAILABLE'});
    const aes=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt']),iv=crypto.getRandomValues(new Uint8Array(12));
    const rsa=await crypto.subtle.importKey('jwk',transport.publicKey,{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
    const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:text8(JSON.stringify({operationId:request.operationId,expectedRevision:request.expectedRevision,settings:request.settings}))},aes,text8(JSON.stringify(keys)));
    const wrappedKey=await crypto.subtle.encrypt({name:'RSA-OAEP'},rsa,await crypto.subtle.exportKey('raw',aes));
    return {keyId:transport.keyId,wrappedKey:b64(wrappedKey),iv:b64(iv),ciphertext:b64(ciphertext)};
  }
  BUILD.services=async(body,token)=>{
    body.append(loading());let snap;
    try{snap=await call('chapterProviderSettings');}catch(error){if(live(token))fill(body,failed(error,()=>render()));return;}
    if(!live(token))return;
    const s=snap.settings,f=form({enabled:s.flags.chapterModelsEnabled,embedding:{...s.embedding},rerank:{...s.rerank}});
    const keys={embedding:'',rerank:''},keyInputs=new Map(),writable=snap.storageAvailable&&!snap.saveOutcomeUncertain;
    const keySource=k=>k.source==='dsh'?(k.selectionRequired?'尚未選擇舞台排序模型。':'由舞台模型服務管理，本頁不讀取金鑰。'):`${k.stored?'已保存金鑰':'尚未保存金鑰'}・環境變數${k.environmentAvailable?'可用':'未找到'}（備援${k.environmentEnabled?'已開啟':'已關閉'}）・目前來源：${k.source==='stored'?'已保存金鑰':k.source==='environment'?'環境變數':'未設定'}`;
    const clearKeyInputs=()=>{keys.embedding=keys.rerank='';for(const input of keyInputs.values())input.value='';};
    const keyInput=(which,info)=>{const input=h('input',{type:'password',class:'sc-text',autocomplete:'off',placeholder:info.stored?'已保存；留空保留，輸入新值才替換':'輸入服務金鑰（不回填）','aria-label':which==='embedding'?'向量服務金鑰':'排序服務金鑰'});input.addEventListener('input',()=>{keys[which]=input.value;refreshBar();});keyInputs.set(which,input);return input;};
    const fields=h('div',{class:'sc-stack-groups'});
    function draw(){
      clearKeyInputs();keyInputs.clear();
      const d=f.draft,remote=['openrouter','openai','compatible'].includes(d.rerank.mode);
      const embUrl=h('input',{type:'url',class:'sc-text',value:d.embedding.baseUrl??'',readonly:d.embedding.provider!=='compatible','aria-label':'向量服務網址'});embUrl.addEventListener('input',()=>f.set('embedding.baseUrl',embUrl.value.trim()));
      const embModel=h('input',{type:'text',class:'sc-text',value:d.embedding.model??'','aria-label':'向量模型'});embModel.addEventListener('input',()=>f.set('embedding.model',embModel.value.trim()));
      const rrUrl=h('input',{type:'url',class:'sc-text',value:d.rerank.baseUrl??'',readonly:d.rerank.mode!=='compatible','aria-label':'排序服務網址'});rrUrl.addEventListener('input',()=>f.set('rerank.baseUrl',rrUrl.value.trim()));
      const rrModel=h('input',{type:'text',class:'sc-text',value:d.rerank.model??'','aria-label':'排序模型'});rrModel.addEventListener('input',()=>f.set('rerank.model',rrModel.value.trim()));
      const rrProvider=h('input',{type:'text',class:'sc-text',value:d.rerank.provider??'','aria-label':'排序供應商'});rrProvider.addEventListener('input',()=>f.set('rerank.provider',rrProvider.value.trim()));
      fill(fields,
        group('服務',row('允許章節摘要使用模型服務',toggle(d.enabled,v=>f.set('enabled',v),'允許章節摘要使用模型服務'),{hint:'關閉會暫停所有演出的自動摘要；已保存的摘要與各演出的開關保持不變。'})),
        group('向量模型 Embedding',h('div',{'data-sc-anchor':'embedding'}),
          row('供應商',select(d.embedding.provider,[['openrouter','OpenRouter'],['openai','OpenAI'],['compatible','相容 OpenAI 的服務']],v=>{const preset=v==='openrouter'?{baseUrl:'https://openrouter.ai/api/v1',model:'qwen/qwen3-embedding-8b',nebiusOnly:true}:v==='openai'?{baseUrl:'https://api.openai.com/v1',model:'text-embedding-3-small',nebiusOnly:false}:{baseUrl:'',nebiusOnly:false};f.set('embedding',{...f.draft.embedding,provider:v,...preset});draw();},'向量供應商')),
          row('向量模型',embModel),row('服務網址',embUrl),
          d.embedding.provider==='openrouter'?row('只透過 Nebius 提供',toggle(d.embedding.nebiusOnly,v=>f.set('embedding.nebiusOnly',v),'只透過 Nebius'),{hint:'OpenRouter 不會切換到其他路由。'}):null,
          row('服務金鑰',keyInput('embedding',snap.embeddingKey),{meta:keySource(snap.embeddingKey)}),
          row('允許使用環境變數備援',toggle(d.embedding.environmentFallback,v=>f.set('embedding.environmentFallback',v),'環境變數備援'),{hint:'已保存的金鑰優先；不會搬移環境變數的值。'})),
        group('排序模型 Rerank',h('div',{'data-sc-anchor':'rerank'}),
          row('模型來源',select(d.rerank.mode,[['dsh_current','沿用舞台目前模型'],['dsh_model','指定舞台中的模型'],['openrouter','OpenRouter'],['openai','OpenAI'],['compatible','相容 OpenAI 的服務']],v=>{const url=v==='openrouter'?'https://openrouter.ai/api/v1':v==='openai'?'https://api.openai.com/v1':'';f.set('rerank',{...f.draft.rerank,mode:v,baseUrl:url,...(v==='dsh_current'?{model:''}:{}),...(v==='dsh_current'||v==='dsh_model'?{environmentFallback:false}:{})});draw();},'排序模型來源')),
          d.rerank.mode==='dsh_model'?row('供應商 ID',rrProvider):null,d.rerank.mode!=='dsh_current'?row('排序模型',rrModel):null,
          remote?row('服務網址',rrUrl):null,remote?row('服務金鑰',keyInput('rerank',snap.rerankKey),{meta:keySource(snap.rerankKey)}):null,
          remote?row('允許使用環境變數備援',toggle(d.rerank.environmentFallback,v=>f.set('rerank.environmentFallback',v),'環境變數備援')):null));
      for(const el of fields.querySelectorAll('input,select,button'))if(!writable)el.disabled=true;
    }
    draw();
    const confirmBox=h('input',{type:'checkbox'}),clearMsg=h('p',{class:'sc-inline-status',role:'status'});
    const clearBtn=h('button',{type:'button',class:'danger small',disabled:true,onclick:async()=>{if(!confirmBox.checked)return;clearKeyInputs();clearBtn.disabled=true;clearMsg.textContent='正在清除…';try{await call('chapterProviderClear',{operationId:uuid(),expectedRevision:snap.revision,confirmation:'clear-shared-chapter-settings'});clearMsg.textContent='已清除共用金鑰並停用進階服務；故事沒有被刪除。';await render();}catch(error){clearMsg.textContent=friendly(error);clearBtn.disabled=false;}}},'清除共用設定與金鑰');
    confirmBox.addEventListener('change',()=>{clearBtn.disabled=!confirmBox.checked||!writable;});
    fill(body,
      notice('info',h('p',null,'這些是所有演出共用的服務設定。保存不會發出模型請求；各演出是否摘要，仍由「記憶與摘要」的開關決定。')),
      !snap.storageAvailable?notice('warn',h('p',null,'目前沒有可寫入的 DSH 憑證儲存，不能保存金鑰。')):null,
      snap.saveOutcomeUncertain?notice('warn',h('p',null,'上次保存結果未知。請重新整理確認；章節工作已暫停，不會重送金鑰。')):null,
      fields,
      h('section',{class:'sc-danger-zone','data-sc-anchor':'danger'},h('h3',null,'危險操作'),h('p',null,'清除本頁的共用設定與已保存的金鑰，並停用章節回憶服務。不會刪除任何故事或摘要。'),h('label',{class:'sc-check'},confirmBox,' 我了解這會清除共用設定與金鑰'),clearBtn,clearMsg));
    return {dirty:()=>f.dirty()||!!keys.embedding||!!keys.rerank,discard:()=>{f.reset();draw();},save:async()=>{
      const d=f.draft,native=d.rerank.mode==='dsh_current'||d.rerank.mode==='dsh_model';
      const settings={flags:{chapterModelsEnabled:d.enabled,chapterRetrievalEnabled:d.enabled,chapterEmbeddingEnabled:d.enabled},embedding:{provider:d.embedding.provider,model:d.embedding.model,baseUrl:d.embedding.baseUrl,nebiusOnly:d.embedding.provider==='openrouter'&&d.embedding.nebiusOnly===true,environmentFallback:d.embedding.environmentFallback===true},rerank:{mode:d.rerank.mode,provider:d.rerank.mode==='dsh_model'?d.rerank.provider:'',model:d.rerank.mode==='dsh_current'?'':d.rerank.model,baseUrl:native?'':d.rerank.baseUrl,environmentFallback:native?false:d.rerank.environmentFallback===true}};
      const payload={operationId:uuid(),expectedRevision:snap.revision,settings},secret={};if(keys.embedding)secret.embedding=keys.embedding;if(keys.rerank)secret.rerank=keys.rerank;
      clearKeyInputs();
      try{payload.sealedKeys=await sealKeys(snap.keyTransport,payload,secret);}finally{for(const key of Object.keys(secret))delete secret[key];}
      try{await call('chapterProviderSave',payload);await render();}finally{clearKeyInputs();}}};
  };

  // ---- 狀態面板 --------------------------------------------------------------
  BUILD.panel=async(body,token)=>{
    const r=run();if(!r){body.append(runOnly('狀態面板'));return {};}
    body.append(loading());let saved;
    try{saved=await call('presentation',{runId:r.runId});}catch(error){if(live(token))fill(body,failed(error,()=>render()));return;}
    if(!live(token))return;
    const msg=h('p',{class:'sc-inline-status',role:'status'}),frame=h('iframe',{class:'sc-preview',title:'狀態面板預覽',sandbox:'',referrerpolicy:'no-referrer',hidden:true});let preview=null;
    const applyBtn=h('button',{type:'button',class:'primary small',hidden:true,onclick:async()=>{applyBtn.disabled=true;msg.textContent='正在套用…';try{await call('presentationApply',{runId:r.runId,expectedLifecycleRevision:r.lifecycleRevision??0,expectedPresentationRevision:saved.presentationRevision,operationId:uuid(),confirmed:true,previewToken:preview.previewToken});msg.textContent='已套用。故事進度與狀態不變。';await actions.reload?.().catch(()=>{});await render();}catch(error){msg.textContent=friendly(error);applyBtn.disabled=false;}}},'確認套用到這場演出');
    const restore=target=>async()=>{msg.textContent='正在還原…';try{await call('presentationRestore',{runId:r.runId,expectedLifecycleRevision:r.lifecycleRevision??0,expectedPresentationRevision:saved.presentationRevision,operationId:uuid(),confirmed:true,target});msg.textContent='已還原。';await actions.reload?.().catch(()=>{});await render();}catch(error){msg.textContent=friendly(error);}};
    const load=h('button',{type:'button',class:'ghost small',disabled:saved.status!=='available',onclick:async()=>{load.disabled=true;msg.textContent='正在讀取工作卡並預覽目前狀態…';try{const source=await call('presentationSource',{runId:r.runId});if(!source?.frontend)throw Object.assign(Error(),{code:'PRESENTATION_SOURCE_UNAVAILABLE'});preview=await call('presentationPreview',{runId:r.runId,frontend:source.frontend,source:source.source,expectedPresentationRevision:saved.presentationRevision});frame.srcdoc=renderFrontendDocument(preview.preview.frontend,preview.preview.projection);frame.hidden=false;applyBtn.hidden=false;msg.textContent='這是目前已保存狀態的預覽，尚未套用。';}catch(error){msg.textContent=friendly(error);}finally{load.disabled=false;}}},'讀取工作卡面板並預覽');
    fill(body,
      group('目前狀態',row('這場演出的面板',h('span',null,saved.status!=='available'?'面板目前不可用；官方狀態顯示與故事仍可使用。':saved.usingOriginal?'使用原始面板／官方顯示':'使用已套用的面板'),{hint:saved.bindings?.length?'可讀取的欄位：'+saved.bindings.map(v=>v.displayName).join('、'):null})),
      group('更新',row('從工作卡更新',load,{hint:'只換外觀，不改故事進度；先預覽，確認後才套用。'}),frame,applyBtn,
        row('還原',h('div',{class:'sc-inline'},h('button',{type:'button',class:'ghost small',disabled:!saved.canRestoreOriginal,onclick:restore('original')},'還原原始面板'),h('button',{type:'button',class:'ghost small',disabled:!saved.canRestorePrevious,onclick:restore('previous')},'還原上一版')))),msg);
    return {};
  };

  // ---- 備份與匯入 ------------------------------------------------------------
  BUILD.backup=async body=>{
    const r=run();
    const ack=h('input',{type:'checkbox'}),exMsg=h('p',{class:'sc-inline-status',role:'status'});
    const exportBtn=h('button',{type:'button',class:'primary small',onclick:async()=>{if(!ack.checked){exMsg.textContent='請先勾選確認。';return;}exportBtn.disabled=true;exMsg.textContent='正在匯出…';try{const bundle=await call('exportRun',{runId:r.runId,acknowledgement:'export-private-run-data'},{timeout:90000});const url=URL.createObjectURL(new Blob([JSON.stringify(bundle)],{type:'application/json'})),a=h('a',{href:url,download:`SCEAN-演出備份-${(r.snapshot?.card?.name??'run').replace(/[\\/:*?"<>|]/g,'_')}.json`});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);exMsg.textContent='已下載完整演出備份。';}catch(error){exMsg.textContent=friendly(error);}finally{exportBtn.disabled=false;}}},'下載完整演出備份');
    const file=h('input',{type:'file',accept:'.json,application/json',class:'sc-file'}),ack2=h('input',{type:'checkbox'}),imMsg=h('p',{class:'sc-inline-status',role:'status'});
    const importBtn=h('button',{type:'button',class:'ghost small',onclick:async()=>{const fl=file.files?.[0];if(!fl){imMsg.textContent='請先選擇備份檔。';return;}if(!ack2.checked){imMsg.textContent='請先勾選確認。';return;}if(fl.size>16*1024*1024){imMsg.textContent='備份檔超過 16 MiB。';return;}importBtn.disabled=true;imMsg.textContent='正在驗證並匯入…';try{const bundle=JSON.parse(await fl.text());const v=await call('importRun',{bundle,acknowledgement:'import-private-run-data'},{timeout:90000});imMsg.textContent='已匯入。可以在書架找到這場演出。';if(v?.runId)setTimeout(()=>{void close(true).then(()=>actions.open?.(v.runId));},900);}catch(error){imMsg.textContent=error instanceof SyntaxError?'不是有效的備份檔。':friendly(error);}finally{importBtn.disabled=false;}}},'驗證並匯入');
    body.append(notice('warn',h('p',null,'完整備份包含這場演出所有角色的私人記憶與幕後狀態。請只存放在你信任的位置，不要公開分享。')),
      r?group('匯出這場演出',row('完整備份檔',h('div',{class:'sc-stack'},h('label',{class:'sc-check'},ack,' 我了解備份含有私人資料'),exportBtn),{hint:'包含正文、狀態與記憶；不包含筆記與世界動態的已讀紀錄。只想分享劇本，請用遊玩頁 ⋯ › 匯出劇本。'}),exMsg):runOnly('匯出完整備份'),
      group('匯入',row('備份檔（JSON，16 MiB 以內）',h('div',{class:'sc-stack'},file,h('label',{class:'sc-check'},ack2,' 我允許把備份中的私人資料匯入這台電腦'),importBtn),{hint:'全部驗證通過才會建立；相同的演出不會被覆蓋。只能匯入屬於目前作品的備份。'}),imMsg));
    return {};
  };

  // ---- 通知 ----------------------------------------------------------------
  BUILD.notify=async(body,token)=>{
    let caps;try{caps=await call('native.notificationCapabilities');}catch{caps={supported:false};}
    if(!live(token))return;const msg=h('p',{class:'sc-inline-status',role:'status'});
    const configure=async patch=>{try{if(patch.backgroundEnabled&&caps.permission!=='granted'){const v=await call('native.notificationEnable');caps={...caps,...v};}const v=await call('native.notificationConfigure',{enabled:patch.enabled??caps.enabled!==false,backgroundEnabled:patch.backgroundEnabled??caps.backgroundEnabled===true});caps={...caps,...(v??{}),...patch};msg.textContent='已更新。';}catch(error){msg.textContent=friendly(error);}};
    body.append(group('保存通知',
      row('頁內保存提示',toggle(caps.enabled!==false,v=>void configure({enabled:v}),'頁內保存提示'),{hint:'回合保存完成時，在畫面角落顯示提示。'}),
      row('背景桌面通知',caps.supported?toggle(caps.backgroundEnabled===true,v=>void configure({backgroundEnabled:v}),'背景桌面通知'):h('span',{class:'sc-muted'},'這個環境不支援桌面通知'),{hint:'切到其他視窗時，回合完成會發出系統通知。第一次開啟時系統會詢問權限。'})),msg);
    return {};
  };

  // ---- 診斷 ----------------------------------------------------------------
  BUILD.diagnostics=async(body,token)=>{
    const r=run(),s=store.get(),last=s.lastTurnPerformance,failure=s.op?.failure??s.run?.lastFailure;
    const parts=[];
    parts.push(group('最近的問題',failure?notice('bad',h('strong',null,friendly(failure)),h('p',{class:'sc-mono sc-muted'},'代碼：'+(failure.code??'未記錄'))):h('p',{class:'sc-muted'},r?'這場演出目前沒有待處理的錯誤。':'沒有開啟的演出。'),
      h('p',{class:'sc-group-hint'},'常見處理：模型或額度問題 → 「Agent 中心」換模型；內容太長 → 「記憶與摘要」開啟章節摘要或換上下文更大的模型。')));
    if(r&&last?.runId===r.runId){const t=k=>last[k]==null?'未觀測':((last[k]-last.sentAt)/1000).toFixed(2)+' 秒';parts.push(group('最近一回合的時間',h('div',{'data-sc-anchor':'timing'}),row('收到 Host 回執',t('receiptAt')),row('首次顯示暫存正文',t('previewReadableAt')),row('首次可讀正文',t('firstReadableAt')),row('可以安全輸入',t('safeInputAt'))));}
    const routes=h('div',{'data-sc-anchor':'routes'},loading());parts.push(group('生效路由',h('p',{class:'sc-group-hint'},'Runtime 對下一個新請求實際使用的模型。與 Agent 中心顯示的是同一份計算。'),routes));
    const priv=h('div',{'data-sc-anchor':'private'});
    if(r){const consent=h('input',{type:'checkbox'}),out=h('pre',{class:'sc-pre',hidden:true}),msg=h('p',{class:'sc-inline-status',role:'status'});
      const read=h('button',{type:'button',class:'ghost small',onclick:async()=>{if(!consent.checked){msg.textContent='請先勾選授權。';return;}read.disabled=true;msg.textContent='正在取得本機授權…';const viewerId=s.viewerId??'settings-'+uuid();try{const grant=await call('diagnosticsGrant',{runId:r.runId,viewerId,acknowledgement:'show-private-character-context-for-this-run'});const detailed=await call('diagnosticsRead',{runId:r.runId,viewerId,grantToken:grant.grantToken});out.textContent=JSON.stringify(detailed,null,2);out.hidden=false;msg.textContent='已讀取（不會自動更新）。關閉設定或切換演出時會清除。';setTimeout(()=>{out.textContent='';out.hidden=true;msg.textContent='授權已到期，內容已清除。';void call('diagnosticsRevoke',{runId:r.runId,viewerId,grantToken:grant.grantToken}).catch(()=>{});},Math.max(1000,(grant.expiresAt??Date.now()+600000)-Date.now()));}catch(error){msg.textContent=friendly(error);}finally{read.disabled=false;}}},'讀取詳細診斷');
      const cognition=h('div',{class:'sc-stack'}),message=h('p',{class:'sc-inline-status',role:'status'});
      const lookup=async(characterId)=>{
        if(!consent.checked){message.textContent='請先勾選授權。';return null;}
        const viewerId=s.viewerId??'settings-'+uuid();let access;
        try{
          const grant=await call('diagnosticsGrant',{runId:r.runId,viewerId,acknowledgement:'show-private-character-context-for-this-run'});
          access={runId:r.runId,viewerId,grantToken:grant.grantToken};
          if(!live(token))return null;
          const value=await call('diagnosticsRead',{...access,view:'character-cognition',...(characterId?{characterId}:{})});
          return live(token)?value:null;
        }catch(error){if(live(token))message.textContent=friendly(error);return null;}
        finally{if(access)await call('diagnosticsRevoke',access).catch(()=>{});}
      };
      const openCognition=h('button',{type:'button',class:'ghost small',onclick:async()=>{
        openCognition.disabled=true;cognition.replaceChildren();message.textContent='';
        try{
          const list=await lookup();if(!list||!live(token))return;
          if(!list.actors.length){message.textContent='這場演出沒有角色可查看。';return;}
          const pick=h('select',{'aria-label':'查看角色'},...list.actors.map(a=>h('option',{value:a.id},a.name)));
          const content=h('div',{class:'sc-stack'});let displayGeneration=0;
          const show=h('button',{type:'button',class:'ghost small',onclick:async()=>{
            const id=pick.value,generation=++displayGeneration;show.disabled=true;content.replaceChildren();message.textContent='';
            try{
              const v=await lookup(id);if(!v||!live(token)||id!==pick.value)return;
              const x=v.currentCognition;
              const block=(name,value)=>h('div',{class:'sc-stack'},h('strong',null,name),h('p',null,value||'未設定'));
              const series=(name,rows)=>h('div',{class:'sc-stack'},h('strong',null,name),
                ...(rows?.length?rows.map(item=>h('p',null,(item.label??item.key)+'：'+item.text)): [h('p',null,'沒有目前條目')]));
              content.append(block('我是誰',v.selfDescription),series('人際認知',x?.social),series('世界認知',x?.world),
                block('持續意圖',x?.intentions));
              if(v.lastMaintenance){const src=v.lastMaintenance.source;content.append(h('details',null,
                h('summary',null,'最近一次結章修訂'),
                h('p',null,'正式來源：第 '+src.startTurn+' 至 '+src.endTurn+' 輪'),
                h('pre',{class:'sc-pre'},JSON.stringify(v.lastMaintenance.delta??{},null,2))));}
              else content.append(h('p',{class:'sc-muted'},'目前為初始設定，尚無已提交的角色結章修訂。'));
              setTimeout(()=>{if(generation===displayGeneration)content.replaceChildren();},Math.max(1000,v.diagnostics.expiresAt-Date.now()));
            }finally{show.disabled=false;}
          }},'讀取所選角色');
          pick.addEventListener('change',()=>content.replaceChildren());
          cognition.append(h('p',{class:'sc-muted'},list.enabled?'僅供幕後檢視，不等於角色或玩家知情。':'這是舊版演出，未啟用當前認知；仍可查看原有自我描述。'),
            h('div',{class:'sc-stack'},pick,show),content);
        }finally{openCognition.disabled=false;}
      }},'查看人物與認知');
      const pub=h('button',{type:'button',class:'ghost small',onclick:async()=>{try{const v=await call('inspect',{runId:r.runId});pubOut.textContent=JSON.stringify(v,null,2);pubOut.hidden=false;}catch(error){pubMsg.textContent=friendly(error);}}},'顯示公開診斷資料'),pubOut=h('pre',{class:'sc-pre',hidden:true}),pubMsg=h('p',{class:'sc-inline-status'});
      priv.append(row('公開診斷資料',h('div',{class:'sc-stack'},pub,pubMsg),{hint:'只含已公開的投影；restricted 表示內容受限，不是沒有記錄。'}),pubOut,
        row('詳細診斷（含角色秘密）',h('div',{class:'sc-stack'},h('label',{class:'sc-check'},consent,' 我允許在這台電腦查看此演出的角色私密上下文'),read,openCognition),{hint:'授權限這場演出、最長 10 分鐘，不會寫入一般診斷、分享或匯出。'}),msg,out,message,cognition);}
    else priv.append(h('p',{class:'sc-muted'},'開啟一場演出後，可以查看公開與詳細診斷。'));
    parts.push(group('診斷資料（開發者）',priv));
    body.append(...parts);
    void (async()=>{try{const snap=r?await call('agentModels',{runId:r.runId}):await call('agentModelDefaults',{});if(!live(token))return;const t=h('table',{class:'sc-table'},h('thead',null,h('tr',null,h('th',null,'Agent'),h('th',null,'模型'),h('th',null,'Reasoning'),h('th',null,'來源'))),h('tbody',null,ROLES.map(([role,zh,en])=>{const e=snap.effective?.[role];return h('tr',null,h('th',{scope:'row'},zh+' ',h('small',null,en)),h('td',{class:'sc-mono'},e?`${e.provider} / ${e.model}`:'—'),h('td',null,e?(e.reasoningEffort??'供應商預設'):'—'),h('td',null,snap.sourceKeys?.[role]?scopeBadge(snap.sourceKeys[role]):'—'));})));fill(routes,h('div',{class:'sc-table-wrap'},t));}catch(error){fill(routes,failed(error));}})();
    return {};
  };

  // ---- 關於 ----------------------------------------------------------------
  BUILD.about=async body=>{
    body.append(
      group('操作須知',row('取消正在生成的一輪',h('span',null,'處理中時，輸入框的「送出」會變成「取消」。關閉分頁或視窗不會取消生成。'),{id:'cancel'}),
        row('一張卡綁定一個創作對話',h('span',null,'要改用另一張卡，請另開一個 DSH 對話。原始卡片來源保持唯讀。')),
        row('Card Studio',h('button',{type:'button',class:'ghost small',onclick:()=>void close(true).then(()=>actions.nav?.('studio'))},'回到創作'))),
      group('相容模式',row('使用舊版舞台',h('button',{type:'button',class:'ghost small',onclick:()=>void close(true).then(()=>actions.useLegacy?.())},'切換到舊版舞台'),{id:'legacy',hint:'舊版舞台讀寫同一份資料，只是不同的介面。之後可在舊版畫面切回新版。'})),
      group('版本與授權',row('原碼與授權',h('span',null,'AGPL-3.0-only・https://github.com/zeola0187/scean')),row('資料位置',h('span',null,'SCEAN 插件獨立資料目錄；不會寫入卡片或瀏覽器'))));
    return {};
  };

  // ---- search --------------------------------------------------------------
  const results=h('div',{class:'sc-results',hidden:true,role:'listbox','aria-label':'搜尋結果'});
  layer.querySelector('.sc-search-wrap').append(results);
  search.addEventListener('input',()=>{
    const q=search.value.trim().toLowerCase();results.replaceChildren();if(!q){results.hidden=true;return;}
    const hits=[...ANCHORS.filter(([sec,id,label,terms])=>(label+' '+terms).toLowerCase().includes(q)).map(([sec,id,label])=>({sec,id,label})),...SECTIONS.filter(s=>(s.title+' '+s.terms).toLowerCase().includes(q)).map(s=>({sec:s.key,id:null,label:s.title}))].slice(0,10);
    if(!hits.length)results.append(h('p',{class:'sc-muted'},'找不到符合的設定'));
    for(const hit of hits)results.append(h('button',{type:'button',role:'option',class:'sc-result',onclick:()=>{search.value='';results.hidden=true;void go(hit.sec,hit.id);}},h('span',null,hit.label),h('small',null,SECTIONS.find(s=>s.key===hit.sec).title)));
    results.hidden=false;
  });
  search.addEventListener('keydown',e=>{if(e.key==='Enter'){results.querySelector('.sc-result')?.click();}if(e.key==='Escape'){search.value='';results.hidden=true;e.stopPropagation();}});

  // ---- open/close ----------------------------------------------------------
  layer.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing&&guard.hidden){e.preventDefault();e.stopPropagation();void requestClose();}});
  store.subscribe(()=>{if(!openState)return;const label=runLabel();context.textContent=label?'目前演出：'+label:'沒有開啟的演出';back.textContent=store.get().screen==='reader'?'‹ 返回遊玩':'‹ 返回書架';});
  async function requestClose(){if(!(await askLeave()))return false;return close(true);}
  async function close(force=false){if(!force&&!(await askLeave()))return false;openState=false;readSerial++;layer.hidden=true;document.body.classList.remove('has-settings');main.replaceChildren();section=null;if(origin!==null){const y=origin;origin=null;requestAnimationFrame(()=>window.scrollTo(0,y));}lastFocus?.focus?.({preventScroll:true});return true;}
  async function open(key='agents',anchor){
    if(!openState){lastFocus=document.activeElement;origin=window.scrollY;openState=true;layer.hidden=false;document.body.classList.add('has-settings');store.get().sheet&&actions.closeSheet();}
    const label=runLabel();context.textContent=label?'目前演出：'+label:'沒有開啟的演出';back.textContent=store.get().screen==='reader'?'‹ 返回遊玩':'‹ 返回書架';
    if(matchMedia('(max-width: 759px)').matches&&!anchor&&key==='home'){layer.dataset.view='nav';current=null;renderNav();main.replaceChildren();return;}
    current=null;await go(key==='home'?'agents':key,anchor);if(!anchor)requestAnimationFrame(()=>main.focus({preventScroll:true}));
  }
  return {open,close:requestClose,isOpen:()=>openState};
}
