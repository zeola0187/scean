import {TypertRemoteService} from '@deepseek-ai/dsh-typert-protocol';
import {mkdir,writeFile,appendFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {hostname} from 'node:os';
import {resolveDshHome} from '@deepseek-ai/dsh-home-paths';
import {SceanEngine} from '../core/engine.mjs';
import {Memory} from '../core/memory.mjs';
import {DurableStore} from '../adapters/store.mjs';
import {ModelAdmission} from '../adapters/model-admission.mjs';
import {UsageLedger} from '../adapters/budget.mjs';
import {createOpenRouterEmbedding} from '../adapters/model.mjs';
import {SceanHost} from './host.mjs';
import {DialogueTagHost,createGoDialogueTransport} from './dialogue-tag-host.mjs';
import {configureForumMediumOverride} from './forum-medium-override.mjs';
import {createNativeModelPort} from './native-model.mjs';
import {sceanRemote} from './protocol.mjs';
import {VERSION} from './version.mjs';
import {auditSavedSnapshot} from '../authoring/compatibility-audit.mjs';
import {createChapterConfiguration} from './chapter-runtime.mjs';
import {AgentModelRouting} from './agent-models.mjs';

import {StageInspiration} from '../core/inspiration.mjs';
import {nativeInspirationProviders,inspirationContext} from './inspiration-providers.mjs';
import {readModelSettings} from '../core/model-routing.mjs';
import {getIllustrationService} from '../../illustration/index.mjs';

export const inject=['typert','llm','agentDefaultModel'];
export async function apply(ctx,config={}){
  const dataRoot=resolve(config.dataRoot??join(resolveDshHome(),'scean-mvp-0.7.1-milestone-d-final'));
  await mkdir(dataRoot,{recursive:true});
  const statusFile=join(dataRoot,'runtime-status.json');
  let embed,memoryEmbeddingFailure=null,chapterConfiguration,host;
  const status=async phase=>writeFile(statusFile,JSON.stringify({schemaVersion:1,plugin:'@local/dsh-scean',version:VERSION,forumMediumOverrideSupport:1,dialogueTagging:{mode:'background',provider:'opencode-go',model:'gpt-6-luna'},phase,directorContinuation:config.directorContinuation??'json',illustration:{hostConfigured:Boolean(config.illustration),sharedReady:Boolean(getIllustrationService(ctx))},host:hostname(),namespace:'scean',panel:'local-scean',client:'@local/dsh-scean',modelSelectionSource:config.modelSelection?'plugin':'dsh_current_selection',usageMode:'journal_only',localDollarLimit:null,localGenerationLimit:null,memory:{embeddingConfigured:typeof embed==='function',embeddingModel:typeof embed==='function'?'openrouter/nebius/qwen3-embedding-8b':null,retrieval:typeof embed==='function'?'embedding_bm25_rrf':'bm25',configurationFailure:memoryEmbeddingFailure,rerankConfigured:false,providerConnectivity:'not_probed'},backgroundModels:{rollingSummary:config.summaryEnabled===true,chapters:host?.chapterModelsEnabled??config.chapterModelsEnabled===true},chapterContext:{enabled:host?.chapterRetrievalEnabled??config.chapterRetrievalEnabled===true,embeddingConfigured:host?.engine.chapterRecall?.capabilities().embedding===true,configurationFailure:host?.chapterRetrievalEnabled&&!host?.engine.chapterRecall?.capabilities().embedding?'EMBEDDING_CONFIGURATION_MISSING':null,rerank:host?.chapterRetrievalEnabled?'shared_chapter_configuration':'disabled',tokenQuota:null,providerConnectivity:'not_probed',settingsRevision:host?.globalSettingsRevision??null},at:new Date().toISOString()},null,2));
  await status('initializing');
  // budgetPath is intentionally ignored: the historical budget ledger is evidence.
  const usageLedger=new UsageLedger(resolve(config.usagePath??join(dataRoot,'usage-a1.jsonl')));
  const admission=new ModelAdmission(config.modelConcurrency);
  const store=new DurableStore({root:join(dataRoot,'store')});
  const modelRouting=new AgentModelRouting({llm:ctx.llm,agentDefaultModel:ctx.agentDefaultModel,store,config,chapterSelection:async()=>{const status=await chapterConfiguration.settings.status({transport:false});return {...status.settings.rerank,revision:status.revision};}});
  ctx.on('llm/adapters-updated',()=>{modelRouting.epoch++;});
  const model=createNativeModelPort({llm:ctx.llm,agentDefaultModel:ctx.agentDefaultModel,routing:modelRouting,usageLedger,admission,selection:config.modelSelection,stageSelections:config.stageModelSelections,maxTokens:config.maxTokens,stageMaxTokens:config.stageMaxTokens,timeoutMs:config.timeoutMs,stageTimeoutMs:{writer:300000},technicalRetries:config.technicalRetries,promptCachePrefixRoute:config.promptCachePrefixRoute,directorContinuation:config.directorContinuation??'json'});
  if(config.enableExistingEmbedding===true){
    try{
      const rawEmbed=createOpenRouterEmbedding({usageLedger,admission,caseId:'native-scean-embedding'});
      embed=({texts,signal,kind,context})=>rawEmbed(texts,{signal,kind,context});
    }catch(error){
      if(error.code!=='EMBEDDING_CONFIGURATION_MISSING')throw error;
      memoryEmbeddingFailure=error.code;
    }
  }
  const memory=new Memory({embed,embeddingModel:embed?'openrouter/nebius/qwen3-embedding-8b':'disabled'});
  chapterConfiguration=createChapterConfiguration({ctx,config,dataRoot,usageLedger,admission,legacyNativeModel:model,modelRouting});
  const ideaModel=createNativeModelPort({llm:ctx.llm,agentDefaultModel:ctx.agentDefaultModel,usageLedger,admission,selection:config.modelSelection,maxTokens:4996,timeoutMs:60000,technicalRetries:0});
  const inspiration=new StageInspiration({store,provider:nativeInspirationProviders({generate:async request=>{
    const scope=request.context??{};
    if(scope.outputWorkKind!=='inspiration_plan'||!scope.runId)return ideaModel.generate({stage:'inspiration',...request});
    const [global,local]=await Promise.all([readModelSettings(store,'@global'),readModelSettings(store,scope.runId)]);
    return ideaModel.generate({stage:'inspiration',...request,context:{...scope,outputModes:{...global.outputModes,...local.outputModes}}});
  }}),contextForRun:(run,recent)=>({...inspirationContext(run,recent),structuredOutputScope:{runId:run.runId,requestId:'inspiration-'+(run.turns.at(-1)?.commitId??run.turns.length)}}),timeoutMs:145000});
  const dialogueTags=new DialogueTagHost({store,generate:createGoDialogueTransport({credential:async()=> (await ctx.get("credentials")?.resolve("OPENCODE_GO_API_KEY"))?.value}),onResult:async r=>{if(r)await appendFile(join(dataRoot,"dialogue-tags-usage.jsonl"),JSON.stringify({at:new Date().toISOString(),provider:"opencode-go",...r})+"\n","utf8");}});
  const engine=new SceanEngine({store,model,memory,inspiration,independentDialogueTagging:true,allowIndependentStatRequestOnSameModel:config.allowIndependentStatRequestOnSameModel===true,directorWorldbookLookup:({run})=>inspiration.loreEnabled(run.runId),recentWindow:config.recentWindow??6});
  configureForumMediumOverride(join(dataRoot,'host'));
  const illustrationOptions=config.illustration;
  // Dedicated opt-in planner; no tools, retries or Writer route changes.
  const planner=illustrationOptions?.plannerSelection?createNativeModelPort({llm:ctx.llm,agentDefaultModel:ctx.agentDefaultModel,usageLedger,admission,selection:illustrationOptions.plannerSelection,maxTokens:3600,timeoutMs:60000,technicalRetries:0}):null;
  const illustration=illustrationOptions?{shared:()=>getIllustrationService(ctx),planner:(planner?async ({system,packet,signal})=>(await planner.generate({stage:'illustration_plan',system,input:packet,signal})).text:null),config:illustrationOptions}:null;
  host=await new SceanHost({engine,modelRouting,dialogueTags,illustration,root:join(dataRoot,'host'),summaryEnabled:config.summaryEnabled===true,chapterModelsEnabled:config.chapterModelsEnabled===true,chapterRetrievalEnabled:config.chapterRetrievalEnabled===true,
    chapterProviderSettings:chapterConfiguration.settings,chapterRuntimeFactory:chapterConfiguration.runtimeFactory,onChapterConfigurationChanged:()=>status('ready'),chapterConcurrency:config.chapterConcurrency??2,maxConcurrentOperations:config.maxConcurrentOperations??4,performanceEnvironment:config.performanceEnvironment??(config.dataRoot==null?'player_runtime':'unspecified')}).init();
  // Credentials may become ready after this independently useful RP service.
  // Resolve them dynamically and apply an existing shared revision once ready.
  ctx.inject(['credentials'],async()=>{
    try{const saved=await chapterConfiguration.settings.status({transport:false});if(!host.closing&&(host.globalSettingsRevision===null||saved.revision>host.globalSettingsRevision))host.applyChapterProviderConfiguration(saved);await status('ready');}
    catch{ /* The settings UI reports its fixed storage error; saved RP stays readable. */ }
  });
  class SceanService extends TypertRemoteService {
    constructor(){super(ctx,'scean',{namespace:'scean'});}
    request(request,signal){
      // Compare the exact authenticated browser Peer; owner-shaped or API Peers are not UI authority.
      // Generic actions are not callable as Agent tools/commands or unscoped in-process requests.
      const peer=this.ctx.invocation?.peer;
      const connection=this.ctx.get('connection'),gateway=this.ctx.get('typertGateway');
      // rc.1 uses browserPeer; rc.2 used operator plus a Gateway-owned in-process fallback.
      const operator=connection?.browserPeer??connection?.operator??(typeof gateway?.operatorPeer==='function'?gateway.operatorPeer():undefined);
      if(!peer||peer!==operator)return {ok:false,error:{code:'TRUSTED_CLIENT_REQUIRED',message:'SCEAN control requires the authenticated operator connection.'}};
      // UI-only read projection. Never serialize provider settings or credentials.
      if(request.action==='models')return model.describe({signal}).then(info=>({ok:true,value:{mode:'native',source:'DSH authenticated host',selectionSource:info.selectionSource,requested:{provider:info.requested?.provider,model:info.requested?.model},capabilities:{contextWindow:info.capabilities?.contextWindow,outputLimit:info.capabilities?.outputLimit},modelSwitching:true}})).catch(()=>({ok:false,error:{code:'MODEL_DESCRIPTION_UNAVAILABLE',message:'目前無法讀取模型標籤；仍可閱讀已保存故事。'}}));
      return host.request(request,signal,{principal:peer,allowGlobalSettings:true,allowPrivateDiagnostics:true,allowPrivateSaves:true,requireCardScope:true,
        resolveCardScope:sessionId=>ctx.get('cardstudioSceanBridge')?.resolveSceanScope?.(sessionId),resolvePlaybackStatus:sessionId=>ctx.get('cardstudioSceanBridge')?.resolveSceanPlaybackStatus?.(sessionId),resolveSourceSession:(sessionId,scope)=>ctx.get('cardstudioSceanBridge')?.resolveSourceSession?.(sessionId,scope),resolvePresentationSource:(sessionId,scope)=>ctx.get('cardstudioSceanBridge')?.resolveSceanFrontendSource?.(sessionId,scope),serializePortableScript:ctx.get('cardstudioSceanBridge')?.serializePortableScript});
    }
    auditSavedSnapshot(input){return auditSavedSnapshot(input);}
    startFromStudio(request){return host.startFromStudio(request);}
    worksSummaryFromStudio(request){return host.worksSummaryFromStudio(request);}
    publishFromStudio(request){return host.publishFromStudio(request);}
    publishedSnapshotFromStudio(request){return host.publishedSnapshotFromStudio(request);}
    scriptStatusFromStudio(request){return host.scriptStatusFromStudio(request);}
    readScriptFromStudio(request){return host.readScriptFromStudio(request);}
    portablePayloadFromStudio(request){return host.portablePayloadFromStudio(request);}
    validatePortableFromStudio(request){return host.validatePortableFromStudio(request);}
    publishPortableFromStudio(request){return host.publishPortableFromStudio(request);}
    startScriptFromStudio(request){return host.startScriptFromStudio(request);}
    inspectFromStudio(request){return host.inspectFromStudio(request);}
    attachInspection(request){return host.attachInspection(request);}
    listDiagnosticRuns(request){return host.agentDiagnostics.list(request);}
    grantAgentDiagnosis(request){return host.agentDiagnostics.issue(request);}
    readAgentDiagnosis(request){return host.agentDiagnostics.read(request);}
    revokeAgentDiagnosis(request){return host.agentDiagnostics.revoke(request);}
  }
  new SceanService();
  ctx.typert.register({package:sceanRemote.package,face:'host',schemas:[],invocations:sceanRemote.descriptors});
  ctx.effect(()=>async()=>{inspiration.close();await inspiration.idle();await dialogueTags.close();await host.close();chapterConfiguration.settings.close();await status('inactive');},'scean host cleanup');
  await status('ready');
}
