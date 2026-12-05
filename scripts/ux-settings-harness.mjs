// UX 2.0 settings-center harness. Real SceanHost + real native bridge + the
// compiled Stage v2 document, with a synthetic scripted engine and a synthetic
// model catalog. No DSH SDK, no network, no paid model. Used by
// scripts/test-ux-settings-ui.py (Playwright) and for review screenshots.
import http from 'node:http';
import {mkdtemp,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {TemporalFixtureEngine as SceanEngine} from '../fixtures/temporal-fixture-engine.mjs';
import {DurableStore} from '../adapters/store.mjs';
import {Memory} from '../core/memory.mjs';
import {SceanHost} from '../plugin/host.mjs';
import {AgentModelRouting} from '../plugin/agent-models.mjs';
import {ChapterProviderSettings} from '../plugin/chapter-settings.mjs';
import {createNativeBridge} from '../plugin/player-native-bridge.mjs';
import {compileStagePlayer} from './stage-documents.mjs';
import {buildSavedSnapshot} from '../sources/card-studio/cardstudio-bundle/lib/scean-integration.js';

const root=fileURLToPath(new URL('..',import.meta.url)),port=Number(process.argv.find(a=>a.startsWith('--port='))?.slice(7)??8765);
const storage=new Map();globalThis.localStorage={getItem:k=>storage.has(k)?storage.get(k):null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
globalThis.dispatchEvent??=()=>true;globalThis.CustomEvent??=class{constructor(t,o){this.type=t;this.detail=o?.detail;}};
globalThis.sessionStorage=globalThis.localStorage;

const parent=join(root,'.test-data');await mkdir(parent,{recursive:true});const dir=await mkdtemp(join(parent,'ux-harness-'));
const model={describe:async()=>({capabilities:{contextWindow:128000,outputLimit:4096}}),async generate({stage,input}){
  if(stage==='director')return {text:JSON.stringify({handoffVersion:1,sceneIntent:'A quiet scripted handoff.',knownFacts:[],effectiveConstraints:[],expressedCommitmentsOrRefusals:[],characterPositions:[],unknowns:[]})};
  if(stage==='writer'&&process.env.SCEAN_UX_HOLD_WRITER==='1')await new Promise(r=>setTimeout(r,1800));
  if(stage==='character')return {text:JSON.stringify({adviceVersion:1,characterId:'guide',observable:{attitude:'calm',intent:''},publicUtterances:[],withheld:[],internal:{notes:[]},intendedDisclosures:[]})};
  if(stage==='adjudicate')return {text:'No new event.'};
  if(stage==='post_stat')return {text:JSON.stringify({contractVersion:2,stateChanges:[],memories:[]})};
  return {text:'霧從門縫裡擠進來。老人沒有回頭，只說：「信放桌上就好。」'};
}};
const store=new DurableStore({root:join(dir,'store')});
const engine=new SceanEngine({postBody:false,unconfiguredWritingMode:'single_writer',store,model,memory:new Memory()});
const catalog={'deepseek-official':[['deepseek-flash','DeepSeek Flash',['low','medium','high']],['deepseek-pro','DeepSeek Pro',['low','medium','high','max']]],'openrouter':[['qwen/qwen3-235b','Qwen3 235B',[]]],'deepseek-account':[]};
const llm={listProviders:()=>Object.keys(catalog).map(id=>({id,name:{'deepseek-official':'DeepSeek','openrouter':'OpenRouter','deepseek-account':'DeepSeek Account'}[id]})),
  async listModels(p){return (catalog[p]??[]).map(([id,name])=>({provider:p,id,name}));},
  async resolveModelInfo(p,m){const row=(catalog[p]??[]).find(r=>r[0]===m);if(!row)throw Object.assign(Error('UNKNOWN_MODEL'),{code:'UNKNOWN_MODEL'});return {provider:p,id:m,reasoning:{efforts:row[2].map(id=>({id,name:id}))}};}};
const current={provider:'deepseek-official',model:'deepseek-flash'};
const modelRouting=new AgentModelRouting({llm,agentDefaultModel:{currentSelection:()=>current},store,config:{workDefaults:{chapter_summary:{model:{provider:'openrouter',model:'qwen/qwen3-235b'},mode:'json_schema'}}}});
const records=new Map();const credentials={async readRecord(k){return structuredClone(records.get(k));},async modifyRecord(k,mutate){const next=await mutate(structuredClone(records.get(k)));if(next!==undefined)records.set(k,structuredClone(next));return structuredClone(next??records.get(k));}};
const chapterProviderSettings=new ChapterProviderSettings({credentials,scope:'ux-harness',environment:()=>undefined,nativeSelection:()=>current});
const host=await new SceanHost({engine,modelRouting,chapterProviderSettings,root:join(dir,'host')}).init();

const saved={id:'fog-harbor',type:'card',revision:0,sha256:'synthetic-saved-sha',card:{data:{name:'霧港夜信',description:'北方海岸的小港，燈塔守著霧夜。',personality:'寡言而謹慎。',scenario:'濃霧夜晚，新來的郵差把信送到燈塔。',first_mes:'霧比預報來得更早。\n\n塔門半開。一個瘦高的老人背對著你，正在擦燈罩。\n\n「收件人寫什麼？」',alternate_greetings:[],group_only_greetings:[],mes_example:'',creator_notes:'',system_prompt:'',post_history_instructions:'',extensions:{scean:{characters:[{id:'guide',name:'老陳',description:'燈塔守護人。',publicDescription:'燈塔守護人。',relationships:'',private:{secret:'他其實知道寄信人。'}}]}},character_book:{entries:[]}}}};
const snapshot=buildSavedSnapshot(saved);
const scope={provider:snapshot.source.provider,cardId:saved.id,authoringSessionId:'ux-session',generation:'ux-generation',savedRevision:0,savedSha256:saved.sha256};
const authority={principal:'synthetic-operator',allowGlobalSettings:true,allowPrivateSaves:true,allowPrivateDiagnostics:true,requireCardScope:true,resolveCardScope:async()=>scope};
const call=async request=>{const r=await host.request(request,undefined,authority);if(!r.ok)throw Object.assign(Error(r.error.message),r.error);return r.value;};
const bridge=createNativeBridge({call,getSessionId:()=>'ux-session',getViewerId:()=>'ux-viewer',selectPanel:async()=>{},onStageUi:()=>{},getStageUi:()=>'next',notifications:{capabilities:()=>({supported:true,permission:'default',enabled:true,backgroundEnabled:false}),configure:v=>v,enable:()=>({permission:'granted'}),watch:async()=>{},refresh:async()=>{}}});
await bridge.request('native.context');

// One saved Script and one started Run, both through the normal Studio handoff path.
await host.startFromStudio({snapshot,authoringSessionId:scope.authoringSessionId,generation:scope.generation}).catch(()=>{});
async function newRun(name,fresh=false){if(fresh)await host.startFromStudio({snapshot,authoringSessionId:scope.authoringSessionId,generation:scope.generation});const o=await call({action:'openingOffer',sessionId:'ux-session',cardScope:scope});return call({action:'openingStart',sessionId:'ux-session',cardScope:scope,offerId:o.offerId,cardId:o.cardId,revision:o.revision,snapshotHash:o.snapshotHash,openingIndex:0,playerName:name});}
let first=null;try{first=await newRun('林夏');}catch(e){console.error('seed run failed',e.code,e.message);}

const {nextHtml}=await compileStagePlayer(root);
const page=`<!doctype html><html><head><meta charset="utf-8"><title>SCEAN UX harness</title><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style></head><body>
<iframe id="stage" sandbox="allow-scripts allow-downloads allow-forms" src="/stage"></iframe>
<script>
const frame=document.getElementById('stage');let port;
frame.addEventListener('load',()=>{const ch=new MessageChannel();port=ch.port1;port.onmessage=async e=>{const m=e.data;if(m?.kind!=='request')return;
  try{const r=await fetch('/rpc',{method:'POST',body:JSON.stringify({action:m.action,payload:m.payload})}).then(r=>r.json());port.postMessage(r.ok?{kind:'response',id:m.id,ok:true,value:r.value}:{kind:'response',id:m.id,ok:false,error:r.error});}
  catch(err){port.postMessage({kind:'response',id:m.id,ok:false,error:{code:'CONNECTION_UNKNOWN',message:String(err)}});}};
  port.start();frame.contentWindow.postMessage({kind:'scean-native-connect'},'*',[ch.port2]);
  const dark=matchMedia('(prefers-color-scheme: dark)').matches;port.postMessage({kind:'presentation-environment',dark});
  const sel=new URLSearchParams(location.search).get('run');port.postMessage({kind:'context',runId:sel==='none'?null:${JSON.stringify(first?.runId??null)}});
});
</script></body></html>`;
http.createServer(async (req,res)=>{
  if(req.url.startsWith('/stage')){res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(nextHtml);return;}
  if(req.url==='/rpc'&&req.method==='POST'){let body='';for await(const c of req)body+=c;const {action,payload}=JSON.parse(body);
    try{const value=await bridge.request(action,payload??{});res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({ok:true,value:value??null}));}
    catch(e){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({ok:false,error:{code:e.code??'ERROR',message:e.message}}));}return;}
  if(req.url==='/debug/new-run'){try{const r=await newRun('第二位旅人',true);res.end(JSON.stringify({runId:r.runId,keys:Object.keys(r??{})}));}catch(e){res.end(JSON.stringify({error:e.code}));}return;}
  if(req.url.startsWith('/debug/run?')||req.url==='/debug/run'){const id=new URL(req.url,'http://x').searchParams.get('id')??first?.runId;try{const run=await store.read(id);res.end(JSON.stringify({chapterSettings:run.narrative?.chapterSettings,runId:id}));}catch(e){res.end(JSON.stringify({error:e.code}));}return;}
  if(req.url==='/debug/runs'){res.end(JSON.stringify(await store.listRuns()));return;}
  if(req.url==='/debug/routes'){const out={};for(const r of await store.listRuns()){const run=await store.read(r.runId);out[r.runId]=(await modelRouting.plan(run)).routes;}out['@global']=(await modelRouting.plan(null)).routes;res.end(JSON.stringify(out));return;}
  res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(page);
}).listen(port,'127.0.0.1',()=>console.log(JSON.stringify({ready:true,port,run:first?.runId??null,dir})));
