import {SCOPED_WORK_DEFAULTS,DEFAULT_ARCHITECT_POLICY,MODEL_OUTPUT_MODES,MODEL_OUTPUT_WORK_KINDS,resolveWorkOutputMode,MODEL_ROLES,MODEL_ROLE_INHERITANCE,MODEL_STAGE_ROLES,MODEL_STAGES,modelSelection,readModelSettings,saveModelSettings,captureRoutePin} from '../core/model-routing.mjs';
import {SceanError,clone} from '../core/contracts.mjs';
import {STRUCTURED_WORK_KINDS} from '../core/work-output-contract.mjs';
const fail=code=>{throw new SceanError(code);};
// Capability is per request and per DSH endpoint; this list only describes
// whether Stage V1 has a structured final-output contract for this work.
const generationKinds=new Set(STRUCTURED_WORK_KINDS);
const label=v=>typeof v==='string'?v.slice(0,160):'';
export class AgentModelRouting {
  constructor({llm,agentDefaultModel,store,config={},chapterSelection}){Object.assign(this,{llm,agentDefaultModel,store,config,chapterSelection});this.epoch=0;this.workDefaults={};for(const [kind,entry] of Object.entries(config.workDefaults??{})){if(!Object.hasOwn(SCOPED_WORK_DEFAULTS,kind)||!entry||Object.keys(entry).some(k=>k!=='model'&&k!=='mode')||!MODEL_OUTPUT_MODES.includes(entry.mode))fail('INVALID_MODEL_WORK_DEFAULT');this.workDefaults[kind]={model:modelSelection(entry.model),mode:entry.mode};}}
  async catalog(){
    if(!this.llm?.listProviders||!this.llm?.listModels)fail('MODEL_CATALOG_UNAVAILABLE');
    const providers=this.llm.listProviders();if(!Array.isArray(providers)||providers.length>128)fail('INVALID_CATALOG');
    return {roles:[...MODEL_ROLES],providers:await Promise.all(providers.map(async p=>{
      const value={id:label(p.id),name:label(p.name),models:[],status:'ready'};
      try{const rows=await this.llm.listModels(p.id);if(!Array.isArray(rows)||rows.length>4096||new Set(rows.map(m=>m.id)).size!==rows.length)fail('INVALID_CATALOG');value.models=rows.map(m=>{modelSelection({provider:p.id,model:m.id});return {id:m.id,name:label(m.name)};});if(!rows.length)value.status='empty';}
      catch(e){value.status='unavailable';value.code=['NO_ADAPTER','MISSING_CREDENTIAL','INVALID_CREDENTIAL','INVALID_CATALOG'].includes(e.code)?e.code:'MODEL_CATALOG_UNAVAILABLE';}return value;
    }))};
  }
  async efforts(provider,model,signal){
    const info=await this.llm.resolveModelInfo(provider,model,signal);
    return (info.reasoning?.efforts??[]).map(e=>e.id).filter(id=>typeof id==='string'&&id.length<=64);
  }
  async validate(selection,signal){
    signal?.throwIfAborted();selection=modelSelection(selection);
    if(!this.llm.listProviders().some(p=>p.id===selection.provider))fail('NO_ADAPTER');
    const models=await this.llm.listModels(selection.provider);signal?.throwIfAborted();
    if(!models.some(m=>m.id===selection.model))fail('UNKNOWN_MODEL');
    const info=await this.llm.resolveModelInfo(selection.provider,selection.model,signal);
    if(selection.reasoningEffort!==undefined&&selection.reasoningEffort!=='provider_default'&&!info.reasoning?.efforts?.some(e=>e.id===selection.reasoningEffort))fail('UNSUPPORTED_REASONING_EFFORT');
    return info;
  }
  async status(scope='@global'){
    const settings=await readModelSettings(this.store,scope),global=scope==='@global'?settings:await readModelSettings(this.store,'@global');
    const rerank=await this.chapterSelection?.()??{mode:'legacy',revision:0};
    let plan;try{plan=await this.plan(scope==='@global'?null:await this.store.read(scope));}catch{}const effectivePin=plan??{outputModes:{...global.outputModes,...settings.outputModes}};
    const effectiveOutputModes=Object.fromEntries(MODEL_OUTPUT_WORK_KINDS.map(kind=>[kind,resolveWorkOutputMode(effectivePin,kind)]));
    const outputModeSources=Object.fromEntries(MODEL_OUTPUT_WORK_KINDS.map(kind=>[kind,kind==='writer'?'default':scope!=='@global'&&settings.outputModes?.[kind]?'run':global.outputModes?.[kind]||effectivePin.outputModes?.[kind]?'global':'default']));
    const outputModeOptions=Object.fromEntries(MODEL_OUTPUT_WORK_KINDS.map(kind=>[kind,generationKinds.has(kind)?[...MODEL_OUTPUT_MODES]:['prompt_only']]));
    const result={settings,global,outputModeOptions,outputModeKinds:[...MODEL_OUTPUT_WORK_KINDS],effectiveOutputModes,outputModeSources,architectPolicy:{...DEFAULT_ARCHITECT_POLICY,...global.architectPolicy,...settings.architectPolicy},rerank:{mode:rerank.mode,revision:rerank.revision??0,...rerank.mode==='dsh_model'?{provider:rerank.provider,model:rerank.model}:{}},dshSelection:null};
    try{result.dshSelection=modelSelection(await this.agentDefaultModel.currentSelection());}catch{}
    try{if(!plan)fail('MODEL_PLAN_UNAVAILABLE');result.workDefaults=clone(this.workDefaults);result.effectiveWorkRoutes=Object.fromEntries(Object.entries(SCOPED_WORK_DEFAULTS).map(([kind,stage])=>[kind,plan.workRoutes?.[kind]??plan.routes[stage]]));result.effective={};result.sources={};result.sourceKeys={};for(const role of MODEL_ROLES){const stage=Object.keys(MODEL_STAGE_ROLES).find(s=>MODEL_STAGE_ROLES[s]===role),route=plan.routes[stage];if(!route)continue;result.effective[role]=route.requested;result.sourceKeys[role]=route.selectionSource;result.sources[role]=({run_agent:'本局職責',run_stage:'本局既有階段',run:'本局既有共用',global_agent:'全域職責',global_work:'全域工作預設',plugin_stage:'Host 階段設定',plugin:'Host 設定',dsh_current_selection:'DSH 目前選擇',inherit_director:'繼承導演 Director',inherit_stat:'繼承狀態 Stat',inherit_character:'繼承角色 Character'})[route.selectionSource];}}catch{result.previewUnavailable=true;}
    return result;
  }
  async save(request){return saveModelSettings(this.store,request,(s,signal)=>this.validate(s,signal));}
  captureRoutes({run,requestId,kind='turn',inputHash=null,signal,expectedHash=null,lockHeld=false,requiredStage}){
    return captureRoutePin(this.store,{run,requestId,kind,inputHash,signal,expectedHash,lockHeld,requiredStage},()=>this.plan(run));
  }
  async plan(run){
      const global=await readModelSettings(this.store,'@global'),local=run?await readModelSettings(this.store,run.runId):{revision:0,roles:{}};
      let current=null,readCurrent=false;const dsh=async()=>{if(!readCurrent){readCurrent=true;try{current=modelSelection(await this.agentDefaultModel.currentSelection());}catch{}}return current;};
      const routes={}, effortCatalog=new Map();
      const defaults=async selection=>{
        if(!selection)return null;
        const requested={...selection};
        if(requested.reasoningEffort==='provider_default')delete requested.reasoningEffort;
        else if(requested.reasoningEffort===undefined&&/^(?:[^/]+\/)*gemini(?:[-_.]|$)/i.test(requested.model)){
          const key=JSON.stringify([requested.provider,requested.model]);
          if(!effortCatalog.has(key))effortCatalog.set(key,this.efforts(requested.provider,requested.model).catch(()=>[]));
          if((await effortCatalog.get(key)).includes('low'))requested.reasoningEffort='low';
        }
        return requested;
      };
      for(const stage of MODEL_STAGES){let role=MODEL_STAGE_ROLES[stage];const inherited=MODEL_ROLE_INHERITANCE[role]&&!local.roles[role]&&!global.roles[role];if(role==='architect'&&inherited&&!run?.stageModelSelections?.architect&&!this.config.stageModelSelections?.architect){
          routes.architect=routes.director?{requested:{...routes.director.requested},selectionSource:'inherit_director'}:null;
          continue;
        }
        if(inherited&&role!=='architect')role=MODEL_ROLE_INHERITANCE[role];
        const candidates=[[local.roles[role],'run_agent'],[run?.stageModelSelections?.[stage],'run_stage'],[run?.modelSelection,'run'],[global.roles[role],'global_agent'],[this.config.stageModelSelections?.[stage],'plugin_stage'],[this.config.modelSelection,'plugin']];
        const chosen=candidates.find(([v])=>v!=null);
        const selection=chosen?modelSelection(chosen[0]):await dsh();
        const requested=await defaults(selection);
        routes[stage]=requested?{requested,selectionSource:inherited&&role!=='architect'?'inherit_'+role:chosen?.[1]??'dsh_current_selection'}:null;
      }
      const rerank=await this.chapterSelection?.()??{mode:'legacy',revision:0};
      if(rerank.revision>0){
        if(rerank.mode==='dsh_current'){const requested=await defaults(await dsh());routes.chapter_rerank=requested?{requested,selectionSource:'global_chapter_dsh_current'}:null;}
        else if(rerank.mode==='dsh_model')routes.chapter_rerank={requested:await defaults(modelSelection({provider:rerank.provider,model:rerank.model})),selectionSource:'global_chapter_dsh_model'};
        else routes.chapter_rerank=null;
      }
      const outputModes={...global.outputModes,...local.outputModes},workRoutes={};
      for(const [kind,entry] of Object.entries(this.workDefaults)){
        const stage=SCOPED_WORK_DEFAULTS[kind],role=MODEL_STAGE_ROLES[stage];
        const scopedOverride=local.roles[role]||run?.stageModelSelections?.[stage]||run?.modelSelection;
        const approved=await defaults(entry.model);
        if(!scopedOverride){const target={requested:approved,selectionSource:'global_work'};if(kind===stage)routes[stage]=target;else workRoutes[kind]=target;}
        const route=workRoutes[kind]??routes[stage];const aligned=route?.requested.provider===approved.provider&&route.requested.model===approved.model&&route.requested.reasoningEffort===approved.reasoningEffort;
        if(aligned&&outputModes[kind]===undefined)outputModes[kind]=entry.mode;
      }
      return {globalRevision:global.revision,runRevision:local.revision,...(Object.keys(outputModes).length?{outputModes}:{}),architectPolicy:{...DEFAULT_ARCHITECT_POLICY,...global.architectPolicy,...local.architectPolicy},routes:clone(routes),...(Object.keys(workRoutes).length?{workRoutes:clone(workRoutes)}:{}),rerank:{mode:rerank.mode,revision:rerank.revision??0}};
  }
}
