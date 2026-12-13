import {PerformanceReceipts,engineMetrics,readerMetrics} from './performance-receipts.mjs';
import {assertFormalReadiness} from '../authoring/formal-readiness.mjs';
import { readRunWritingMethod, saveRunWritingMethod, writingMethodLibraryView, saveWritingMethod } from '../core/writing-method.mjs';
import {WorldRoutineHost} from './world-routine-host.mjs';
import {writingStyleLibraryView,styleSelectionAvailability,importWritingStylePack} from '../core/writing-style-library.mjs';
import {writingModeAvailability} from '../core/writing-mode.mjs';
import {playerName,bindPlayerIdentity} from '../core/player-identity.mjs';
import {headOf} from '../core/history.mjs';
import {VERSION} from './version.mjs';
import {normalizeStudioHandoffSnapshot} from './studio-handoff.mjs';
import {validateInitialTemporal} from '../core/state-operations.mjs';
import {materializeInitialState} from '../core/state-blueprint.mjs';
import {OpeningSelections,savedOpenings} from './opening-selection.mjs';
import {snapshotCardScope,sameCardScope,sameCardContext} from './card-scope.mjs';
import {updateSummary,closeChapter,recoverNarrative,narrativeView,selectNarrative,invalidateNarrative} from '../core/narrative.mjs';
import {updateChapterSettings,chapterEligibility,autoChapter,backfillChapterSummary,chapterSummaryView,legacyChapterEligibility,validateChapterSettings,systemNewRunChapterDefaults} from '../core/chapter-summary.mjs';
import {beginSettlement,executeSettlement,recoverSettlement,settlementBlocks,settlementStatus} from '../core/chapter-settlement.mjs';
import {chapterContextSources} from '../core/chapter-recall.mjs';
import {chapterCapacity} from '../core/context-capacity-diagnostics.mjs';
import {searchHistory,readHistory,pageHistory} from '../core/history-recall.mjs';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {mkdir,readFile,rename,open,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {safeFailure} from '../core/engine.mjs';
import {safeId,hash} from '../core/contracts.mjs';
import {AgentDiagnostics} from './agent-diagnostics.mjs';
import {publicInspection,publicSnapshot,publicTurnResult,publicRunView} from '../core/inspection.mjs';
import {playerHistoryForView} from '../core/memory-policy.mjs';
import {encodeRunBundle,validateRunBundle,runSaveCapacity} from '../core/save-bundle.mjs';
import {worldFeed,markFeedSeen,readFeedCursor} from './world-feed.mjs';
import {playerNotes,addPlayerNote,deletePlayerNote} from './player-notes.mjs';
import {playerPins,addPlayerPin,removePlayerPin} from './player-pins.mjs';
import {HostJobs,JOB_OWNER} from './job-host.mjs';
import {HostNotifications} from './notification-host.mjs';
import {FRONTEND_PROFILE} from '../core/frontend.mjs';
import {CHAPTER_SETTINGS_ACTIONS} from './chapter-settings.mjs';
import {generatePlayerIdeas,generatePlayerCommission,parsePlayerIdeas} from '../core/player-ideas.mjs';
import {compassAction} from '../core/plot-compass.mjs';
import {playerWorldbook,playerRecap} from '../core/player-readers.mjs';
import {PlayerReaders,OPERATOR_READ_ACTIONS,requireReaderAuthority} from './reader-host.mjs';
import {PresentationHost} from './presentation-host.mjs';
import {changeRunLifecycle,lifecycleView} from '../core/run-lifecycle.mjs';
import {ScriptStore,scriptSummary} from '../core/script-store.mjs';
import {payloadFromSnapshot,snapshotFromPayload,validatePortableScript} from '../core/portable-script.mjs';
import {storyClockLabel} from '../core/story-clock.mjs';
import {StageIllustrations} from './illustration-host.mjs';
function validChapterDefaults(row){
  if(!row||row.schemaVersion!==1||!Number.isSafeInteger(row.revision)||row.revision<0||Object.keys(row).some(k=>!['schemaVersion','revision','settings','operationId','fingerprint'].includes(k)))fail('HOST_METADATA','章節摘要預設值格式不正確。');
  try{validateChapterSettings(row.settings);}catch{fail('HOST_METADATA','章節摘要預設值格式不正確。');}
  if(row.revision===0?(row.operationId!==undefined||row.fingerprint!==undefined):(!row.operationId||row.fingerprint!==hash({settings:row.settings,expectedRevision:row.revision-1,operationId:row.operationId})))fail('HOST_METADATA','章節摘要預設值格式不正確。');
}
const LIFECYCLE_ACTIONS=new Set(['runRecycleList','runLifecycleStatus','runTrash','runRestore']);
const RUN_MUTATIONS=new Set(['compassGenerate','compassAdopt','compassClear','compassBlind','playerNoteAdd','playerNoteDelete','playerPinAdd','playerPinRemove','worldFeedSeen','worldRoutinePulse','worldRoutineRetry','worldRoutineCancel','diaryRequest','inspirationSettingsSave','playerBind','draftSave','turn','rollback','regenerate','operationSubmit','summaryStart','chapterSettings','chapterSummarize','chapterAuto','chapterClose','chapterSettlementRetry','banList','writingModeSave','proseStyleSave','writingMethodSave','writingMethodLibrarySave','agentModelsSave','presentationApply','presentationRestore']);
const PLAYBACK_STATUSES=new Set(['available','unselected','source_missing','source_recycled','source_pending','session_archived','unavailable']);

function fail(code,message){throw Object.assign(new Error(message),{code});}
function equal(a,b){if(typeof a!=='string'||typeof b!=='string')return false;const left=Buffer.from(a),right=Buffer.from(b);return left.length===right.length&&timingSafeEqual(left,right);}
function plain(value){return JSON.parse(JSON.stringify(value));}
function runSource(run){const source=run.snapshot?.source;return {...(source?.script?{scriptId:source.script.scriptId,scriptHash:source.script.scriptHash,scriptSourceSessionId:source.script.sourceSessionId}:{}),...(source?.authoring?.sessionId?{sourceSessionId:source.authoring.sessionId}:{})};}
// Host drafts/progress are derived. Only an active canonical turn makes a
// receipt committed; C retirement receipts deliberately retain request IDs.
function requestOutcome(run,requestId){
  const receipt=run.receipts?.[requestId];
  if(!receipt)return {status:'not_committed'};
  if(receipt.status==='retired')return {status:'retired',commitId:receipt.commitId};
  const turn=run.turns?.find(t=>t.commitId===receipt.commitId&&t.requestId===requestId);
  return turn?{status:'committed',commitId:turn.commitId}:{status:'unknown'};
}
function terminalDraft(run,draft){
  const outcome=requestOutcome(run,draft.requestId);
  if(outcome.status==='not_committed')return null;
  if(outcome.status==='unknown')return {...plain(draft),status:'unknown',requestOutcome:outcome};
  return {runId:run.runId,input:'',requestId:null,status:outcome.status,...(outcome.status==='retired'?{retiredRequestId:draft.requestId}:{})};
}
// Share one bounded observation window across readers of a required chapter.
// Cancelling a read leaves the chapter owner and other readers independent.
async function waitForChapterOwner(owner, signal) {
  if (!owner.readerWindow) {
    owner.readerWindow = new Promise(resolve => {
      const finish = () => {
        if (owner.readerWindowClosed) return;
        owner.readerWindowClosed = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, 1750);
      timer.unref?.();
      owner.promise.then(finish, finish);
    });
  }
  if (!signal) return owner.readerWindow;
  signal.throwIfAborted();
  let onAbort;
  const cancelled = new Promise(resolve => { onAbort=resolve; signal.addEventListener('abort',onAbort,{once:true}); });
  try { await Promise.race([owner.readerWindow,cancelled]); }
  finally { signal.removeEventListener('abort',onAbort); }
  signal.throwIfAborted();
}

export class SceanHost {
  constructor({engine,root,now=()=>Date.now(),bindingTtlMs=86400000,summaryEnabled=false,chapterModelsEnabled=false,chapterRetrievalEnabled=false,chapterProviderSettings,chapterRuntimeFactory,modelRouting,dialogueTags,onChapterConfigurationChanged,maxConcurrentOperations=4,jobLedgerOptions={},notificationOptions={},worldRoutineAutomatic=true,worldRoutineTrace,characterWorkspaceLimits,chapterConcurrency=2,illustration,performanceEnvironment}) {
    this.routineRunIds=new Set();this.worldRoutine=new WorldRoutineHost(this,{automatic:worldRoutineAutomatic,onTrace:worldRoutineTrace});
    this.summaryEnabled=summaryEnabled===true;this.summaryRunning=new Map();
    this.chapterModelsEnabled=chapterModelsEnabled===true;this.chapterRunning=new Map();this.chapterAutoArmed=new Set();this.closing=false;
    this.writerSummaryArmed=new Set();this.automaticSummaryFailures=new Map();this.chapterSchedule=new Map();this.chapterDeferred=new Map();this.chapterScheduling=new Map();this.chapterAutoRetries=new Map();this.chapterDeferDelayMs=3000;this.chapterDeferMax=40;this.chapterAutoRetryLimit=2;this.chapterAutoRetryDelayMs=4000;
    this.chapterRetrievalEnabled=chapterModelsEnabled===true;this.chapterContextArmed=new Set();
    this.capacityWarnings=new Map();this.modelRouting=modelRouting;this.routingSaves=new Set();this.chapterProviderSettings=chapterProviderSettings;this.chapterRuntimeFactory=chapterRuntimeFactory;this.onChapterConfigurationChanged=onChapterConfigurationChanged;this.globalSettingsUpdating=false;this.globalSettingsRevision=null;
    this.illustration=illustration?new StageIllustrations({store:engine.store,now,...illustration}):null;
    this.engine=engine;this.dialogueTags=dialogueTags;this.root=root;this.now=now;this.bindingTtlMs=bindingTtlMs;this.openings=new OpeningSelections(this);this.scripts=new ScriptStore({root});this.scriptSaves=new Set();
    this.presentations=engine.store?.root?new PresentationHost({store:engine.store,now}):null;this.presentationSaves=new Set();this.ideaJobs=new Map();
    if(!Number.isSafeInteger(maxConcurrentOperations)||maxConcurrentOperations<1||maxConcurrentOperations>16)fail('HOST_CONCURRENCY','Use a Host concurrency limit between 1 and 16.');
    if(!Number.isInteger(chapterConcurrency)||chapterConcurrency<1||chapterConcurrency>3)fail('INVALID_CHAPTER_CONCURRENCY');
    this.chapterConcurrency=chapterConcurrency;
    this.characterWorkspaceLimits=characterWorkspaceLimits;
    this.maxConcurrentOperations=maxConcurrentOperations;this.auxRunning=new Map();this.jobs=new HostJobs(this,jobLedgerOptions);this.notifications=new HostNotifications(this,notificationOptions);
    this.agentDiagnostics=new AgentDiagnostics(this);this.diagnosticGrants=new Map();this.running=new Map();this.activeOperations=new Map();this.usedOperations=new Set();this.progressByRun=new Map();this.draftQueues=new Map();this.metadata={schemaVersion:1,runs:[],bindings:[],drafts:{}};this.writeQueue=Promise.resolve();
    this.playerReaders=new PlayerReaders(this);
    this.performanceReceipts=new PerformanceReceipts(root,{environment:performanceEnvironment});
    this.engine.recordPerformance=a=>this.performanceReceipts.add('engine',a,engineMetrics(a));
    this.readerPerformanceSeen=new Map();
  }
  async init(){
    await mkdir(this.root,{recursive:true});
    try{this.metadata=JSON.parse(await readFile(join(this.root,'host.json'),'utf8'));}
    catch(e){if(e.code!=='ENOENT')throw e;}
    if(this.metadata.schemaVersion!==1||!Array.isArray(this.metadata.runs)||!Array.isArray(this.metadata.bindings))fail('HOST_METADATA','Invalid SCEAN host metadata.');
    this.metadata.drafts??={};this.metadata.pageDrafts??={};
    for(const row of this.metadata.openingSelections??[])this.openings.rows.set(row.offerId,row);
    this.metadata.playerDefaults??={schemaVersion:1,revision:0,name:null};
    if(!Array.isArray(this.metadata.guideSeen))this.metadata.guideSeen=[];
    // New-Run chapter summary defaults (Host-wide). They seed only Runs created
    // after a save; existing Runs keep their own saved chapterSettings.
    this.metadata.chapterDefaults??={schemaVersion:1,revision:0,settings:systemNewRunChapterDefaults()};
    validChapterDefaults(this.metadata.chapterDefaults);
    const defaults=this.metadata.playerDefaults;if(defaults.schemaVersion!==1||!Number.isSafeInteger(defaults.revision)||defaults.revision<0||defaults.name!==null&&playerName(defaults.name)!==defaults.name)fail('PLAYER_SETTINGS_INVALID','主角預設設定格式不正確。');
    if(Object.keys(defaults).some(k=>!['schemaVersion','revision','name','operationId','fingerprint'].includes(k))||defaults.revision===0&&(defaults.operationId!==undefined||defaults.fingerprint!==undefined)||defaults.revision>0&&(!defaults.operationId||defaults.fingerprint!==hash({name:defaults.name,expectedRevision:defaults.revision-1,operationId:defaults.operationId})))fail('PLAYER_SETTINGS_INVALID','主角預設設定格式不正確。');
    // Canonical store is authoritative: restore runs after a crash between create and host-index publication.
    if(this.engine.store?.listRuns){
      this.metadata.runs=await this.engine.store.listRuns();
      for(const row of this.metadata.runs){
        try{
          await this.engine.store.withRunLock(row.runId,()=>this.engine.store.recoverAttempts(row.runId));
          await recoverNarrative(this.engine,row.runId);
          await recoverSettlement(this.engine.store,row.runId);
          const run=await this.engine.store.read(row.runId),draft=this.metadata.drafts[row.runId];if(run.worldRoutine)this.routineRunIds.add(row.runId);
          for(const [viewerId,pageDraft]of Object.entries(this.metadata.pageDrafts[row.runId]??{})){const terminal=terminalDraft(run,pageDraft);if(terminal)this.metadata.pageDrafts[row.runId][viewerId]=terminal;}
          if(draft?.requestId&&run.receipts?.[draft.requestId]?.inputHash===hash(draft.input)){
            const terminal=terminalDraft(run,draft);
            if(terminal?.status==='committed')delete this.metadata.drafts[row.runId];
            else if(terminal)this.metadata.drafts[row.runId]=terminal;
          }
        }catch(error){if(error.code!=='RUN_BUSY')throw error;}
      }
      await this.persist();
    }
    await this.jobs.init();await this.notifications.init();await this.worldRoutine.init();
    for(const row of this.metadata.runs){
      const run=await this.ensureRequiredChapterSettlement(row.runId);
      if(run.chapterSettlement?.active?.status==='pending')this.scheduleChapterAfterTurn(row.runId,headOf(run));
    }
    if(this.chapterProviderSettings){
      try{this.applyChapterProviderConfiguration(await this.chapterProviderSettings.status({transport:false}),false);}
      catch{this.chapterModelsEnabled=false;this.chapterRetrievalEnabled=false;this.engine.chapterRecall=undefined;this.globalSettingsRevision=null;}
    }
    return this;
  }
  async persist(){
    this.metadata.openingSelections=[...this.openings.rows.values()].map(({promise,...row})=>row.result&&row.requestId?{...row,snapshot:{cardId:row.snapshot.cardId,revision:row.snapshot.revision,hash:row.snapshot.hash,source:{card:{sha256:row.snapshot.source?.card?.sha256}}},options:[],initialState:undefined}:row);
    const content=JSON.stringify(this.metadata,null,2);
    const op=this.writeQueue.catch(()=>{}).then(async()=>{
      const temp=join(this.root,`host.${randomUUID()}.tmp`);
      const handle=await open(temp,'wx',0o600);
      try{await handle.writeFile(content,'utf8');await handle.sync();}finally{await handle.close();}
      await rename(temp,join(this.root,'host.json'));
      let dir;try{dir=await open(this.root,'r');await dir.sync();}catch(error){if(!['EPERM','EISDIR','EINVAL','EACCES','ENOTSUP','EBADF'].includes(error.code))throw error;}finally{await dir?.close();}
    });this.writeQueue=op;await op;
  }
  capabilities(){return {schemaVersion:1,plugin:'@local/dsh-scean',version:VERSION,hotReload:false,cardFrontend:{apiMajor:1,profiles:[FRONTEND_PROFILE],cardScripts:false,worldActions:false,derivedDisplays:false,presentationOverrides:true,presentationPersistence:'same_host'},independentRunLifecycle:true,independentScripts:true,hostOwnedOperations:true,operationJournalVersion:1,notificationVersion:1,maxConcurrentOperations:this.maxConcurrentOperations,pageDrafts:true,playerIdentity:{schemaVersion:1,saveBundleVersion:7,macro:'{{user}}',frontendMacros:false},writingModes:{default:'single_writer',choices:['single_writer'],legacyCompatibility:['current','materials'],loading:'host_whitelist_stage_delivery',version:1,modelStagesAdded:0,newStageNames:['writer','writer_repair'],ordinaryNoToolsCalls:{legacy:4,single_writer:3},workflows:{current:['director','draft','prose','post_stat'],materials:['director','draft','prose','post_stat'],single_writer:['director','writer','validation','post_stat']},supplementalLookup:false},inspectionReadOnly:true,traceCoverage:'public_projection_with_authorized_private_diagnostics',availability:['not_recorded','not_called','accepted','running','pending','failed','cancelled','committed','completed','interrupted','unknown']};}
  mutationBusy(runId,job){return this.running.has(runId)||this.summaryRunning.has(runId)||this.chapterRunning.has(runId)||this.auxRunning.has(runId)||this.jobs.active.has(runId)&&this.jobs.active.get(runId)!==job;}
  assertMutationAvailable(runId,job){
    if(this.closing)fail('HOST_CLOSING','Host is closing.');
    if(this.globalSettingsUpdating)fail('CHAPTER_SETTINGS_BUSY','全域設定正在保存，請稍後再送出故事。');
    if(this.mutationBusy(runId,job))fail('RUN_BUSY','A canonical Run operation is active.');
    const active=new Set([...this.running.keys(),...this.summaryRunning.keys(),...this.chapterRunning.keys(),...this.auxRunning.keys(),...this.jobs.active.keys()]);
    if(!active.has(runId)&&active.size>=this.maxConcurrentOperations)fail('HOST_BUSY','The Host operation limit has been reached.');
  }
  async auxiliaryMutation(request,work){
    this.requireRun(request.runId);this.assertMutationAvailable(request.runId,request[JOB_OWNER]);const owner={};this.auxRunning.set(request.runId,owner);
    try{return await work();}finally{if(this.auxRunning.get(request.runId)===owner)this.auxRunning.delete(request.runId);}
  }
  applyChapterProviderConfiguration(status,disarm=true){
    const flags=status.settings.flags;
    this.chapterModelsEnabled=flags.chapterModelsEnabled;this.chapterRetrievalEnabled=flags.chapterModelsEnabled;
    if(this.chapterRuntimeFactory)this.engine.chapterRecall=this.chapterRuntimeFactory(status);
    this.globalSettingsRevision=status.revision;
    if(disarm){this.chapterAutoArmed.clear();this.chapterContextArmed.clear();this.writerSummaryArmed.clear();}
  }
  async chapterProviderAction(request,signal,authority){
    if(!authority.principal||authority.allowGlobalSettings!==true)fail('CHAPTER_SETTINGS_DENIED','只有已驗證的舞臺操作者可讀寫全域設定。');
    if(!this.chapterProviderSettings)fail('CHAPTER_SETTINGS_STORAGE_UNAVAILABLE','此 Host 未提供安全憑證儲存，不能保存金鑰。');
    if(request.action==='chapterProviderSettings'){
      const saved=await this.chapterProviderSettings.status(),idle=!this.globalSettingsUpdating&&!this.running.size&&!this.summaryRunning.size&&!this.chapterRunning.size&&!this.auxRunning.size&&!this.jobs.active.size;
      if(!saved.saveOutcomeUncertain&&idle&&saved.revision!==this.globalSettingsRevision){this.applyChapterProviderConfiguration(saved);try{await this.onChapterConfigurationChanged?.(saved);}catch{}}
      return {...saved,appliedRevision:this.globalSettingsRevision,runtimeApplied:!saved.saveOutcomeUncertain&&this.globalSettingsRevision===saved.revision};
    }
    if(this.closing)fail('HOST_CLOSING','Host 正在關閉。');
    if(this.globalSettingsUpdating||this.running.size||this.summaryRunning.size||this.chapterRunning.size||this.auxRunning.size||this.jobs.active.size)fail('CHAPTER_SETTINGS_BUSY','故事或模型工作進行中，請完成或取消後再保存全域設定。');
    this.globalSettingsUpdating=true;
    try{
      const result=await this.chapterProviderSettings.save(request,signal,{clear:request.action==='chapterProviderClear'});
      this.applyChapterProviderConfiguration(result);
      let runtimeStatus='updated';try{await this.onChapterConfigurationChanged?.(result);}catch{runtimeStatus='not_recorded';}
      return {...result,appliedRevision:this.globalSettingsRevision,runtimeApplied:true,runtimeStatus,chapterRunsArmed:0};
    }catch(error){
      if(error.code==='CHAPTER_SETTINGS_SAVE_UNKNOWN'){this.chapterModelsEnabled=false;this.chapterRetrievalEnabled=false;this.engine.chapterRecall=undefined;this.globalSettingsRevision=null;this.chapterAutoArmed.clear();this.chapterContextArmed.clear();this.writerSummaryArmed.clear();try{await this.onChapterConfigurationChanged?.({saveOutcomeUncertain:true});}catch{}}
      throw error;
    }finally{this.globalSettingsUpdating=false;}
  }
  requireModelAuthority(authority){if(!authority.principal||authority.allowGlobalSettings!==true)fail('MODEL_SETTINGS_DENIED','模型設定只供已驗證的舞臺操作者使用。');}
  async saveAgentModels(request,signal){
    if(this.closing)fail('HOST_CLOSING');
    const work=this.modelRouting.save({scope:request.scope,roles:request.roles,settlementMode:request.settlementMode,architectPolicy:request.architectPolicy,outputModes:request.outputModes,expectedRevision:request.expectedRevision,operationId:request.operationId,signal});this.routingSaves.add(work);
    try{await work;return await this.modelRouting.status(request.scope);}finally{this.routingSaves.delete(work);}
  }
  async chapterDefaultsAction(request,signal,authority){
    if(!authority.principal||authority.allowGlobalSettings!==true)fail('CHAPTER_DEFAULTS_DENIED','只有已驗證的舞臺操作者可設定新演出的章節摘要預設值。');
    const current=this.metadata.chapterDefaults;
    if(request.action==='chapterDefaults')return {...plain(current),system:systemNewRunChapterDefaults()};
    if(this.closing)fail('HOST_CLOSING','Host 正在關閉。');
    safeId(request.operationId);
    let settings;try{settings=validateChapterSettings(request.settings);}catch{fail('INVALID_CHAPTER_SETTINGS','章節摘要預設值格式不正確：門檻 4,000–100,000、保留回合 0–50、詳細程度 精簡／自動／精確。');}
    const fingerprint=hash({settings,expectedRevision:request.expectedRevision,operationId:request.operationId});
    if(current.operationId===request.operationId){if(current.fingerprint!==fingerprint)fail('IDEMPOTENCY_CONFLICT','請保留原設定重試。');return {...plain(current),system:systemNewRunChapterDefaults()};}
    if(this.chapterDefaultsBusy)fail('CHAPTER_DEFAULTS_BUSY','章節摘要預設值正在保存。');
    if(request.expectedRevision!==current.revision)fail('VERSION_CONFLICT','新演出預設值已在其他地方更新，請重新讀取。');
    signal?.throwIfAborted();this.chapterDefaultsBusy=true;
    const next={schemaVersion:1,revision:current.revision+1,settings,operationId:request.operationId,fingerprint};
    this.metadata.chapterDefaults=next;
    try{await this.persist();return {...plain(next),system:systemNewRunChapterDefaults()};}
    catch(error){let actual;try{actual=JSON.parse(await readFile(join(this.root,'host.json'),'utf8')).chapterDefaults;}catch{}
      if(actual?.fingerprint===fingerprint)return {...plain(next),system:systemNewRunChapterDefaults()};
      this.metadata.chapterDefaults=current;throw error;
    }finally{this.chapterDefaultsBusy=false;}
  }
  async playerDefaultsAction(request,signal,authority){
    if(!authority.principal||authority.allowGlobalSettings!==true)fail('PLAYER_SETTINGS_DENIED','只有已驗證的舞臺操作者可設定預設主角名稱。');
    const current=this.metadata.playerDefaults;
    if(request.action==='playerDefaults')return plain(current);
    if(this.closing)fail('HOST_CLOSING','Host 正在關閉。');
    const name=request.name===null?null:playerName(request.name);safeId(request.operationId);
    const fingerprint=hash({name,expectedRevision:request.expectedRevision,operationId:request.operationId});
    if(current.operationId===request.operationId){if(current.fingerprint!==fingerprint)fail('IDEMPOTENCY_CONFLICT','請保留原設定重試。');return plain(current);}
    if(this.playerDefaultsBusy)fail('PLAYER_SETTINGS_BUSY','主角設定正在保存。');
    if(request.expectedRevision!==current.revision)fail('VERSION_CONFLICT','主角預設已更新，請重新讀取。');
    signal?.throwIfAborted();this.playerDefaultsBusy=true;
    const next={schemaVersion:1,revision:current.revision+1,name,operationId:request.operationId,fingerprint};
    this.metadata.playerDefaults=next;
    try{await this.persist();return plain(next);}
    catch(error){let actual;try{actual=JSON.parse(await readFile(join(this.root,'host.json'),'utf8')).playerDefaults;}catch{}
      if(actual?.fingerprint===fingerprint)return plain(next);
      this.metadata.playerDefaults=current;throw error;
    }finally{this.playerDefaultsBusy=false;}
  }
  captureNewRunChapterDefaults(){
    const current=this.metadata.chapterDefaults;
    return plain({revision:current?.revision??0,settings:current?.settings??systemNewRunChapterDefaults()});
  }
  async createRun({snapshot,initialState,runId,openingId,modelSelection,stageModelSelections,playerName}={},chapterDefaults=this.captureNewRunChapterDefaults()){
    if(!snapshot||snapshot.schemaVersion!==1)fail('SNAPSHOT','A saved schemaVersion 1 snapshot is required.');
    const run=await this.engine.createRun({snapshot:plain(snapshot),chapterAutoEnabled:chapterDefaults.settings.autoEnabled,chapterDefaults,initialState:initialState??{world:{},characters:{}},...(runId?{runId}:{}),...(openingId!==undefined?{openingId}:{}),...(modelSelection!==undefined?{modelSelection}:{}),...(stageModelSelections!==undefined?{stageModelSelections}:{}),...(playerName!==undefined?{playerName}:{})});
    const id=run.runId??run.id;
    if(!id)fail('CORE_CONTRACT','Core did not return a run identity.');
    if(!this.metadata.runs.some(r=>r.runId===id))this.metadata.runs.push({runId:id,cardId:snapshot.cardId,revision:snapshot.revision,createdAt:new Date(this.now()).toISOString()});
    await this.persist();if(run.worldRoutine){this.routineRunIds.add(id);this.worldRoutine.schedule(id);}return {runId:id,snapshot:publicSnapshot(run.snapshot),run:publicInspection(run)};
  }
  listRuns(){return plain(this.metadata.runs);}
  async refreshRuns(){if(this.engine.store?.listRuns)this.metadata.runs=await this.engine.store.listRuns();return this.listRuns();}
  // R2 works shelf. Card Studio passes only the card ids it already binds to its
  // own conversations; each run and script is re-checked against its saved
  // snapshot's card scope (the same rule scopedRuns uses). Returns summaries
  // only: titles, counts, times and the last committed lines a reader already
  // saw — never state, memories or private data.
  async worksSummaryFromStudio({cardIds,signal}={}){
    signal?.throwIfAborted();
    if(!Array.isArray(cardIds)||cardIds.length>200||cardIds.some(id=>typeof id!=='string'||!id||id.length>200))fail('WORKS_INDEX_INVALID');
    const wanted=new Set(cardIds),rows=await this.refreshRuns(),runs=new Map(),scripts=new Map();
    for(const row of rows){
      if(!wanted.has(row.cardId))continue;
      let run;try{run=await this.engine.store.read(row.runId);}catch{continue;}
      const scope=snapshotCardScope(run.snapshot);if(!scope||!wanted.has(scope.cardId))continue;
      const last=run.turns?.at(-1);
      const excerpt=typeof last?.body==='string'?last.body.replace(/\s+/g,' ').trim().slice(-90):null;
      const list=runs.get(scope.cardId)??[];
      list.push({runId:run.runId,...runSource(run),playerName:run.playerIdentity?.name??null,turnCount:run.turns?.length??0,createdAt:run.createdAt,updatedAt:run.updatedAt,...(excerpt?{excerpt}:{}),
        ...(run.storyClock?{clockLabel:(()=>{try{return storyClockLabel(run,run.storyClock);}catch{return null;}})()}:{})});
      runs.set(scope.cardId,list);
    }
    for(const row of await this.scripts.list()){
      const scope=snapshotCardScope(row.snapshot);if(!scope||!wanted.has(scope.cardId))continue;
      const list=scripts.get(scope.cardId)??[];list.push(scriptSummary(row));scripts.set(scope.cardId,list);
    }
    return cardIds.map(cardId=>({cardId,runs:(runs.get(cardId)??[]).sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0,50),
      scripts:(scripts.get(cardId)??[]).map(s=>({scriptId:s.scriptId,revision:s.revision,createdAt:s.createdAt,title:s.title})).slice(0,50)}));
  }
  async scopedRuns(scope){
    if(!scope)return [];
    const project=run=>sameCardScope(scope,snapshotCardScope(run.snapshot))?{...runSource(run),cardId:run.snapshot.cardId,revision:run.snapshot.revision,title:String(run.snapshot.card?.data?.name??run.snapshot.card?.name??run.snapshot.cardId).slice(0,500)}:null;
    if(this.engine.store?.listProjectedRuns){
      const {rows,projected}=await this.engine.store.listProjectedRuns(project);
      this.metadata.runs=rows;
      return rows.filter(row=>projected.has(row.runId)).map(row=>({...row,...projected.get(row.runId)}));
    }
    const rows=await this.refreshRuns(),visible=[];
    // The derived index is not an authorization source. Check saved snapshots.
    for(const row of rows){const run=await this.engine.store.read(row.runId);const fields=project(run);if(fields)visible.push({...row,...fields});}
    return visible;
  }
  async assertRunCardScope(runId,scope,{includeTrashed=false}={}){
    if(!includeTrashed)this.requireRun(runId);
    const run=await this.engine.store.read(runId,{includeTrashed});
    if(!sameCardScope(scope,snapshotCardScope(run.snapshot)))fail('CARD_SCOPE_MISMATCH','此 Run 不屬於目前對話選取的卡片。請回 Studio 選卡。');
    return run;
  }
  requireRun(runId){safeId(runId);if(!this.metadata.runs.some(r=>r.runId===runId))fail('RUN_NOT_FOUND','Unknown SCEAN run.');}
  async recycleList(scope){
    const rows=await this.engine.store.listRuns({trashed:true}),visible=[];
    for(const row of rows){const run=await this.engine.store.read(row.runId,{includeTrashed:true});if(!scope||sameCardScope(scope,snapshotCardScope(run.snapshot)))visible.push({...row,title:String(run.snapshot.card?.data?.name??run.snapshot.card?.name??run.snapshot.cardId).slice(0,500)});}
    return visible;
  }
  async runLifecycleAction(request,signal,authority,scope){
    if(!authority.principal||authority.allowGlobalSettings!==true)fail('RUN_LIFECYCLE_DENIED','請由已登入的舞臺操作遊玩副本。');
    if(request.action==='runRecycleList')return this.recycleList(scope);
    safeId(request.runId);if(request.operationId!==undefined)safeId(request.operationId);
    if(request.action==='runLifecycleStatus')return lifecycleView(await this.engine.store.read(request.runId,{includeTrashed:true}),request.operationId);
    this.assertMutationAvailable(request.runId);
    if(this.worldRoutine.active.has(request.runId)||this.worldRoutine.committing.has(request.runId)||this.engine.inspiration?.isRunBusy?.(request.runId)||this.routingSaves.size||this.ideaJobs.has(request.runId)||this.presentationSaves.size||(this.proseStyleSaves?.size??0)||(this.writingModeSaves?.size??0)||(this.writingMethodSaves?.size??0)||this.draftQueues.has(request.runId))fail('RUN_BUSY','請等生成、摘要與保存完成後再操作副本。');
    const owner={kind:'run-lifecycle'};this.auxRunning.set(request.runId,owner);
    try{
      const run=await this.engine.store.read(request.runId,{includeTrashed:true});
      if(this.jobs.ledger.records.some(row=>row.runId===request.runId&&row.status==='unknown'&&!['committed','completed','retired'].includes(this.jobs.outcome(row,run)?.status)))fail('RUN_LIFECYCLE_UNRESOLVED','提交結果尚未確認，請先查回結果。');
      const result=await changeRunLifecycle(this.engine.store,{...request,action:request.action==='runTrash'?'trash':'restore',signal,now:this.now});
      if(result.status==='trashed'){
        this.metadata.bindings=this.metadata.bindings.filter(row=>row.runId!==request.runId);
        for(const [key,row]of this.diagnosticGrants)if(row.runId===request.runId)this.diagnosticGrants.delete(key);
        for(const [key,row]of this.agentDiagnostics.rows)if(row.runId===request.runId)this.agentDiagnostics.rows.delete(key);
        this.chapterAutoArmed.delete(request.runId);this.chapterContextArmed.delete(request.runId);this.writerSummaryArmed.delete(request.runId);this.progressByRun.delete(request.runId);
      }
      let metadataSynced=true;try{await this.refreshRuns();await this.persist();}catch{metadataSynced=false;}
      return {...result,metadataSynced};
    }finally{if(this.auxRunning.get(request.runId)===owner)this.auxRunning.delete(request.runId);}
  }
  async draftSave(request,owner){
    this.requireRun(request.runId);
    const prior=this.draftQueues.get(request.runId)??Promise.resolve();
    const operation=prior.catch(()=>{}).then(()=>this.writeDraft(request,owner));
    this.draftQueues.set(request.runId,operation);
    try{return await operation;}finally{if(this.draftQueues.get(request.runId)===operation)this.draftQueues.delete(request.runId);}
  }
  async writeDraft({runId,input,requestId,viewerId},owner){
    this.requireRun(runId);safeId(requestId);
    if(typeof input!=='string'||input.length>20000)fail('INPUT','Enter bounded player text.');
    if(viewerId!==undefined)safeId(viewerId);
    const pages=this.metadata.pageDrafts[runId]??{};
    if(viewerId!==undefined&&!Object.hasOwn(pages,viewerId)&&Object.keys(pages).length>=64)fail('DRAFT_CAPACITY','Close old page drafts before opening more editors.');
    const drafts=viewerId===undefined?this.metadata.drafts:(this.metadata.pageDrafts[runId]??={}),key=viewerId??runId,prior=drafts[key];
    if(prior?.requestId===requestId&&prior.input!==input)fail('IDEMPOTENCY_CONFLICT','Use a new requestId for changed input.');
    if(this.running.has(runId)&&this.running.get(runId)!==owner)fail('RUN_BUSY','An active turn owns this draft.');
    const run=await this.engine.store.read(runId);
    if(this.running.has(runId)&&this.running.get(runId)!==owner)fail('RUN_BUSY','An active turn owns this draft.');
    if(run.receipts?.[requestId]){
      if(run.receipts[requestId].inputHash!==hash(input))fail('IDEMPOTENCY_CONFLICT','Use a new requestId for changed input.');
      return terminalDraft(run,{runId,input,requestId});
    }
    const next={runId,input,requestId,updatedAt:new Date(this.now()).toISOString(),status:'saved'};
    drafts[key]=next;
    try{await this.persist();}catch(error){if(prior===undefined)delete drafts[key];else drafts[key]=prior;error.category='persistence';throw error;}
    return plain(next);
  }
  async draftGet(runId,viewerId){
    this.requireRun(runId);if(viewerId!==undefined)safeId(viewerId);const draft=viewerId===undefined?this.metadata.drafts[runId]:this.metadata.pageDrafts[runId]?.[viewerId];
    if(!draft?.requestId)return plain(draft??{runId,input:'',requestId:null,status:'empty'});
    const run=await this.engine.store.read(runId);
    return terminalDraft(run,draft)??plain(draft);
  }
  async progress(runId){
    this.requireRun(runId);
    const run=await this.engine.store.read(runId),canonical={version:run.version,head:headOf(run)};
    const backgroundOwner=this.summaryRunning.get(runId)??this.chapterRunning.get(runId),background=run.narrative?.operations?.[backgroundOwner?.operationId];
    if(background?.status==='pending')return {runId,operationId:background.operationId,requestId:null,kind:background.kind==='summary'?'summaryStart':'chapterAuto',stage:background.kind,status:'pending',pending:true,canonical,version:canonical.version,head:canonical.head};
    const current=this.progressByRun.get(runId),pending=this.mutationBusy(runId);
    if(current&&pending)return {...plain(current),pending:true,canonical,version:canonical.version,head:canonical.head};
    let inspected;
    try{inspected=await this.engine.inspect(runId);}catch(error){
      if(current?.lastFailure?.code==='COMMIT_OUTCOME_UNKNOWN')return {...plain(current),pending:false,status:'unknown',requestOutcome:{status:'unknown'},canonical,version:canonical.version,head:canonical.head};
      throw error;
    }
    const attempt=current?.attemptId?inspected.attempts.find(a=>a.attemptId===current.attemptId):inspected.attempts.at(-1);
    const base=current?{...plain(current),pending:false}:{runId,requestId:attempt?.requestId??null,operationId:attempt?.operationId??null,attemptId:attempt?.attemptId??null,pending,stage:attempt?.commit?'commit':attempt?.stages?.at(-1)?.stage??null,status:attempt?.status??'not_recorded',sequence:0,events:[],lastFailure:inspected.lastFailure};
    // History-operation progress has its own durable receipt (including a later
    // retired replacement); do not confuse rollback completion with a turn.
    const operation=inspected.operationReceipts?.[base.operationId];
    const outcome=operation?{status:operation.result.status}:requestOutcome(inspected,base.requestId);
    base.requestOutcome=outcome;
    if(['committed','retired','unknown'].includes(outcome.status)){
      base.status=outcome.status;if(outcome.commitId)base.commitId=outcome.commitId;
      if(outcome.status==='committed')base.lastFailure=null;
      if(outcome.status==='retired'){base.events=[];delete base.commitId;base.lastFailure=null;}
    }else if(base.lastFailure?.code==='COMMIT_OUTCOME_UNKNOWN'){
      // The read succeeded and found no publication. Preserve input for a same-ID retry.
      base.status='failed';base.recovery='confirmed_not_committed';
    }
    if(attempt?.recovery)base.recovery=attempt.recovery;if(base.lastFailure && inspected.lastFailure?.attemptId===base.attemptId && inspected.lastFailure?.requestId===base.requestId && (inspected.lastFailure.bodyAvailable||inspected.lastFailure.stageAvailable))base.lastFailure={...base.lastFailure,...inspected.lastFailure};
    return {...base,canonical,version:canonical.version,head:canonical.head};
  }
  async turn({runId,input,requestId,signal,operationId,baseVersion,baseHead,viewerId,timeConfirmation,resumeAttemptId,stageAttemptId,stageCrashReconciled,stageRecoveryAction,[JOB_OWNER]:job}){
    if(!this.metadata.runs.some(r=>r.runId===runId))fail('RUN_NOT_FOUND','Unknown SCEAN run.');
    if(typeof input!=='string'||!input.trim()||input.length>20000)fail('INPUT','Enter bounded player text.');
    if(typeof requestId!=='string'||!requestId)fail('REQUEST_ID','A stable requestId is required.');
    safeId(requestId);
    // A published receipt is readable even while subsequent derived work is
    // finishing. This path never reserves, drafts, schedules or calls a model.
    const admissionRun=await this.engine.store.read(runId);
    if(this.mutationBusy(runId,job)||admissionRun.chapterSettlement){
      const run=admissionRun,receipt=run.receipts?.[requestId];
      if(receipt){
        if(receipt.inputHash!==hash(input)||hash(receipt.timeConfirmation??null)!==hash(timeConfirmation??null))fail('IDEMPOTENCY_CONFLICT','Use a new requestId for changed input or time confirmation.');
        if(receipt.status==='retired')fail('REQUEST_RETIRED','This request belongs to a retired turn.');
        if(!run.turns.some(turn=>turn.requestId===requestId&&turn.commitId===receipt.commitId))fail('COMMIT_OUTCOME_UNKNOWN','The canonical receipt is inconsistent.');
        return publicTurnResult(receipt.result,run);
      }
    }
    if(admissionRun.chapterSettlement){
      const ready=await this.ensureRequiredChapterSettlement(runId);
      if(settlementBlocks(ready)){
        if(ready.chapterSettlement.active.status==='pending')this.scheduleChapterAfterTurn(runId,headOf(ready));
        fail('CHAPTER_SETTLEMENT_REQUIRED','The required chapter settlement is incomplete. Committed prose remains readable.');
      }
    }
    this.assertMutationAvailable(runId,job);
    operationId??=`operation-${randomUUID()}`;safeId(operationId);
    const operationKey=`${runId}:${operationId}`;if(this.usedOperations.has(operationKey))fail('OPERATION_ID_REUSED','Each execution attempt needs a new operationId.');
    this.usedOperations.add(operationKey);
    const owner={runId,requestId,operationId,attemptId:null};this.activeOperations.set(runId,owner);
    const controller=new AbortController();this.running.set(runId,controller);
    const progress={runId,requestId,operationId,attemptId:null,stage:'memory',status:'pending',sequence:0,events:[]};this.progressByRun.set(runId,progress);
    try{
      await this.draftSave({runId,input,requestId,...(viewerId===undefined?{}:{viewerId})},controller);
      const executeTurn=()=>this.engine.turn({runId,input,requestId,operationId,baseVersion,baseHead,timeConfirmation,resumeAttemptId,stageAttemptId,stageCrashReconciled:job?stageCrashReconciled:undefined,stageRecoveryAction:job?stageRecoveryAction:undefined,chapterContextEnabled:this.writerSummaryArmed.has(runId)?false:undefined,signal:signal?AbortSignal.any([controller.signal,signal]):controller.signal,onProgress:event=>{owner.attemptId=event.attemptId;const owned={...event,operationId};Object.assign(progress,owned);progress.events.push(owned);if(progress.events.length>100)progress.events.shift();}});
      let result;const waits=[10,20,40,80,120,160,200,240,320,400,500,600,800,1000];let observedBackgroundCommit=this.worldRoutine.committing.has(runId)||this.worldRoutine.active?.has(runId)===true;for(let admission=0;;admission++){try{result=await executeTurn();break;}catch(e){observedBackgroundCommit||=this.worldRoutine.committing.has(runId)||this.worldRoutine.active?.has(runId)===true;if(e.code!=='RUN_BUSY'||e.sceanFailure||!observedBackgroundCommit||admission>=waits.length)throw e;await new Promise(r=>setTimeout(r,waits[admission]));}}
      Object.assign(progress,{stage:'commit',status:'committed',commitId:result.commitId});
      const summary=this.metadata.runs.find(row=>row.runId===runId);if(summary)Object.assign(summary,{version:result.version,turnCount:result.turn,updatedAt:new Date(this.now()).toISOString()});
      if(this.metadata.drafts[runId]?.requestId===requestId){delete this.metadata.drafts[runId];try{await this.persist();}catch{progress.draftCleanup='pending_restart_reconciliation';}}
      if(viewerId!==undefined&&this.metadata.pageDrafts[runId]?.[viewerId]?.requestId===requestId){delete this.metadata.pageDrafts[runId][viewerId];try{await this.persist();}catch{progress.draftCleanup='pending_restart_reconciliation';}}
      const committedRun=result.storyClock?await this.engine.store.read(runId):undefined;
       const committedTurn=committedRun?.turns.find(t=>t.commitId===result.commitId);
       if(committedTurn&&!admissionRun.turns.some(t=>t.commitId===result.commitId)){this.dialogueTags?.schedule(committedRun,committedTurn);this.illustration?.schedule(committedRun,committedTurn);}
       const projected=publicTurnResult(result,committedRun);
      // Finish projection IO before arming the existing background callback:
      // finally must release the foreground owner before its next microtask.
      await this.ensureRequiredChapterSettlement(runId).catch(()=>{});
      this.engine.inspiration?.schedule(runId,result.commitId);this.scheduleChapterAfterTurn(runId,result.commitId);if(this.routineRunIds.has(runId))this.worldRoutine.schedule(runId);
      return projected;
    }catch(error){const failure=error.sceanFailure??safeFailure(error,progress.stage);Object.assign(progress,{status:failure.code==='COMMIT_OUTCOME_UNKNOWN'?'unknown':failure.category==='cancelled'?'cancelled':'failed',lastFailure:failure});throw error;}
    finally{if(this.activeOperations.get(runId)===owner){this.running.delete(runId);this.activeOperations.delete(runId);}}
  }
  async savedSettlementBody({runId,attemptId}){
    this.requireRun(runId);const run=await this.engine.store.read(runId),a=await this.engine.store.readAttempt(runId,safeId(attemptId)),c=a.bodyCheckpoint;
    if(run.receipts?.[a.requestId]||a.provisional||c?.pins?.epoch!==run.storyEpoch||c?.pins?.head!==(run.head??null)||!c||c.schemaVersion!==1||a.runId!==runId||c.pins?.runId!==runId||c.pins.snapshotHash!==run.snapshot.hash||typeof c.body!=='string'||c.body.length>200000||hash(c.body)!==c.bodyHash)fail('SETTLEMENT_SOURCE_STALE','找不到完整的已保存正文。');
    return {runId,attemptId,requestId:a.requestId,status:'saved_not_committed',body:c.body,bodyHash:c.bodyHash};
  }
  async resumeStage(request){
    this.requireRun(request.runId);
    const source=await this.engine.store.readAttempt(request.runId,request.sourceAttemptId);
    if(source.requestId!==request.requestId || !source.stageCheckpoint || source.provisional)fail('STAGE_SOURCE_STALE');
    return this.turn({...request,input:source.input,timeConfirmation:source.timeConfirmation,stageAttemptId:source.attemptId});
  }
  async resumeSettlement(request){
    this.requireRun(request.runId);const saved=await this.engine.store.readAttempt(request.runId,request.sourceAttemptId);
    if(saved.requestId!==request.requestId||!saved.bodyCheckpoint)fail('SETTLEMENT_SOURCE_STALE','已保存正文的來源不符；未派送。');
    return this.turn({...request,input:saved.input,timeConfirmation:saved.timeConfirmation,resumeAttemptId:saved.attemptId});
  }
  cancel({runId,operationId,requestId,attemptId}){
    const job=this.jobs.cancel({runId,operationId,requestId,attemptId});if(job)return job;
    const controller=this.running.get(runId),owner=this.activeOperations.get(runId);
    const rejected=reason=>({runId,cancelRequested:false,status:'not_called',reason});
    if(!controller||!owner)return rejected('not_running');
    if(operationId===undefined&&(typeof attemptId!=='string'||!attemptId))return rejected('identity_required');
    if(operationId!==undefined&&operationId!==owner.operationId)return rejected('operation_mismatch');
    if(requestId!==undefined&&requestId!==owner.requestId)return rejected('request_mismatch');
    if(attemptId!==undefined&&attemptId!==owner.attemptId)return rejected('attempt_mismatch');
    controller.abort(Object.assign(new Error('SCEAN turn cancelled.'),{code:'CANCELLED'}));
    return {runId,operationId:owner.operationId,requestId:owner.requestId,attemptId:owner.attemptId,cancelRequested:true,status:'pending'};
  }
  async inspect(runId){this.requireRun(runId);return {...publicInspection(await this.engine.inspect(runId)),host:{pending:this.mutationBusy(runId),capabilities:this.capabilities()}};}
  async runView(request){
    this.requireRun(request.runId);if(request.requestId!==undefined)safeId(request.requestId);
    const run=await this.engine.store.read(request.runId),progress=this.progressByRun.get(request.runId);
    const last=run.turns.at(-1),tagging=this.dialogueTags?.pending(run,last)===true;
    const withTags=last&&this.dialogueTags?await this.dialogueTags.decoratedRun(run,[last.commitId]):run;
    const view=this.presentations?await this.presentations.decorate(run,publicRunView(withTags,request)):publicRunView(withTags,request);
    if(tagging&&!view.lastTurn?.dialoguePresentation)view.dialogueTagsPending=last.commitId;
    if(run.author){
      const key=JSON.stringify([run.runId,run.snapshot.hash,run.version,run.head,run.updatedAt]);
      if(!this.capacityWarnings.has(key)){
        if(this.capacityWarnings.size>=32)this.capacityWarnings.delete(this.capacityWarnings.keys().next().value);
        try{this.capacityWarnings.set(key,runSaveCapacity(run).level);}
        catch(error){
          if(!error.code?.startsWith('SAVE_'))throw error;
          this.capacityWarnings.set(key,'unavailable');
        }
      }
      const level=this.capacityWarnings.get(key);
      if(level==='unavailable')view.backupCapacityUnavailable=true;
      else if(level!=='ok')view.saveCapacityWarning=true;
    }
    return {...view,...runSource(run),...(run.chapterSettlement?{chapterSettlement:this.chapterSettlementProjection(run)}:{}),
      lastFailure:progress?.lastFailure??null,host:{pending:this.mutationBusy(request.runId),capabilities:this.capabilities()}};
  }
  async readSavedPlayerIdeas(request,signal){
    const {runId,expectedHead,expectedVersion}=request;safeId(runId);this.requireRun(runId);
    const valid=run=>(run.head??null)===expectedHead&&run.version===expectedVersion;
    const first=await this.engine.store.read(runId);
    if(!valid(first))fail('IDEAS_STALE','故事已更新，請重新取得目前這一刻的想法。');
    let row,handle;
    try{
      handle=await open(join(this.root,'player-ideas',runId+'.json'),'r');
      if((await handle.stat()).size>50000)return null;
      row=JSON.parse(await handle.readFile('utf8'));
    }catch(error){if(error.code==='ENOENT'||error instanceof SyntaxError)return null;throw error;}
    finally{await handle?.close();}
    signal?.throwIfAborted();
    const run=await this.engine.store.read(runId);
    if(!valid(run)||run.snapshot.hash!==first.snapshot.hash||(run.recycle?.revision??0)!==(first.recycle?.revision??0))fail('IDEAS_STALE','故事已更新，請重新取得目前這一刻的想法。');
    if(row?.schemaVersion!==1||row.runId!==runId||row.head!==expectedHead||row.snapshotHash!==run.snapshot.hash||row.lifecycleRevision!==(run.recycle?.revision??0))return null;
    let ideas;try{ideas=parsePlayerIdeas(JSON.stringify({ideas:row.ideas}));}catch{return null;}
    return {runId,head:expectedHead,version:run.version,snapshotHash:run.snapshot.hash,ideas};
  }
  async savePlayerIdeas(result,signal){
    const {runId}=result;safeId(runId);const active=await this.engine.store.read(runId);
    if(active.version!==result.version||(active.head??null)!==result.head||active.snapshot.hash!==result.snapshotHash)fail('IDEAS_STALE','故事已更新，請重新取得目前這一刻的想法。');
    signal?.throwIfAborted();
    const dir=join(this.root,'player-ideas'),target=join(dir,runId+'.json'),temp=join(dir,runId+'.'+randomUUID()+'.tmp');
    const content=JSON.stringify({schemaVersion:1,runId,head:result.head,snapshotHash:result.snapshotHash,lifecycleRevision:active.recycle?.revision??0,ideas:result.ideas});
    try{
      await mkdir(dir,{recursive:true});
      const handle=await open(temp,'wx',0o600);
      try{await handle.writeFile(content,'utf8');await handle.sync();}finally{await handle.close();}
      signal?.throwIfAborted();await rename(temp,target);
    }catch(error){await unlink(temp).catch(()=>{});throw error;}
  }
  async playerIdeas(request,signal){
    this.requireRun(request.runId);if(this.closing)fail('HOST_CLOSING');
    if(request.action==='playerIdeas'&&request.mode!==undefined&&request.mode!=='commission')fail('DRAFT_INPUT','不支援的想法操作。');
    if(request.action==='playerIdeas'&&request.mode==='commission'&&request.savedOnly!==undefined)fail('DRAFT_INPUT','委託草稿不會寫入想法快取。');
    if(request.action==='playerIdeas'&&request.savedOnly===true)return this.readSavedPlayerIdeas(request,signal);
    if(this.ideaJobs.has(request.runId)||this.ideaJobs.size>=this.maxConcurrentOperations)fail('IDEAS_BUSY','正在取得想法，請等候這次結果。');
    const controller=new AbortController(),owner={controller,promise:null};this.ideaJobs.set(request.runId,owner);
    const joined=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
    try{
      owner.promise=request.action==='compassGenerate'?compassAction(this.engine,request,joined):request.mode==='commission'?generatePlayerCommission(this.engine,{...request,signal:joined}):(async()=>{
        const result=await generatePlayerIdeas(this.engine,{...request,signal:joined});
        await this.savePlayerIdeas(result,joined);return result;
      })();
      return await owner.promise;
    }
    finally{if(this.ideaJobs.get(request.runId)===owner)this.ideaJobs.delete(request.runId);}
  }
  async historyReadAction(action,request){
    this.requireRun(request.runId);const run=await this.engine.store.read(request.runId);
    const opts={...request,presentation:action==='historyPage'};
    if(action==='historyPage'&&this.dialogueTags){const page=pageHistory(run,opts);const tagged=await this.dialogueTags.decoratedRun(run,page.turns.map(t=>t.commitId));return pageHistory(tagged,opts);}
    return ({historySearch:searchHistory,historyRead:readHistory,historyPage:pageHistory}[action])(run,opts);
  }
  async summaryStatus(runId){this.requireRun(runId);const run=await this.engine.store.read(runId),chapterMode=run.narrative?.chapterSettings?.autoEnabled===true&&!this.writerSummaryArmed.has(runId);return {...narrativeView(run),enabled:this.summaryEnabled,contextMode:chapterMode?'chapter_3_plus_8':'legacy_rolling',coverage:chapterMode?chapterContextSources(run).diagnostics:selectNarrative(run,{recentWindow:this.engine.recentWindow}).diagnostics,autoArmed:this.writerSummaryArmed.has(runId)};}
  async summaryStart(request,signal){
    this.requireRun(request.runId);safeId(request.operationId);
    const fingerprint=hash({runId:request.runId,operationId:request.operationId,expectedVersion:request.expectedVersion,expectedHead:request.expectedHead,endTurn:request.endTurn??null,recentWindow:request.recentWindow??6});
    const existing=this.summaryRunning.get(request.runId);
    if(existing){if(existing.operationId===request.operationId&&existing.fingerprint!==fingerprint)fail('OPERATION_ID_CONFLICT','The operation identity belongs to different summary inputs.');if(existing.operationId===request.operationId)return {status:'pending',operationId:request.operationId};fail('SUMMARY_BUSY','A summary is active.');}
    this.assertMutationAvailable(request.runId,request[JOB_OWNER]);
    const controller=new AbortController(),owner={controller,operationId:request.operationId,fingerprint};this.summaryRunning.set(request.runId,owner);
    try{return await updateSummary(this.engine,{...request,signal:signal?AbortSignal.any([signal,controller.signal]):controller.signal},{enabled:this.summaryEnabled});}
    finally{if(this.summaryRunning.get(request.runId)===owner)this.summaryRunning.delete(request.runId);await this.refreshRuns().catch(()=>{});}
  }
  summaryCancel(request){
    this.requireRun(request.runId);safeId(request.operationId);const job=this.jobs.cancel(request);if(job?.cancelRequested)return job;const owner=this.summaryRunning.get(request.runId);
    if(!owner||owner.operationId!==request.operationId)return job??{status:'not_called',cancelRequested:false};
    owner.controller.abort();return {status:'pending',cancelRequested:true,operationId:request.operationId};
  }
  chapterContextReadiness(run,sources=chapterContextSources(run)){
    const ports=this.engine.chapterRecall?.capabilities()??{},hybridRequired=sources.older.length>8;
    if(run.narrative?.chapterSettings?.autoEnabled!==true)return{status:'off',reason:'saved_run_preference_off'};
    if(hybridRequired&&!this.chapterModelsEnabled)return{status:'configuration_required',reason:'CHAPTER_SERVICE_DISABLED',originalsPreserved:true};
    if(hybridRequired&&!ports.embedding)return{status:'configuration_required',reason:'CHAPTER_EMBEDDING_UNAVAILABLE',originalsPreserved:true};
    if(hybridRequired&&!ports.rerank)return{status:'configuration_required',reason:'CHAPTER_RERANK_UNAVAILABLE',originalsPreserved:true};
    return{status:sources.records.length?'ready':'awaiting_first_summary',recentChapters:Math.min(3,sources.records.length),olderCandidates:sources.older.length,recalledMaximum:8,selectionPolicy:hybridRequired?'hybrid_rerank':'all_older_within_8',embedding:ports.embedding?'configured':hybridRequired?'required':'not_needed_for_small_set',rerank:ports.rerank?'configured':hybridRequired?'required':'not_needed_for_small_set',providerConnectivity:'not_probed'};
  }
  async chapterStatus(request){
    this.requireRun(request.runId);const run=await this.engine.store.read(request.runId);
    const attempts=await this.engine.store.readAttempts(run.runId),lastRecall=attempts.at(-1)?.assemblyDiagnostics?.chapterRecall??null;
    const latestJob=this.jobs.ledger.records.findLast(row=>row.runId===run.runId&&['chapterAuto','chapterSummarize'].includes(row.kind)),jobView=latestJob?await this.jobs.view(latestJob,run):null;
    const chapterFailure=jobView&&!jobView.pending&&!['completed','committed'].includes(jobView.status)&&jobView.failure?{operationId:jobView.operationId,chapterId:latestJob.input?.chapterId??null,status:jobView.status,code:jobView.failure.code}:null;
    const view=chapterSummaryView(run,request.chapterId),sources=chapterContextSources(run);
    const capacity=chapterCapacity(view,sources.diagnostics,lastRecall,{armed:run.narrative?.chapterSettings?.autoEnabled===true,
      active:this.chapterRunning.has(run.runId)||jobView?.pending===true,pausedAfterFailure:this.automaticSummaryFailures.has(run.runId)});
    return {...view,capacity,chapterFailure,chapterWork:this.chapterRunning.get(run.runId)?.batching??null,enabled:this.chapterModelsEnabled,autoArmed:run.narrative?.chapterSettings?.autoEnabled===true&&!this.automaticSummaryFailures.has(request.runId),writerSummaryEnabled:this.summaryEnabled,writerSummaryArmed:this.writerSummaryArmed.has(request.runId),chapterRetrievalEnabled:this.chapterRetrievalEnabled,chapterContextArmed:run.narrative?.chapterSettings?.autoEnabled===true,integratedContextEnabled:run.narrative?.chapterSettings?.autoEnabled===true,contextAuthority:'saved_run_autoEnabled',chapterPorts:this.engine.chapterRecall?.capabilities()??{embedding:false,rerank:false},contextReadiness:this.chapterContextReadiness(run,sources),lastRecall,scheduleDecision:this.chapterSchedule.get(request.runId)??null,automaticFailure:this.automaticSummaryFailures.get(request.runId)??null};
  }
  async chapterSettings(request,signal){
    const result=await this.auxiliaryMutation(request,async()=>{
      if(request.writerSummaryEnabled!==undefined&&typeof request.writerSummaryEnabled!=='boolean')fail('INVALID_CHAPTER_SETTINGS','Writer summary consent must be a boolean.');
      if(request.chapterContextEnabled!==undefined&&typeof request.chapterContextEnabled!=='boolean')fail('INVALID_CHAPTER_SETTINGS','Chapter context consent must be a boolean.');
      // The saved Run switch is the one authority for summary creation and
      // chapter-context delivery. Old extra switches are accepted as deprecated
      // API input, never used as another hidden/per-launch consent layer.
      // Deprecated clients can still explicitly request their existing rolling
      // API. The normal UI never sends this flag; it always uses integrated 3+8.
      if(request.writerSummaryEnabled===true&&(!this.summaryEnabled||request.settings?.autoEnabled!==true))fail('SUMMARY_DISABLED','Legacy rolling requires its existing explicit capability.');
      const replay=(await this.engine.store.read(request.runId)).narrative?.operations?.[request.operationId];
      const result=await updateChapterSettings(this.engine,{...request,signal});
      if(replay)return result;
      this.automaticSummaryFailures.delete(request.runId);
      this.chapterAutoArmed.delete(request.runId);this.chapterContextArmed.delete(request.runId);this.writerSummaryArmed.delete(request.runId);
      if(!replay&&request.writerSummaryEnabled===true)this.writerSummaryArmed.add(request.runId);
      await this.refreshRuns();return result;
    });
    return result;
  }
  async chapterStart(action,request,signal){
    this.requireRun(request.runId);safeId(request.operationId);
    const run=await this.engine.store.read(request.runId);
    if(run.chapterSettlement){
      if(run.chapterSettlement.last?.retryIds.includes(request.operationId))return settlementStatus(run);
      if(run.version!==request.expectedVersion||headOf(run)!==request.expectedHead)fail('VERSION_CONFLICT','Chapter sources changed; refresh before starting.');
      if(action==='chapterAuto'){
        const found=await this.ensureRequiredChapterSettlement(request.runId);
        if(!found.chapterSettlement.active)fail('CHAPTER_NOT_ELIGIBLE','The committed story has not reached the next chapter yet.');
      }else{
        const chapter=run.narrative?.chapters.find(c=>c.id===request.chapterId&&c.current&&c.status==='completed');
        if(!chapter)fail('CHAPTER_STALE','Select a current chapter before rebuilding its summary.');
        const existing=run.chapterSettlement.active;
        if(existing&&existing.chapter?.id!==chapter.id)fail('CHAPTER_SETTLEMENT_REQUIRED','Complete the current chapter settlement first.');
        if(!existing)await beginSettlement(this.engine.store,request.runId,{candidate:chapter,mode:'backfill',chapterId:chapter.id,expectedHead:headOf(run),signal});
      }
      this.launchRequiredChapterSettlement(request.runId,{retryId:request.operationId});
      return settlementStatus(await this.engine.store.read(request.runId));
    }
    if(this.closing)fail('HOST_CLOSING','Host is closing.');
    const fingerprint=hash({action,runId:request.runId,operationId:request.operationId,expectedVersion:request.expectedVersion,expectedHead:request.expectedHead,chapterId:request.chapterId??null,detail:request.detail??null});
    const existing=this.chapterRunning.get(request.runId);
    if(existing){
      if(existing.operationId===request.operationId&&existing.fingerprint!==fingerprint)fail('OPERATION_ID_CONFLICT','Chapter operation identity belongs to different inputs.');
      if(existing.operationId===request.operationId)return {status:'pending',operationId:request.operationId};
      fail('CHAPTER_BUSY','Chapter work is active.');
    }
    this.assertMutationAvailable(request.runId,request[JOB_OWNER]);
    const controller=new AbortController(),owner={controller,operationId:request.operationId,fingerprint,promise:null};
    this.chapterRunning.set(request.runId,owner);
    const method=action==='chapterAuto'?autoChapter:backfillChapterSummary;
    const work=(async()=>{
      try{
        const workSignal=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
        const result=await method(this.engine,{...request,signal:workSignal,onProgress:event=>{owner.batching=plain(event.batching);request.onProgress?.(event);}},{enabled:this.chapterModelsEnabled,summaryTimeoutMs:180000,...(this.writerSummaryArmed.has(request.runId)?{autoPolicy:'legacy-buffer-v1'}:{})});
        if(action==='chapterAuto'&&this.writerSummaryArmed.has(request.runId)){
          if(result.status!=='completed')fail(result.code??'AUTOMATIC_CHAPTER_INCOMPLETE');
          if(result.created)await this.completeAutomaticSummary(request.runId,workSignal);
        }
        return result;
      }
      catch(error){if(action==='chapterAuto'&&!['RUN_BUSY','HISTORY_HEAD_CONFLICT','VERSION_CONFLICT','CHAPTER_SETTLEMENT_SOURCE_CHANGED'].includes(error.code))this.disarmAutomatic(request.runId,error);throw error;}
      finally{if(this.chapterRunning.get(request.runId)===owner)this.chapterRunning.delete(request.runId);await this.refreshRuns().catch(()=>{});}
    })();owner.promise=work;return work;
  }
  chapterCancel(request){
    this.requireRun(request.runId);safeId(request.operationId);const job=this.jobs.cancel(request);if(job)return job;const owner=this.chapterRunning.get(request.runId);
    if(!owner||owner.operationId!==request.operationId)return {status:'not_called',cancelRequested:false};
    owner.controller.abort(Object.assign(new Error('Chapter work cancelled.'),{code:'CANCELLED'}));
    return {status:'pending',cancelRequested:true,operationId:request.operationId};
  }
  disarmAutomatic(runId,error){
    this.chapterAutoArmed.delete(runId);this.writerSummaryArmed.delete(runId);
    this.automaticSummaryFailures.set(runId,{code:/^[A-Z0-9_]{1,64}$/.test(error.code??'')?error.code:'AUTOMATIC_SUMMARY_FAILED',recovery:'explicit_rearm_or_manual_summary'});
  }
  automaticSummaryRequest(run){
    invalidateNarrative(run);
    const covered=selectNarrative(run).summary?.endTurn??0,last=run.narrative?.chapters.filter(c=>c.current&&c.status==='completed').at(-1);
    if(!last||last.endTurn<=covered)return null;
    const recentWindow=Math.max(1,run.narrative.chapterSettings?.bufferTurns??this.engine.recentWindow??6),endTurn=Math.min(last.endTurn,covered+50,run.turns.length-recentWindow);
    // Rolling's existing contract retains at least one original even when the
    // chapter buffer is zero. A later cycle can finish that closed range.
    if(endTurn<=covered)return null;
    return {runId:run.runId,operationId:`summary-auto-${hash({runId:run.runId,commitId:run.turns[endTurn-1].commitId,consent:run.narrative.chapterSettings.operationId}).slice(0,40)}`,expectedVersion:run.version,expectedHead:headOf(run),endTurn,recentWindow};
  }
  async completeAutomaticSummary(runId,signal){
    if(this.closing||!this.writerSummaryArmed.has(runId))return;
    const request=this.automaticSummaryRequest(await this.engine.store.read(runId));if(!request)return;
    const controller=new AbortController(),owner={controller,operationId:request.operationId,fingerprint:hash({runId:request.runId,operationId:request.operationId,expectedVersion:request.expectedVersion,expectedHead:request.expectedHead,endTurn:request.endTurn,recentWindow:request.recentWindow})};
    this.summaryRunning.set(runId,owner);
    try{
      const result=await updateSummary(this.engine,{...request,signal:signal?AbortSignal.any([signal,controller.signal]):controller.signal},{enabled:this.summaryEnabled});
      if(result.status!=='completed')fail(result.code??'AUTOMATIC_SUMMARY_INCOMPLETE','Automatic Writer compression requires explicit recovery.');
    }finally{if(this.summaryRunning.get(runId)===owner)this.summaryRunning.delete(runId);}
  }
  async ensureRequiredChapterSettlement(runId){
    const run=await this.engine.store.read(runId);
    if(!run.chapterSettlement||run.chapterSettlement.active)return run;
    const eligible=chapterEligibility(run);
    return eligible.eligible?beginSettlement(this.engine.store,runId,{candidate:eligible,expectedHead:headOf(run)}):run;
  }
  launchRequiredChapterSettlement(runId,{retryId,expectedCheckpointId}={}){
    if(this.closing||this.chapterRunning.has(runId))return null;
    const reserved=new Set([...this.running.keys(),...this.summaryRunning.keys(),...this.chapterRunning.keys(),...this.auxRunning.keys(),...this.jobs.active.keys()]);
    if(!reserved.has(runId)&&reserved.size>=this.maxConcurrentOperations)return null;
    const controller=new AbortController(),owner={controller,operationId:retryId??'required-chapter',requiredSettlement:true,fingerprint:null,promise:null};
    this.chapterRunning.set(runId,owner);
    const work=(async()=>{
      let chapterOperationId=null,chapterStarted=null;const started=performance.now();
      try{
        const cognitive=await import('../core/character-workspace.mjs');
        const saved=await executeSettlement(this.engine.store,runId,{
          signal:controller.signal,retryId,expectedCheckpointId,concurrency:this.chapterConcurrency,
          summarize:async(run,active)=>{
            const operationId=active.summary.operationId;chapterOperationId=operationId;chapterStarted=active.id;
            const previous=run.narrative?.operations?.[operationId];
            if(previous?.status==='completed'&&previous.result?.created)return previous.result;
            if(!this.chapterModelsEnabled)fail('CHAPTER_MODELS_DISABLED','Chapter models are unavailable; settlement remains required.');
            let chapterId=active.chapter?.id??null;
            if(active.mode==='manual'&&!chapterId){
              const closeId=active.id+'-close';
              const existing=run.narrative?.operations?.[closeId];
              const result=existing?.status==='completed'?existing.result:await closeChapter(this.engine,{
                runId,operationId:closeId,title:active.title,expectedVersion:run.version,expectedHead:headOf(run),signal:controller.signal});
              chapterId=result.chapterId;
              run=await this.engine.store.read(runId);
            }
            const request={runId,operationId,expectedVersion:run.version,expectedHead:headOf(run),signal:controller.signal,
              onProgress:event=>{owner.batching=plain(event.batching);}};
            const options={enabled:true,summaryTimeoutMs:180000,chapterConcurrency:this.chapterConcurrency};
            return chapterId?backfillChapterSummary(this.engine,{...request,chapterId},options):
              autoChapter(this.engine,request,{...options,requiredSettlement:active.id});
          },
          requiredActors:cognitive.requiredCharacterWork,
          maintain:args=>cognitive.maintainChapterCognition({...args,model:this.engine.model,limits:this.characterWorkspaceLimits}),
          apply:cognitive.applyChapterWorkspaceResults,
        });
        const settled=saved.chapterSettlement?.active??saved.chapterSettlement?.last;
        const result=settlementStatus(saved),operationId=settled?.summary?.operationId??chapterOperationId??settled?.summary?.result?.operationId;
        const analysis=saved.narrative?.operations?.[operationId]?.stages?.[0];
        if(settled?.id&&operationId)this.performanceReceipts.add('chapter',{runId,operationId,kind:'required_chapter'},
          {clock:'host_monotonic_ms',start:started,end:performance.now(),lifecycle:saved.recycle?.revision??0,
           chapterId:settled.id,status:result.status,analysis:analysis?.stage==='chapter_analysis'?(analysis.error?'failed':analysis.status):null,
           analysisError:analysis?.error?.code??null,boundaryFallback:saved.narrative?.chapters?.find(c=>c.id===result.chapter?.id)?.boundary?.reason??null,
           summary:result.summary.status,characterStates:result.characters.reduce((counts,c)=>(counts[c.status]=(counts[c.status]??0)+1,counts),{}),inputUnblocked:!result.blocked});
        return saved;
      }catch(error){
        const code=/^[A-Z0-9_]{1,64}$/.test(error.code??'')?error.code:'CHAPTER_SETTLEMENT_FAILED';
        if(chapterOperationId)this.performanceReceipts.add('chapter',{runId,operationId:chapterOperationId,kind:'required_chapter'},
          {clock:'host_monotonic_ms',start:started,end:performance.now(),chapterId:chapterStarted,status:'failed',code,inputUnblocked:false});
        return {error:error.code??'CHAPTER_SETTLEMENT_FAILED'};
      }
      finally{if(this.chapterRunning.get(runId)===owner)this.chapterRunning.delete(runId);await this.refreshRuns().catch(()=>{});void this.scheduleAutomaticSettlementRetry(runId).catch(()=>{});}
    })();
    owner.promise=work;this.chapterBackground??=new Set();this.chapterBackground.add(work);work.finally(()=>this.chapterBackground.delete(work));return work;
  }
  // Chapter work that could not start because the Run (or Host capacity) was
  // busy is re-attempted on a bounded timer instead of being dropped. This only
  // re-enters the existing admission checks; it never bypasses Run locks.
  deferChapterWork(runId){
    if(this.closing)return;
    const prev=this.chapterDeferred.get(runId),attempt=(prev?.attempt??0)+1;
    if(prev?.timer)return; // repeated scheduling/polling must not postpone an armed admission check
    // Paid model retries are bounded separately. An occupied Host may take more than
    // two minutes; abandoning admission here would strand a durable pending chapter.
    const delay=this.chapterDeferDelayMs*(attempt>this.chapterDeferMax?4:1);
    const timer=setTimeout(()=>{const row=this.chapterDeferred.get(runId);if(!row||row.timer!==timer)return;row.timer=null;void this.resumeDeferredChapterWork(runId).catch(()=>{});},delay);
    timer.unref?.();
    this.chapterDeferred.set(runId,{attempt,timer,since:prev?.since??new Date().toISOString()});
  }
  async deferIfSettlementPending(runId){
    let run;try{run=await this.engine.store.read(runId);}catch{return;}
    // Also when the settlement is due but not created yet: the turn that made it
    // due was still finishing, so nobody else will create it until the reader
    // tries to send again (the stall seen in live acceptance).
    const active=run.chapterSettlement?.active;
    if(active?.status==='pending'||run.chapterSettlement&&!active&&chapterEligibility(run).eligible)this.deferChapterWork(runId);
  }
  async resumeDeferredChapterWork(runId){
    const row=this.chapterDeferred.get(runId);if(!row||this.closing)return;
    if(this.mutationBusy(runId)){this.deferChapterWork(runId);return;}
    // Lock-free read only: a deferred retry must never take the Run lock and
    // race a reader's turn. Creating the settlement stays with turn admission.
    let run;try{run=await this.engine.store.read(runId);}catch{this.chapterDeferred.delete(runId);this.chapterSchedule.set(runId,{reason:'deferred_read_failed',at:new Date().toISOString()});return;}
    if(run.chapterSettlement&&!run.chapterSettlement.active&&chapterEligibility(run).eligible){
      // Creating the due settlement is the same short write turn admission does; it
      // only happens while no foreground operation owns the Run.
      try{run=await this.ensureRequiredChapterSettlement(runId);}catch(error){if(['RUN_BUSY','VERSION_CONFLICT','CHAPTER_SETTLEMENT_SOURCE_CHANGED'].includes(error?.code)){this.deferChapterWork(runId);return;}this.chapterDeferred.delete(runId);this.chapterSchedule.set(runId,{reason:'deferred_create_failed',at:new Date().toISOString()});return;}
    }
    const active=run.chapterSettlement?.active;
    if(!active||active.status!=='pending'){this.chapterDeferred.delete(runId);return;}
    const launched=this.launchRequiredChapterSettlement(runId);
    if(!launched){this.deferChapterWork(runId);return;}
    this.chapterDeferred.delete(runId);this.chapterSchedule.set(runId,{reason:'deferred_dispatched',at:new Date().toISOString()});
  }
  // A failed or interrupted required settlement is retried automatically a
  // bounded number of times, using the existing retry receipts. Configuration
  // and capacity errors are not transient and wait for the reader.
  async scheduleAutomaticSettlementRetry(runId){
    if(this.closing)return;
    const run=await this.engine.store.read(runId),active=run.chapterSettlement?.active;
    if(!active||active.status!=='failed')return;
    if(['CHAPTER_MODELS_DISABLED','CHAPTER_SETTLEMENT_RETRY_LIMIT','NARRATIVE_CAPACITY_EXCEEDED','CHAPTER_SOURCE_LIMIT'].includes(active.failure))return;
    const used=active.retryIds.filter(id=>id.startsWith('auto-')).length;
    if(used>=this.chapterAutoRetryLimit||this.chapterAutoRetries.has(runId))return;
    const timer=setTimeout(()=>{
      const pending=this.chapterAutoRetries.get(runId);if(pending!==timer)return;
      void (async()=>{
        if(this.closing)return;
        const current=(await this.engine.store.read(runId)).chapterSettlement?.active;
        if(!current||current.id!==active.id||current.status!=='failed')return;
        if(this.closing)return;
        const charged=current.retryIds.filter(id=>id.startsWith('auto-')).length;
        if(charged>=this.chapterAutoRetryLimit)return;
        if(this.mutationBusy(runId)||!this.launchRequiredChapterSettlement(runId,{retryId:'auto-'+(charged+1)+'-'+active.id.slice(-24)})){
          // No dispatch or receipt yet: bounded paid retries must not be consumed by capacity.
          this.chapterAutoRetries.delete(runId);
          await this.scheduleAutomaticSettlementRetry(runId);
        }
      })().catch(()=>{}).finally(()=>{if(this.chapterAutoRetries.get(runId)===timer)this.chapterAutoRetries.delete(runId);});
    },this.chapterAutoRetryDelayMs*(used+1));
    this.chapterAutoRetries.set(runId,timer);timer.unref?.();
  }
  chapterSettlementAutomation(run){
    const active=run.chapterSettlement?.active;
    const deferred=this.chapterDeferred.get(run.runId);
    const used=active?.retryIds.filter(id=>id.startsWith('auto-')).length??0;
    return {queued:!!deferred||this.chapterScheduling.has(run.runId),running:this.chapterRunning.has(run.runId),lastSchedule:this.chapterSchedule.get(run.runId)?.reason??null,autoRetriesUsed:used,autoRetryLimit:this.chapterAutoRetryLimit,
      willAutoRetry:!!active&&active.status==='failed'&&this.chapterAutoRetries.has(run.runId)&&used<this.chapterAutoRetryLimit&&!['CHAPTER_MODELS_DISABLED','CHAPTER_SETTLEMENT_RETRY_LIMIT','NARRATIVE_CAPACITY_EXCEEDED','CHAPTER_SOURCE_LIMIT'].includes(active.failure)};
  }
  chapterSettlementProjection(run){
    const status={...settlementStatus(run),automation:this.chapterSettlementAutomation(run)};
    if(!run.chapterSettlement||run.chapterSettlement.active)return status;
    const eligible=chapterEligibility(run);
    return eligible.eligible?{...status,blocked:true,status:'pending',boundaryConfirmed:false,
      chapter:{id:null,startTurn:eligible.startTurn,endTurn:eligible.endTurn},summary:{status:'pending'},characters:[],failure:null,retryable:true}:status;
  }
  async chapterSettlementStatus(request){
    this.requireRun(request.runId);const run=await this.engine.store.read(request.runId);
    // Watchdog (live acceptance found a required settlement left pending with
    // nothing scheduled after a turn). The reader's status poll re-queues it:
    // idempotent, bounded, and it re-enters the normal admission checks.
    const active=run.chapterSettlement?.active;
    if(!this.closing&&run.chapterSettlement&&(active?.status==='pending'||!active&&chapterEligibility(run).eligible)&&!this.chapterDeferred.has(request.runId)&&!this.chapterRunning.has(request.runId)&&!this.chapterScheduling.has(request.runId)){
      this.chapterSchedule.set(request.runId,{reason:'watchdog_requeued',at:new Date().toISOString()});this.deferChapterWork(request.runId);
    }
    return this.chapterSettlementProjection(run);
  }
  async chapterSettlementRetry(request){
    this.requireRun(request.runId);safeId(request.operationId);
    if(this.closing)fail('HOST_CLOSING','Host is closing.');
    const run=await this.ensureRequiredChapterSettlement(request.runId);
    if(run.chapterSettlement?.last?.retryIds.includes(request.operationId))return settlementStatus(run);
    if(!run.chapterSettlement?.active)fail('CHAPTER_SETTLEMENT_NOT_PENDING','No chapter work needs recovery.');
    if(request.expectedCheckpointId!==undefined&&settlementStatus(run).expectedCheckpointId!==request.expectedCheckpointId)fail('CHAPTER_CHECKPOINT_CHANGED','結章續跑資料已改變，請重新整理。');
    this.launchRequiredChapterSettlement(request.runId,{retryId:request.operationId,expectedCheckpointId:request.expectedCheckpointId});
    return settlementStatus(await this.engine.store.read(request.runId));
  }
  scheduleChapterAfterTurn(runId,commitId){
    const mark = reason => this.chapterSchedule.set(runId, {reason, at:new Date().toISOString()});
    if(this.closing){mark('service_unavailable');return;}
    let dispatchedRoute = null;
    // Work starts after the RP controller has released ownership. Its result is
    // independent from the already committed RP response and uses a stable ID.
    const work=new Promise(resolve=>setImmediate(resolve)).then(async()=>{
      // Admission remains reserved through durable job finalization. Let the
      // owning turn finish that bookkeeping before checking background capacity.
      const finishing=this.jobs.active.get(runId);if(['turn','chapterSettings','regenerate','settlementResume','stageResume'].includes(finishing?.row.kind))await finishing.promise;
      if(this.closing||this.mutationBusy(runId)){mark('busy');if(!this.closing)await this.deferIfSettlementPending(runId);return;}
      const run=await this.ensureRequiredChapterSettlement(runId);
      if(run.chapterSettlement){
        if(run.chapterSettlement.active?.status==='pending'){const launched=this.launchRequiredChapterSettlement(runId);if(launched)await launched;else{mark('deferred');this.deferChapterWork(runId);}}
        return;
      }
      if(!this.chapterModelsEnabled){mark('service_unavailable');return;}
      if(run.narrative?.chapterSettings?.autoEnabled!==true){mark('disabled');return;}
      if(headOf(run)!==commitId){mark('head_changed');return;}
      const failure=this.automaticSummaryFailures.get(runId);
      if (this.modelRouting?.plan) {
        const plan=await this.modelRouting.plan(run);
        dispatchedRoute=hash(['chapter_analysis','chapter_summary'].map(stage=>plan.routes[stage]?.requested??null));
      }
      if (failure) {
        if (!failure.dispatchedRoute || !dispatchedRoute || failure.dispatchedRoute===dispatchedRoute) {mark('held_after_failure');return;}
        this.automaticSummaryFailures.delete(runId);
      }
      // One natural-boundary operation after a committed player turn. Never
      // scan/backfill old chapters on create/read/reconnect/settings save.
      // Existing explicit legacy API only. No second grant gates the normal
      // persisted main-switch path, and it never calls rolling summary.
      const catchup=this.writerSummaryArmed.has(runId)?this.automaticSummaryRequest(run):null;
      if(catchup){const result=await this.summaryStart(catchup);if(result.status!=='completed')fail(result.code??'AUTOMATIC_SUMMARY_INCOMPLETE');return;}
      if(!(this.writerSummaryArmed.has(runId)?legacyChapterEligibility(run):chapterEligibility(run)).eligible){mark('not_eligible');return;}
      mark('dispatched');
      await this.chapterStart('chapterAuto',{runId,operationId:`chapter-auto-${hash({commitId,consent:run.narrative.chapterSettings.operationId}).slice(0,40)}`,expectedVersion:run.version,expectedHead:headOf(run)});
    }).catch(error=>{
      if(['RUN_BUSY','HISTORY_HEAD_CONFLICT','VERSION_CONFLICT'].includes(error.code)){mark('busy_or_stale');return this.deferIfSettlementPending(runId);}
      this.disarmAutomatic(runId,error);
      this.automaticSummaryFailures.get(runId).dispatchedRoute=dispatchedRoute;
      mark('dispatch_failed');
    });
    this.chapterBackground??=new Set();this.chapterBackground.add(work);this.chapterScheduling.set(runId,(this.chapterScheduling.get(runId)??0)+1);
    work.finally(()=>{this.chapterBackground.delete(work);const n=(this.chapterScheduling.get(runId)??1)-1;if(n>0)this.chapterScheduling.set(runId,n);else this.chapterScheduling.delete(runId);});
  }
  async chapterClose(request,signal){
    this.requireRun(request.runId);safeId(request.operationId);
    const run=await this.engine.store.read(request.runId);
    if(run.chapterSettlement){
      if(run.chapterSettlement.last?.retryIds.includes(request.operationId))return settlementStatus(run);
      if(run.version!==request.expectedVersion||headOf(run)!==request.expectedHead)fail('VERSION_CONFLICT','Chapter sources changed; refresh before closing.');
      if(typeof request.title!=='string'||!request.title.trim()||request.title.length>200)fail('INVALID_CHAPTER_TITLE','Enter a bounded chapter title.');
      if(run.chapterSettlement.active)fail('CHAPTER_SETTLEMENT_REQUIRED','Complete the current chapter settlement first.');
      const startTurn=(run.narrative?.chapters.filter(c=>c.current&&c.status==='completed').at(-1)?.endTurn??0)+1,endTurn=run.turns.length;
      if(endTurn<startTurn)fail('CHAPTER_RANGE_EMPTY','The next chapter has no committed story yet.');
      await beginSettlement(this.engine.store,request.runId,{candidate:{startTurn,endTurn},mode:'manual',title:request.title,expectedHead:headOf(run),signal});
      this.launchRequiredChapterSettlement(request.runId,{retryId:request.operationId});
      return settlementStatus(await this.engine.store.read(request.runId));
    }
    return this.auxiliaryMutation(request,async()=>{const result=await closeChapter(this.engine,{...request,signal});await this.refreshRuns();return result;});
  }
  async historyMutation(action,request,signal){
    this.requireRun(request.runId);safeId(request.operationId);
    if(action==='rollback'&&request.confirmation!=='rollback-last-committed-turn')fail('HISTORY_CONFIRMATION_REQUIRED','Confirm removal of the last committed turn.');
    this.assertMutationAvailable(request.runId,request[JOB_OWNER]);
    const controller=new AbortController(),owner={runId:request.runId,operationId:request.operationId,requestId:request.requestId??null,attemptId:null};
    this.running.set(request.runId,controller);this.activeOperations.set(request.runId,owner);
    const progress={...owner,stage:action,status:'pending',sequence:0,events:[]};this.progressByRun.set(request.runId,progress);
    try{
      const result=await this.engine[action]({...request,chapterContextEnabled:undefined,signal:signal?AbortSignal.any([signal,controller.signal]):controller.signal,onProgress:event=>{owner.attemptId=event.attemptId;Object.assign(progress,event,{operationId:request.operationId});progress.events.push({...event,provisional:true});if(progress.events.length>100)progress.events.shift();}});
      Object.assign(progress,{status:result.status,stage:action,version:result.version});
      if(this.illustration&&['regenerate','rollback'].includes(action)){void this.engine.store.read(request.runId).then(run=>this.illustration.retire(run)).catch(()=>{});}
      if(action==='regenerate'&&result.status==='committed'){const fresh=await this.engine.store.read(request.runId);const turn=fresh.turns.find(t=>t.commitId===result.commitId);if(turn){this.dialogueTags?.schedule(fresh,turn);this.illustration?.schedule(fresh,turn);}await this.ensureRequiredChapterSettlement(request.runId).catch(()=>{});this.scheduleChapterAfterTurn(request.runId,result.commitId);}
      await this.refreshRuns();await this.persist().catch(()=>{});
      return {...publicTurnResult(result,result.storyClock?await this.engine.store.read(request.runId):undefined),...Object.fromEntries(['kind','operationId','head','retiredCommitId','retiredBy','retiredAtVersion'].filter(k=>result[k]!==undefined).map(k=>[k,result[k]]))};
    }catch(error){Object.assign(progress,{status:controller.signal.aborted?'cancelled':'failed',lastFailure:safeFailure(error,action)});throw error;}
    finally{if(this.activeOperations.get(request.runId)===owner){this.running.delete(request.runId);this.activeOperations.delete(request.runId);}}
  }
  requireSaveAuthority(action,request,authority){
    if(authority?.allowPrivateSaves!==true||!authority.principal||request.acknowledgement!==`${action}-private-run-data`)fail('SAVE_AUTHORIZATION_REQUIRED','Explicit operator acknowledgement of private Run data is required.');
  }
  async exportPortableRun(request,authority,signal){
    if(!authority?.principal||authority.allowPrivateSaves!==true||request.acknowledgement!=='export-private-script-asset')fail('PORTABLE_AUTHORIZATION_REQUIRED','完整劇本可能含作者幕後設定；請確認後再匯出。');
    if(typeof authority.serializePortableScript!=='function')fail('PORTABLE_UNAVAILABLE','請啟用 Card Studio 與舞台 Suite。');
    this.requireRun(request.runId);signal?.throwIfAborted();
    const run=await this.engine.store.read(request.runId);
    let fixed=run.snapshot;
    if(run.scriptId){
      let saved;
      try{saved=await this.scripts.read(run.scriptId);}catch(error){if(error.code!=='SCRIPT_NOT_FOUND')throw error;}
      if(saved){
        if(saved.scriptHash!==run.scriptHash||!sameCardScope(snapshotCardScope(saved.snapshot),snapshotCardScope(run.snapshot)))fail('PORTABLE_SCRIPT_SOURCE','固定劇本來源不一致，未匯出。');
        fixed=saved.snapshot;
      }
    }
    const payload=payloadFromSnapshot(fixed);
    signal?.throwIfAborted();
    return authority.serializePortableScript({payload,format:request.format,coverBase64:request.coverBase64,cardId:fixed.cardId,revision:fixed.revision});
  }
  async portablePayloadFromStudio({scriptId,scriptHash,authoringSessionId,generation,cardScope,signal}){
    signal?.throwIfAborted();this.validateOwner(authoringSessionId,generation);
    const row=await this.scriptForScope(scriptId,cardScope);
    if(scriptHash!==undefined&&row.scriptHash!==scriptHash)fail('SCRIPT_VERSION_CONFLICT');
    return {payload:payloadFromSnapshot(row.snapshot),cardId:row.snapshot.cardId,revision:row.snapshot.revision};
  }
  validatePortableFromStudio({payload,authoringSessionId,generation,signal}){
    this.validateOwner(authoringSessionId,generation);signal?.throwIfAborted();return validatePortableScript(payload);
  }
  publishPortableFromStudio({payload,authoringSessionId,generation,documentId,revision,cardSha256,requestId,signal}){
    const snapshot=snapshotFromPayload(payload,{cardId:documentId,revision,cardSha256});
    return this.publishFromStudio({snapshot,authoringSessionId,generation,requestId,signal});
  }
  async exportRun(request,authority,signal){
    this.requireSaveAuthority('export',request,authority);this.requireRun(request.runId);
    if(this.mutationBusy(request.runId))fail('RUN_BUSY','Wait for the Run operation to finish.');
    return this.engine.store.withRunLock(request.runId,async()=>{signal?.throwIfAborted();const run=await this.engine.store.read(request.runId);const style=await this.engine.proseStyle(request.runId);const mode=await this.engine.writingMode(request.runId);const method=await readRunWritingMethod(this.engine.store,run);const bundle=encodeRunBundle({...run,...(style.revision>0?{proseStyle:style}:{}),...(mode.revision>0?{writingMode:mode}:{}),...(method.revision>0?{writingMethod:method}:{})});signal?.throwIfAborted();return bundle;},{signal});
  }
  async importRun(request,authority,signal){
    this.requireSaveAuthority('import',request,authority);signal?.throwIfAborted();
    const run=validateRunBundle(request.bundle);signal?.throwIfAborted();
    try{await this.engine.store.create(run,{signal});}
    catch(error){
      if(['RUN_EXISTS','RUN_BUSY'].includes(error.code))throw error;
      let recovered;try{recovered=await this.engine.store.read(run.runId);}catch{throw error;}
      if(hash(encodeRunBundle(recovered))!==hash(encodeRunBundle(run)))throw error;
    }
    await recoverNarrative(this.engine,run.runId);
    const restored=await this.engine.store.read(run.runId);
    this.engine.memory.clearCache?.();await this.refreshRuns();await this.persist().catch(()=>{});
    return {imported:true,runId:restored.runId,version:restored.version,head:restored.head};
  }
  diagnosticsGrant({runId,viewerId,acknowledgement},authority={}){
    this.requireRun(runId);safeId(viewerId);
    if(authority.allowPrivateDiagnostics!==true||!authority.principal||acknowledgement!=='show-private-character-context-for-this-run')fail('DIAGNOSTICS_AUTHORIZATION_REQUIRED','Explicit operator authorization is required for private diagnostics.');
    for(const [key,row] of this.diagnosticGrants)if(row.expiresAt<=this.now()||row.principal===authority.principal&&row.viewerId===viewerId)this.diagnosticGrants.delete(key);
    if(this.diagnosticGrants.size>=128)fail('DIAGNOSTICS_GRANT_LIMIT','Close old diagnostic views first.');
    const grantToken=randomUUID()+randomUUID(),expiresAt=this.now()+10*60*1000;
    this.diagnosticGrants.set(grantToken,{runId,viewerId,principal:authority.principal,expiresAt});
    return {runId,grantToken,expiresAt,scope:'operator-private'};
  }
  diagnosticGrantRow({runId,viewerId,grantToken},authority={}){
    this.requireRun(runId);const row=this.diagnosticGrants.get(grantToken);
    if(authority.allowPrivateDiagnostics!==true||!row||row.principal!==authority.principal||row.runId!==runId||row.viewerId!==viewerId||row.expiresAt<=this.now())fail('DIAGNOSTICS_DENIED','Private diagnostics grant is absent, expired, revoked, or belongs to another viewer/run.');
    return row;
  }
  async diagnosticsRead(request,authority,signal){
    signal?.throwIfAborted();
    const row=this.diagnosticGrantRow(request,authority);
    if(request.view==='character-cognition'){
      const canonical=await this.engine.store.read(request.runId);
      signal?.throwIfAborted();
      this.diagnosticGrantRow(request,authority);
      const scope={scope:'operator-private',expiresAt:row.expiresAt,sharedExportAllowed:false};
      const enabled=canonical.snapshot.characterCognitionSeeds?.performanceVersion===1;
      const actors=canonical.snapshot.characters.filter(a=>a.id!=='player');
      const actor=request.characterId===undefined?null:actors.find(a=>a.id===request.characterId);
      if(request.characterId!==undefined&&!actor)fail('UNKNOWN_CHARACTER','Character does not belong to this Run.');
      if(!actor)return {runId:canonical.runId,enabled,actors:actors.map(({id,name})=>({id,name})),diagnostics:scope};
      const {characterWorkspaceFor}=await import('../core/character-workspace.mjs');
      signal?.throwIfAborted();
      this.diagnosticGrantRow(request,authority);
      const view=characterWorkspaceFor(canonical,actor.id);
      const latest=canonical.characterWorkspaces?.[actor.id]?.revisions?.find(r=>r.id===view.revision);
      return {runId:canonical.runId,enabled,actor:{id:actor.id,name:actor.name},selfDescription:view.selfDescription,
        currentCognition:view.currentCognition??null,coverage:view.coverage,revision:view.revision,
        lastMaintenance:latest?{source:latest.source,previousRevision:latest.parent,delta:latest.cognitionDelta??null}:null,
        diagnostics:scope};
    }
    const run=await this.engine.inspect(request.runId);
    signal?.throwIfAborted();
    this.diagnosticGrantRow(request,authority);
    const canonical=await this.engine.store.read(request.runId);this.diagnosticGrantRow(request,authority);
    return {...run,...(canonical.characterWorkspaces?{characterWorkspaces:canonical.characterWorkspaces}:{}),...(canonical.chapterSettlement?{chapterSettlement:canonical.chapterSettlement}:{}),playerHistoryView:playerHistoryForView(run.playerHistory??[],{runId:run.runId,audience:'player-history'}),diagnostics:{scope:'operator-private',expiresAt:row.expiresAt,sharedExportAllowed:false}};
  }
  // R3 backstage: read-only, spoiler-inclusive, operator-trusted clients only.
  // Reads the canonical Run fresh and never writes, so opening it cannot change
  // any Agent cognition or story state.
  async backstageRead({runId,acknowledgement},authority={},signal){
    this.requireRun(runId);
    if(authority.allowPrivateDiagnostics!==true||!authority.principal||acknowledgement!=='show-backstage-spoilers')fail('BACKSTAGE_AUTHORIZATION_REQUIRED','Open the backstage from the trusted stage with the spoiler acknowledgement.');
    signal?.throwIfAborted();
    const {backstageView}=await import('../core/backstage-view.mjs');
    return backstageView(await this.engine.store.read(runId));
  }
  diagnosticsRevoke(request,authority){this.diagnosticGrantRow(request,authority);this.diagnosticGrants.delete(request.grantToken);return {runId:request.runId,revoked:true};}
  async startFromStudio({snapshot,authoringSessionId,generation,initialState,playerName,requestId,artwork,signal}){
    signal?.throwIfAborted();this.validateOwner(authoringSessionId,generation);
    const reviewedStoryHash=snapshot.hash;
    snapshot=normalizeStudioHandoffSnapshot(snapshot);
    const illustrationPin=artwork?this.prepareIllustrationPublication(snapshot,artwork,'draft-art-'+hash({snapshot:snapshot.hash,expectedHash:artwork.expectedHash}),reviewedStoryHash):null;
    if(playerName===undefined&&snapshot.card?.data&&snapshotCardScope(snapshot))return this.openings.prepare({snapshot,authoringSessionId,generation,initialState,requestId,illustrationPin,signal});
    const created=await this.createRun({snapshot,initialState,...(playerName!==undefined?{playerName}:{})});
    if(illustrationPin)this.illustration.service().pinRun(created.runId,illustrationPin);
    const binding=this.issueBinding(created.runId,authoringSessionId,generation);
    await this.persist();return {runId:created.runId,binding};
  }
  prepareIllustrationPublication(snapshot,artwork,publicationId,reviewedStoryHash=snapshot.hash){
    const svc=this.illustration?.service();if(!svc)fail('ILLUSTRATION_NOT_CONFIGURED');
    if(!artwork||artwork.workId!==snapshot.cardId||!(/^[a-f0-9]{64}$/.test(artwork.expectedHash??'')))fail('ILLUSTRATION_SOURCE_INVALID');
    if(reviewedStoryHash!==snapshot.hash&&reviewedStoryHash!==snapshot.source?.nativeHandoffCompatibility?.providerSnapshotHash)fail('ILLUSTRATION_PUBLICATION_STALE');
    const pub=svc.publish(artwork.workId,{publicationId,storyHash:reviewedStoryHash,expectedHash:artwork.expectedHash});
    return {publicationId,storyHash:reviewedStoryHash,expectedHash:pub.hash};
  }
  async publishFromStudio({snapshot,authoringSessionId,generation,requestId,review,artwork,signal}){
    signal?.throwIfAborted();this.validateOwner(authoringSessionId,generation);if(this.closing)fail('HOST_CLOSING');
    const fixed=normalizeStudioHandoffSnapshot(snapshot);if(!snapshotCardScope(fixed))fail('SCRIPT_CARD_SCOPE');
    validateInitialTemporal(fixed,materializeInitialState(fixed.stateBlueprint,fixed.initialState,fixed.characters).state);
    if(review!==undefined){
      assertFormalReadiness(fixed);
      if(!review||typeof review!=='object'||Array.isArray(review)||review.snapshotHash!==snapshot.hash||review.documentId!==fixed.cardId||review.revision!==fixed.revision||!['pending','completed','not_recorded'].includes(review.status))fail('SCRIPT_REVIEW_MISMATCH');
      if(review.status==='completed'&&(review.coverage!=='complete'||!['pass','needs_changes'].includes(review.verdict)||typeof review.receiptId!=='string'||!/^[a-f0-9]{64}$/.test(review.evidenceFingerprint??'')))fail('SCRIPT_REVIEW_MISMATCH');
      if(review.status!=='completed'||review.verdict!=='pass')fail('SCEAN_REVIEW_PENDING','目前版本沒有通過作品審閱。');
      // Compatibility promotion is deterministic and preserves the reviewed
      // provider hash. A different card/Preset/opening cannot reuse its review.
      const reviewedHash=fixed.source?.nativeHandoffCompatibility?.providerSnapshotHash??fixed.hash;
      if(reviewedHash!==review.snapshotHash)fail('SCRIPT_REVIEW_MISMATCH');
      review={...plain(review),publicationBinding:{reviewedSnapshotHash:review.snapshotHash,publishedSnapshotHash:fixed.hash,transform:fixed.source?.nativeHandoffCompatibility?.kind??'none'}};
    }
    if(artwork)this.prepareIllustrationPublication(fixed,artwork,this.scripts.identity(authoringSessionId,requestId),snapshot.hash);
    const work=this.scripts.publish({snapshot:fixed,authoringSessionId,generation,requestId,review,now:this.now(),signal});this.scriptSaves.add(work);
    try{return scriptSummary(await work);}finally{this.scriptSaves.delete(work);}
  }
  async publishedSnapshotFromStudio({authoringSessionId,generation,cardScope,snapshotHash,artworkHash,signal}){
    signal?.throwIfAborted();this.validateOwner(authoringSessionId,generation);
    if(!/^[a-f0-9]{64}$/.test(snapshotHash))fail('SCRIPT_REVIEW_MISMATCH');
    const rows=await this.scripts.list();signal?.throwIfAborted();this.validateOwner(authoringSessionId,generation);
    const row=rows.find(r=>r.sourceSessionId===authoringSessionId&&sameCardScope(cardScope,snapshotCardScope(r.snapshot))&&
      r.review?.publicationBinding?.reviewedSnapshotHash===snapshotHash&&r.review?.publicationBinding?.publishedSnapshotHash===r.snapshot.hash&&
      (artworkHash===undefined||this.illustration?.service()?.readPublication(r.scriptId)?.hash===artworkHash));
    return row?scriptSummary(row):null;
  }
  async scriptStatusFromStudio({authoringSessionId,generation,requestId,cardScope,signal}){
    signal?.throwIfAborted();this.validateOwner(authoringSessionId,generation);
    let row;try{row=await this.scripts.read(this.scripts.identity(authoringSessionId,requestId));}catch(error){if(error.code==='SCRIPT_NOT_FOUND')return {status:'not_committed',requestId};throw error;}
    if(!sameCardScope(cardScope,snapshotCardScope(row.snapshot)))fail('CARD_SCOPE_MISMATCH');
    return {status:'committed',...scriptSummary(row)};
  }
  async scriptForScope(scriptId,scope){const row=await this.scripts.read(scriptId);if(!sameCardScope(scope,snapshotCardScope(row.snapshot)))fail('CARD_SCOPE_MISMATCH');return row;}
  async readScriptFromStudio({scriptId,scriptHash,authoringSessionId,generation,cardScope,signal}){
    signal?.throwIfAborted();this.validateOwner(authoringSessionId,generation);const row=await this.scriptForScope(scriptId,cardScope);if(row.scriptHash!==scriptHash)fail('SCRIPT_VERSION_CONFLICT');
    return {scriptId,scriptHash,snapshot:plain(row.snapshot),review:plain(row.review)};
  }
  async startScriptFromStudio({scriptId,scriptHash,expectedRevision,authoringSessionId,generation,operationId,cardScope,signal}){
    this.validateOwner(authoringSessionId,generation);if(this.closing)fail('HOST_CLOSING');safeId(operationId);
    const row=await this.scriptForScope(scriptId,cardScope);
    if(scriptHash!==row.scriptHash||expectedRevision!==row.snapshot.revision)fail('SCRIPT_VERSION_CONFLICT');
    assertFormalReadiness(row.snapshot);
    if(row.review&&row.review.status!=='not_recorded'&&(row.review.status!=='completed'||row.review.verdict!=='pass'||row.review.coverage!=='complete'))fail('SCEAN_REVIEW_PENDING','目前版本沒有通過作品審閱。');
    // Preserve the immutable Script while each Run freezes its own opening and
    // exact entry Session. Source-card revision changes do not invalidate it.
    const snapshot=plain(row.snapshot);delete snapshot.hash;
    snapshot.source={...snapshot.source,script:{scriptId,scriptHash,sourceSessionId:row.sourceSessionId},authoring:{sessionId:authoringSessionId,generation}};
    const requestId='script-'+hash({authoringSessionId,operationId});
    const art=this.illustration?.service()?.readPublication(scriptId);
    if(art&&art.manifest.storyHash!==row.snapshot.hash&&art.manifest.storyHash!==row.snapshot.source?.nativeHandoffCompatibility?.providerSnapshotHash)fail('ILLUSTRATION_PUBLICATION_STALE');
    const illustrationPin=art?{publicationId:scriptId,storyHash:art.manifest.storyHash,expectedHash:art.hash}:null;
    const result=await this.openings.prepare({snapshot,authoringSessionId,generation,requestId,script:{scriptId,scriptHash,operationId},illustrationPin,signal});
    return {...result,scriptId,scriptHash};
  }
  async scriptAction(request,scope,authority,signal){
    if(!authority.requireCardScope||!scope)fail('CARD_CONTEXT_REQUIRED');
    if(request.action==='scriptList'){
      const runs=await this.scopedRuns(scope);return (await this.scripts.list()).filter(row=>sameCardScope(scope,snapshotCardScope(row.snapshot))).map(row=>({...scriptSummary(row),runCount:runs.filter(run=>run.scriptId===row.scriptId).length}));
    }
    if(request.action==='scriptStatus')return this.openings.scriptStatus(request,scope);
    if(request.action==='scriptGet'){const row=await this.scriptForScope(request.scriptId,scope);return {...scriptSummary(row),openings:savedOpenings(row.snapshot)};}
    if(!authority.principal)fail('SCRIPT_START_DENIED');
    const current=await authority.resolveCardScope(request.sessionId);if(!sameCardContext(scope,current))fail('CARD_CONTEXT_CHANGED');
    return this.startScriptFromStudio({...request,authoringSessionId:current.authoringSessionId,generation:current.generation,cardScope:current,signal});
  }
  validateOwner(session,generation){if(typeof session!=='string'||!session||session.length>256||!(typeof generation==='string'&&generation.length>0&&generation.length<=256||Number.isSafeInteger(generation)&&generation>=0))fail('INSPECTION_OWNER','Valid authoring identity and exact generation required.');}
  issueBinding(runId,authoringSessionId,generation){
    const row={binding:randomUUID()+randomUUID(),runId,authoringSessionId,generation,expiresAt:this.now()+this.bindingTtlMs,access:'read-only'};
    row.lifecycleRevision=this.metadata.runs.find(r=>r.runId===runId)?.lifecycleRevision??0;this.metadata.bindings.push(row);return row.binding;
  }
  bindingRow({runId,binding,authoringSessionId,generation},allowPriorGeneration=false){
    this.validateOwner(authoringSessionId,generation);
    const row=this.metadata.bindings.find(r=>equal(r.binding,binding));
    const current=this.metadata.runs.find(r=>r.runId===runId);
    if(!row||!current||(row.lifecycleRevision??0)!==(current.lifecycleRevision??0)||row.runId!==runId||row.authoringSessionId!==authoringSessionId||(!allowPriorGeneration&&row.generation!==generation)||row.expiresAt<this.now())fail('INSPECTION_DENIED','Inspection binding is missing, expired, or belongs to another run/session/generation.');
    return row;
  }
  async inspectFromStudio(request){request.signal?.throwIfAborted();this.bindingRow(request);if(request.cardScope)await this.assertRunCardScope(request.runId,request.cardScope);return this.inspect(request.runId);}
  async attachInspection({runId,priorBinding,authoringSessionId,generation,cardScope}){
    this.bindingRow({runId,binding:priorBinding,authoringSessionId,generation},true);
    if(cardScope)await this.assertRunCardScope(runId,cardScope);
    const binding=this.issueBinding(runId,authoringSessionId,generation);await this.persist();return {runId,binding};
  }
  async request(request,signal,authority={}){
    try{
      signal?.throwIfAborted();
      if(OPERATOR_READ_ACTIONS.has(request.action))requireReaderAuthority(request.action,authority);
      if(['playerDefaults','playerDefaultsSave'].includes(request.action))return {ok:true,value:await this.playerDefaultsAction(request,signal,authority)};
      if(['chapterDefaults','chapterDefaultsSave'].includes(request.action))return {ok:true,value:await this.chapterDefaultsAction(request,signal,authority)};
      // R7: which one-time stage tips this player has dismissed. UI preference only.
      if(request.action==='guideState')return {ok:true,value:{seen:[...this.metadata.guideSeen]}};
      if(request.action==='guideSeen'){
        if(!authority.principal||authority.allowGlobalSettings!==true)fail('PLAYER_SETTINGS_DENIED');
        if(typeof request.id!=='string'||!/^[a-z][a-z0-9-]{1,40}$/.test(request.id))fail('GUIDE_INVALID');
        if(!this.metadata.guideSeen.includes(request.id)){if(this.metadata.guideSeen.length>=64)this.metadata.guideSeen.shift();this.metadata.guideSeen.push(request.id);await this.persist();}
        return {ok:true,value:{seen:[...this.metadata.guideSeen]}};
      }
      if(['agentModelCatalog','agentModelDefaults','agentModelDefaultsSave'].includes(request.action)){
        this.requireModelAuthority(authority);if(!this.modelRouting)fail('MODEL_ROUTING_UNAVAILABLE');
        if(request.action==='agentModelCatalog') {
          const value=request.selection ? {efforts:await this.modelRouting.efforts(request.selection.provider,request.selection.model,signal)} : await this.modelRouting.catalog();
          return {ok:true,value};
        }
        return {ok:true,value:request.action==='agentModelDefaults'?await this.modelRouting.status():await this.saveAgentModels({...request,scope:'@global'},signal)};
      }
      if(CHAPTER_SETTINGS_ACTIONS.has(request.action))return {ok:true,value:await this.chapterProviderAction(request,signal,authority)};
      let value;
      let scope,scopedRun;
      if(authority.requireCardScope){
        // Revocation only removes a token owned by this authenticated viewer;
        // it must still work after navigating away from its original card.
        if(request.action==='diagnosticsRevoke')return {ok:true,value:this.diagnosticsRevoke(request,authority)};
        if(request.action==='context'){
          // Status is a server-only explanation, never an alternative grant.
          // An archived source can be explained without acquiring or reopening it.
          const observed=await authority.resolvePlaybackStatus?.(request.sessionId),playbackStatus=observed?{status:PLAYBACK_STATUSES.has(observed.status)?observed.status:'unavailable',...(typeof observed.authoringBindingRequired==='boolean'?{authoringBindingRequired:observed.authoringBindingRequired}:{})}:null;
          scope=playbackStatus&&playbackStatus.status!=='available'?null:await authority.resolveCardScope?.(request.sessionId)??null;
          return {ok:true,value:{cardScope:scope,...playbackStatus?{playbackStatus}:{}}};
        }
        scope=await authority.resolveCardScope?.(request.sessionId)??null;
        if(request.action!=='capabilities'&&request.action!=='models'){
          if(!scope){if(['list','runRecycleList','scriptList'].includes(request.action))return {ok:true,value:[]};fail('CARD_CONTEXT_REQUIRED','請在目前對話的 Card Studio 選取一張卡，再開啟舞臺。');}
          if(!sameCardContext(scope,request.cardScope))fail('CARD_CONTEXT_CHANGED','目前對話或卡片已變更，請重新整理舞臺。');
          if(request.runId)scopedRun=await this.assertRunCardScope(request.runId,scope,{includeTrashed:LIFECYCLE_ACTIONS.has(request.action)});
          // New Runs use Studio's existing saved-revision/lease handoff only.
          if(request.action==='create')fail('CARD_SCOPED_STUDIO_REQUIRED','請透過目前卡片的 Studio 交接已保存版本，建立新局。');
          if(request.action==='importRun'){
            this.requireSaveAuthority('import',request,authority);
            const imported=validateRunBundle(request.bundle);
            if(!sameCardScope(scope,snapshotCardScope(imported.snapshot)))fail('CARD_SCOPE_MISMATCH','備份不屬於目前卡片，未匯入。請回 Studio 選取對應卡片。');
          }
        }
      }
      if(request.runId&&RUN_MUTATIONS.has(request.action)){
        const revision=scopedRun?.recycle?.revision??this.metadata.runs.find(row=>row.runId===request.runId)?.lifecycleRevision??0;
        if(revision>0&&request.expectedLifecycleRevision!==revision)fail('RUN_LIFECYCLE_CHANGED','副本已恢復，請重新讀取後操作；舊頁面的寫入不會自動重送。');
        if(this.auxRunning.get(request.runId)?.kind==='run-lifecycle')fail('RUN_BUSY');
      }
      switch(request.action){
        case 'inspirationSettings':case 'inspirationSettingsSave':{
          this.requireRun(request.runId);
          if(!authority.principal||authority.allowGlobalSettings!==true)fail('TRUSTED_CLIENT_REQUIRED');
          const service=this.engine.inspiration;
          if(!service)fail('INSPIRATION_UNAVAILABLE');
          if(request.action==='inspirationSettings'){value=await service.status(request.runId);break;}
          this.assertMutationAvailable(request.runId);
          try{value=await service.configure(request.runId,{mode:request.mode,interval:request.interval,expectedRevision:request.expectedRevision,loreEnabled:request.loreEnabled,expectedLookupRevision:request.expectedLookupRevision,contextual:request.contextual});}
          catch(error){fail(/^INSPIRATION_[A-Z_]+$/.test(error.message)?error.message:'INSPIRATION_SETTINGS_FAILED');}
          break;
        }
        case 'readerPerformance':{
          requireReaderAuthority('settlementBody',authority);
          const row=this.jobs.ledger.records.findLast(r=>r.runId===request.runId&&r.operationId===request.operationId&&r.requestId===request.requestId);
          const live=this.progressByRun.get(request.runId);
          const attempt=row?.attemptId??(live?.operationId===row?.operationId?live?.attemptId:null);
          const metrics=readerMetrics(request.metrics);
          const admissionOnly=metrics&&request.attemptId==null&&Object.entries(metrics).every(([k,v])=>v==null||['sent','receipt','failed','cancelled','retryRequested'].includes(k));
          if(!row||!scopedRun||request.lifecycle!==(scopedRun.recycle?.revision??0)||!metrics||(!admissionOnly&&(!attempt||attempt!==request.attemptId)))fail('PERFORMANCE_BINDING');
          const page=typeof request.pageId==='string'&&/^[a-f0-9-]{36}$/.test(request.pageId)?request.pageId:null;
          const milestone=metrics.chapterReleased!=null?'unlocked':metrics.failed!=null?'failed':metrics.cancelled!=null?'cancelled':metrics.retryRequested!=null?'retry':metrics.canonicalDisplayed!=null||metrics.inputReady!=null||metrics.chapterWaiting!=null?'canonical':metrics.previewDisplayed!=null?'preview':'submit';
          const reportedAttempt=admissionOnly?null:attempt;
          const key=[row.operationId,reportedAttempt,request.lifecycle,page,milestone].join('/');
          if(!this.readerPerformanceSeen.has(key)){
            this.readerPerformanceSeen.set(key,true);
            if(this.readerPerformanceSeen.size>1024)this.readerPerformanceSeen.delete(this.readerPerformanceSeen.keys().next().value);
            const headTurn=scopedRun.turns.at(-1);
            this.performanceReceipts.add('reader',{...row,attemptId:reportedAttempt},{clock:'page_relative_ms',page,lifecycle:request.lifecycle,milestone,turn:headTurn?.requestId===row.requestId?headTurn.turn:null,...metrics});
          }
          value={received:true};break;
        }
        case 'settlementBody':value=await this.savedSettlementBody(request);break;
        case 'worldRoutineRead':this.requireRun(request.runId);value=await this.worldRoutine.read(request,authority);break;
        case 'playerNotes':case 'playerNoteAdd':case 'playerNoteDelete':{this.requireRun(request.runId);
          if(request.action==='playerNoteDelete'){value=await deletePlayerNote(this.engine.store,request.runId,request.noteId,{expectedLifecycleRevision:request.expectedLifecycleRevision});break;}
          const run=await this.engine.store.read(request.runId);
          value=request.action==='playerNotes'?await playerNotes(this.engine.store,run):await addPlayerNote(this.engine.store,run,{commitId:request.commitId,excerpt:request.excerpt,memo:request.memo??''});break;}
        case 'playerPins':case 'playerPinAdd':case 'playerPinRemove':{this.requireRun(request.runId);
          if(request.action==='playerPinRemove'){value=await removePlayerPin(this.engine.store,request.runId,request.pinId,{expectedLifecycleRevision:request.expectedLifecycleRevision});break;}
          if(request.action==='playerPinAdd'){value=await addPlayerPin(this.engine.store,request.runId,{commitId:request.commitId,index:request.index,expectedLifecycleRevision:request.expectedLifecycleRevision});break;}
          value=await playerPins(this.engine.store,await this.engine.store.read(request.runId));break;}
        case 'worldFeed':case 'worldFeedSeen':{this.requireRun(request.runId);if(!authority?.principal||authority.allowGlobalSettings!==true)fail('ROUTINE_READER_DENIED');
          if(request.action==='worldFeedSeen'){value=await markFeedSeen(this.engine.store,request.runId,{forumSequence:request.forumSequence,ids:request.ids??[],expectedLifecycleRevision:request.expectedLifecycleRevision});break;}
          const run=await this.engine.store.read(request.runId);value=worldFeed(run,await readFeedCursor(this.engine.store,request.runId));break;}
        case 'worldRoutinePulse':case 'worldRoutineRetry':case 'worldRoutineCancel':case 'diaryRequest':{if(!authority.principal||authority.allowGlobalSettings!==true||request.action==='diaryRequest'&&authority.allowPrivateDiagnostics!==true)fail('WORLD_ROUTINE_DENIED');this.requireRun(request.runId);value=request.action==='worldRoutinePulse'?await this.worldRoutine.drain({...request,signal}):request.action==='worldRoutineRetry'?await this.worldRoutine.retry(request,authority):request.action==='worldRoutineCancel'?await this.worldRoutine.cancelPending(request,authority):await this.worldRoutine.diaryRequest(request);break;}
        case 'scriptList':case 'scriptGet':case 'scriptStart':case 'scriptStatus':value=await this.scriptAction(request,scope,authority,signal);break;
        case 'playerCollaboration':case 'architectRead':case 'ownerWorldbook':value=await this.playerReaders.read(request,signal,authority,scope);break;
        case 'runRecycleList':case 'runLifecycleStatus':case 'runTrash':case 'runRestore':{const work=this.runLifecycleAction(request,signal,authority,scope);this.lifecycleSaves??=new Set();this.lifecycleSaves.add(work);try{value=await work;}finally{this.lifecycleSaves.delete(work);}break;}
        case 'agentModels':case 'agentModelsSave':
          this.requireModelAuthority(authority);this.requireRun(request.runId);if(!this.modelRouting)fail('MODEL_ROUTING_UNAVAILABLE');
          value=request.action==='agentModels'?await this.modelRouting.status(request.runId):await this.saveAgentModels({...request,scope:request.runId},signal);break;
        case 'compassView':case 'compassReveal':case 'compassGenerate':case 'compassAdopt':case 'compassClear':case 'compassBlind':
          if(!authority.principal||authority.allowGlobalSettings!==true)fail('PLAYER_ACTION_DENIED');
          this.requireRun(request.runId);
          value=request.action==='compassGenerate'?await this.playerIdeas(request,signal):await compassAction(this.engine,request,signal);break;
        case 'playerIdeas':
          if(!authority.principal||authority.allowGlobalSettings!==true)fail('PLAYER_ACTION_DENIED','請由已授權的舞臺操作取得想法。');
          value=await this.playerIdeas(request,signal);break;
        case 'playerWorldbook':case 'playerRecap':{
          this.requireRun(request.runId);const run=await this.engine.store.read(request.runId);
          value=(request.action==='playerWorldbook'?playerWorldbook:playerRecap)(run,request);break;
        }
        case 'presentation':case 'presentationSource':case 'presentationPreview':case 'presentationApply':case 'presentationRestore':{
          if(!authority.principal||authority.allowGlobalSettings!==true)fail('PRESENTATION_DENIED','面板設定只供已驗證的舞臺操作者使用。');
          this.requireRun(request.runId);if(!this.presentations||this.closing)fail('PRESENTATION_UNAVAILABLE');
          if(request.action==='presentationSource'){
            if(!authority.resolvePresentationSource)fail('PRESENTATION_SOURCE_UNAVAILABLE');
            const run=await this.engine.store.read(request.runId),source=await authority.resolvePresentationSource(request.sessionId,scope,signal,request.runId);
            if(!source?.frontend||source.source?.documentId!==run.snapshot.cardId)fail('PRESENTATION_SOURCE_UNAVAILABLE');
            value={...source,runId:run.runId,snapshotHash:run.snapshot.hash,canonical:{version:run.version,head:run.head??null}};break;
          }
          if(request.action==='presentation'){value=await this.presentations.view(request);break;}
          if(request.action==='presentationPreview'){
            let source=request.source;
            if(source){
              if(!authority.resolvePresentationSource)fail('PRESENTATION_SOURCE_UNAVAILABLE');
              const actual=await authority.resolvePresentationSource(request.sessionId,scope,signal,request.runId);
              if(actual.source.documentId!==source.documentId||actual.source.revision!==source.revision||hash(actual.frontend)!==hash(request.frontend))fail('PRESENTATION_SOURCE_CHANGED','工作卡已更新，請重新讀取面板。');
              source=actual.source;
            }
            value=await this.presentations.preview({...request,source,signal});break;
          }
          const work=this.presentations[request.action==='presentationApply'?'apply':'restore']({...request,signal});
          this.presentationSaves.add(work);try{value=await work;}finally{this.presentationSaves.delete(work);}break;
        }
        case 'capabilities':value=this.capabilities();break;
        case 'list':value=authority.requireCardScope?await this.scopedRuns(scope):await this.refreshRuns();break;
        case 'openingPrepare':case 'openingOffer':case 'openingStart':case 'openingCancel':
          if(!authority.requireCardScope||!scope)fail('CARD_CONTEXT_REQUIRED','選開場需要目前對話已選取的 Studio 卡片。');
          value=request.action==='openingPrepare'?await this.openings.reopen(request,scope,()=>authority.resolveCardScope(request.sessionId),signal):request.action==='openingOffer'?this.openings.get(scope):request.action==='openingCancel'?await this.openings.cancel(request,scope):await this.openings.start(request,scope,()=>authority.resolveCardScope(request.sessionId),signal);break;
        case 'playerBind':value=await this.auxiliaryMutation(request,()=>bindPlayerIdentity(this.engine,{...request,signal}));await this.refreshRuns();break;
        case 'progress':value=await this.progress(request.runId);break;
        case 'operationSubmit':value=await this.jobs.submit(request,signal);break;
        case 'operationStatus':value=await this.jobs.status(request);break;
        case 'notificationWatch':value=await this.notifications.watch(request);break;
        case 'notificationStatus':value=await this.notifications.status(request);break;
        case 'notificationClaim':value=await this.notifications.claim(request);break;
        case 'notificationTarget':value=await this.notifications.target(request);break;
        case 'notificationStop':value=await this.notifications.stop(request);break;
        case 'draftSave':value=await this.draftSave(request);break;
        case 'draftGet':value=await this.draftGet(request.runId,request.viewerId);break;
        case 'create':value=await this.createRun(request);break;
        case 'turn':if(request.stageAttemptId!==undefined||request.resumeAttemptId!==undefined||request.stageCrashReconciled!==undefined||request.stageRecoveryAction!==undefined)fail('STAGE_RESUME_REQUIRED');value=await this.turn({...request,signal});break;
        case 'rollback':value=await this.historyMutation('rollback',request,signal);break;
        case 'regenerate':value=await this.historyMutation('regenerate',request,signal);break;
        case 'portableExport':value=await this.exportPortableRun(request,authority,signal);break;
        case 'exportRun':value=await this.exportRun(request,authority,signal);break;
        case 'importRun':value=await this.importRun(request,authority,signal);break;
        case 'cancel':value=request.sourceAttemptId===undefined?this.cancel(request):await this.jobs.declineStageResume(request);break;
        case 'illustrationView':case 'illustrationImage':case 'illustrationSettings':case 'illustrationRequest':case 'illustrationRetry':case 'illustrationRemove':case 'illustrationOverride':{
          if(!authority.principal||authority.requireCardScope!==true||authority.allowGlobalSettings!==true)fail('ILLUSTRATION_DENIED');
          this.requireRun(request.runId);
          const run=scopedRun?.runId===request.runId?scopedRun:await this.engine.store.read(request.runId);
          const illustration=this.illustration;
          if(request.action==='illustrationView'){
            if(!illustration){value={settings:{mode:'off'},available:false,rows:[]};break;}
            const ids=request.commitIds??[];if(!Array.isArray(ids)||ids.length>100)fail('ILLUSTRATION_PAGE_LIMIT');
            const want=new Set(ids.map(safeId));value=await illustration.projection(run,run.turns.filter(t=>want.has(t.commitId)));break;
          }
          if(!illustration)fail('ILLUSTRATION_NOT_CONFIGURED');
          if(request.action==='illustrationImage'){value=await illustration.image(run,request.id);break;}
          if(request.action==='illustrationRemove'){value=await illustration.remove(run,request.id);break;}
          if(request.action==='illustrationSettings'){value=await illustration.setSettings(run.runId,request);break;}
          if(request.action==='illustrationOverride'){value=await illustration.override(run,request);break;}
          if(this.mutationBusy(run.runId))fail('RUN_BUSY');
          if(request.action==='illustrationRetry'){value=await illustration.retry(run,request);break;}
          value=await illustration.start(run,illustration.check(run,request),'manual',request.requestId);break;
        }
        case 'runView':value=await this.runView(request);break;
        case 'historySearch':case 'historyRead':case 'historyPage':value=await this.historyReadAction(request.action,request);break;
        case 'summaryStatus':value=await this.summaryStatus(request.runId);break;
        case 'summaryStart':value=await this.summaryStart(request,signal);break;
        case 'summaryCancel':value=this.summaryCancel(request);break;
        case 'chapterStatus':value=await this.chapterStatus(request);break;
        case 'chapterSettlementStatus': {
          const owner=request.observeOwner===true ? this.chapterRunning.get(request.runId) : null;
          if (owner?.requiredSettlement && owner.promise && !owner.readerWindowClosed) {
            this.requireRun(request.runId);
            await waitForChapterOwner(owner,signal);
            // Scope, run lifecycle, ownership and canonical data may have changed during the wait.
            return this.request({...request,observeOwner:false},signal,authority);
          }
          value=await this.chapterSettlementStatus(request);
          break;
        }
        case 'chapterSettlementRetry':value=await this.chapterSettlementRetry(request);break;
        case 'chapterSettings':value=await this.chapterSettings(request,signal);break;
        case 'chapterSummarize':case 'chapterAuto':value=await this.chapterStart(request.action,request,signal);break;
        case 'chapterCancel':value=this.chapterCancel(request);break;
        case 'chapterClose':value=await this.chapterClose(request,signal);break;
        case 'inspect':value=await this.inspect(request.runId);break;
        case 'diagnosticsGrant':value=this.diagnosticsGrant(request,authority);break;
        case 'diagnosticsRead':value=await this.diagnosticsRead(request,authority,signal);break;
        case 'backstageRead':value=await this.backstageRead(request,authority,signal);break;
        case 'diagnosticsRevoke':value=this.diagnosticsRevoke(request,authority);break;
        case 'writingMode':case 'writingModeSave':
          if(!authority.principal||authority.allowGlobalSettings!==true)fail('WRITING_MODE_DENIED','寫作方式只供已驗證的舞臺操作者使用。');
          this.requireRun(request.runId);if(this.closing)fail('HOST_CLOSING');
          if(request.action==='writingMode')value={...await this.engine.writingMode(request.runId),availability:await writingModeAvailability()};
          else{const work=this.engine.updateWritingMode({...request,signal});this.writingModeSaves??=new Set();this.writingModeSaves.add(work);try{value=await work;}finally{this.writingModeSaves.delete(work);}}break;
        case 'writingMethod':case 'writingMethodSave':case 'writingMethodLibrarySave':{
          if(!authority.principal||authority.allowGlobalSettings!==true)fail('WRITING_METHOD_DENIED','寫作方法只供已驗證的舞臺操作者使用。');
          this.requireRun(request.runId);if(this.closing)fail('HOST_CLOSING');
          const store=this.engine.store;
          if(request.action==='writingMethod'){
            const run=await store.read(request.runId);
            value={...await readRunWritingMethod(store,run),library:await writingMethodLibraryView(store)};
          }else{
            const work=request.action==='writingMethodSave'?saveRunWritingMethod(store,{...request,signal}):saveWritingMethod(store,{...request,signal});
            this.writingMethodSaves??=new Set();this.writingMethodSaves.add(work);
            try{value=await work;}finally{this.writingMethodSaves.delete(work);}
          }
          break;
        }
        case 'proseStyle':case 'proseStyleSave':case 'writingStylesImport':
          if(!authority.principal||authority.allowGlobalSettings!==true)fail('PROSE_STYLE_DENIED','文風設定只供已驗證的舞臺操作者使用。');
          this.requireRun(request.runId);if(this.closing)fail('HOST_CLOSING');
          if(request.action==='proseStyle'){const config=await this.engine.proseStyle(request.runId);value={...config,library:await writingStyleLibraryView(this.engine.store),selectionAvailability:await styleSelectionAvailability(this.engine.store,config.skill)};}
          else if(request.action==='writingStylesImport'){const work=importWritingStylePack(this.engine.store,{...request,signal});this.proseStyleSaves??=new Set();this.proseStyleSaves.add(work);try{value=await work;}finally{this.proseStyleSaves.delete(work);}}
          else{const work=this.engine.updateProseStyle({...request,signal});this.proseStyleSaves??=new Set();this.proseStyleSaves.add(work);try{value=await work;}finally{this.proseStyleSaves.delete(work);}}break;
        case 'banList':value=await this.auxiliaryMutation(request,async()=>publicInspection(await this.engine.updateBanList({runId:request.runId,banList:request.banList,expectedVersion:request.expectedVersion})));break;
        default:fail('ACTION','Unknown SCEAN operation.');
      }
      if(['runView','scriptGet'].includes(request.action)&&scope&&value?.sourceSessionId){
        // Navigation authority is current, even though provenance is immutable.
        // Missing/archived/unreadable or repurposed source Sessions never cause
        // a fallback to an arbitrary same-card conversation.
        let sourceScope,available=false;
        try{
          if(authority.resolveSourceSession){const target=await authority.resolveSourceSession(value.sourceSessionId,scope);available=target?.available===true&&target.authoringSessionId===value.sourceSessionId&&target.cardId===scope.cardId;}
          else{sourceScope=await authority.resolveCardScope(value.sourceSessionId);available=sameCardScope(scope,sourceScope)&&sourceScope.authoringSessionId===value.sourceSessionId;}
        }catch{}
        value={...value,sourceSessionAvailable:available};
      }
      return {ok:true,value};
    }catch(e){const failure=signal?.aborted?safeFailure({code:'CANCELLED'},'request'):e.sceanFailure??safeFailure(e,'request','SCEAN_ERROR');return {ok:false,error:failure,lastFailure:failure};}
  }
  async close(){this.closing=true;await this.illustration?.close();for(const timer of this.chapterAutoRetries.values())clearTimeout(timer);this.chapterAutoRetries.clear();for(const row of this.chapterDeferred.values())clearTimeout(row.timer);this.chapterDeferred.clear();await this.worldRoutine.close();await Promise.allSettled([...this.routingSaves,...this.scriptSaves,...[...this.openings.rows.values()].map(row=>row.promise).filter(Boolean),...(this.lifecycleSaves??[])]);for(const row of this.ideaJobs.values())row.controller.abort();await Promise.allSettled([...this.ideaJobs.values()].map(row=>row.promise));this.presentations?.close();await Promise.allSettled([...this.presentationSaves,...(this.proseStyleSaves??[]),...(this.writingModeSaves??[]),...(this.writingMethodSaves??[])]);this.chapterProviderSettings?.close();this.chapterAutoArmed.clear();this.writerSummaryArmed.clear();this.chapterContextArmed.clear();const chapterTasks=[...this.chapterRunning.values()].map(o=>o.promise);for(const {controller} of this.chapterRunning.values())controller.abort(Object.assign(new Error('Host closed.'),{code:'CANCELLED'}));for(const {controller} of this.summaryRunning.values())controller.abort();this.agentDiagnostics.rows.clear();this.diagnosticGrants.clear();for(const c of this.running.values())c.abort(Object.assign(new Error('SCEAN plugin unloaded.'),{code:'CANCELLED'}));await this.jobs.close();await Promise.allSettled([...chapterTasks,...(this.chapterBackground??[])]);}
}
