import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {compileStagePlayer} from '../scripts/stage-documents.mjs';
import {mountOutputModes} from '../isolated/web/output-modes-ui.mjs';
import {resolveWorkOutputMode,readModelSettings,validateOutputModes,validateRoutePin} from '../core/model-routing.mjs';
import {AgentModelRouting} from '../plugin/agent-models.mjs';

const mkFixture=async t=>{
  const root=await fs.mkdtemp(path.join(tmpdir(),'scean-output-modes-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const run={runId:'test-run',version:0,head:null,snapshot:{hash:'snapshot'}};
  const store={root,runDir:id=>path.join(root,id),read:async()=>run,
    retrySharingViolation:fn=>fn(),withRunLock:(_,fn)=>fn(),
    atomic:async(file,value)=>{await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,JSON.stringify(value));}};
  const routing=new AgentModelRouting({store,llm:{listProviders:()=>[{id:'provider'}],listModels:async()=>[{id:'model'}],resolveModelInfo:async()=>({})},agentDefaultModel:{currentSelection:async()=>({provider:'provider',model:'model'})}});
  const save=(scope,n,outputModes,roles={})=>routing.save({scope,roles,outputModes,expectedRevision:n,operationId:'save-'+scope.replace('@','')+'-'+n});
  return {routing,run,save,store};
};
test('work output modes inherit independently of models, pin through retries, and allow explicit Prompt Only override',async t=>{
  const {routing,run,save,store}=await mkFixture(t);
  const old=await routing.captureRoutes({run,requestId:'old-request'});
  assert.equal(Object.hasOwn(old,'outputModes'),false);
  assert.equal(resolveWorkOutputMode(old,'character_remember'),'prompt_only');
  const global=await save('@global',0,{writer:'json_object',character_remember:'json_schema'},{writer:{provider:'provider',model:'model'}});
  assert.equal(global.roles.character,null);
  assert.deepEqual(await readModelSettings(store,'@global'),global);
  assert.deepEqual(await save('@global',0,{writer:'json_object',character_remember:'json_schema'},{writer:{provider:'provider',model:'model'}}),global);
  await assert.rejects(save('@global',0,{writer:'prompt_only'},{writer:{provider:'provider',model:'model'}}),{code:'IDEMPOTENCY_CONFLICT'});
  await save(run.runId,0,{writer:'prompt_only',character_compaction:'json_object'});
  const status=await routing.status(run.runId);
  assert.equal(status.settings.roles.writer,null);
  assert.deepEqual(status.effective.writer,{provider:'provider',model:'model'});
  assert.equal(status.effectiveOutputModes.writer,'prompt_only');
  assert.equal(status.effectiveOutputModes.character_remember,'json_schema');
  assert.equal(status.outputModeSources.writer,'run');
  assert.equal(status.outputModeSources.character_remember,'global');
  assert.deepEqual(status.outputModeOptions.prose,['prompt_only']);
  assert.ok(status.outputModeOptions.chapter_summary.includes('json_schema'));
  for(const kind of ['architect','chapter_rerank','prose_repair','inspiration_plan','plot_compass'])assert.ok(status.outputModeOptions[kind].includes('json_schema'));
  const pin=await routing.captureRoutes({run,requestId:'new-request'});
  assert.equal(resolveWorkOutputMode(pin,'character_compaction'),'json_object');
  await save(run.runId,1,{writer:null,character_compaction:null});
  assert.equal(resolveWorkOutputMode(await routing.plan(run),'writer'),'json_object');
  assert.equal(resolveWorkOutputMode(await routing.captureRoutes({run,requestId:'new-request'}),'writer'),'prompt_only');
  assert.equal(resolveWorkOutputMode(await routing.captureRoutes({run,requestId:'old-request'}),'writer'),'prompt_only');
  assert.throws(()=>validateRoutePin({...pin,outputModes:{writer:'json_schema'}},{run,requestId:'new-request',kind:'turn'}),{code:'MODEL_ROUTE_PIN_CORRUPT'});
});
test('format-only save works without a catalog lookup for unchanged model and legacy saves preserve settings',async t=>{
  const {routing,save,store}=await mkFixture(t);
  const roles={writer:{provider:'provider',model:'model'}};
  await save('@global',0,undefined,roles);
  routing.llm.listModels=()=>{throw Error('Not required for unchanged model');};
  await save('@global',1,{writer:'json_schema'},roles);
  routing.llm.listModels=async()=>[{id:'model'}];
  await save('@global',2,undefined,roles);
  assert.deepEqual((await readModelSettings(store,'@global')).outputModes,{writer:'json_schema'});
  assert.throws(()=>validateOutputModes({writer:'typo'}),{code:'INVALID_MODEL_OUTPUT_MODE'});
  assert.throws(()=>validateOutputModes({unknown:'json_schema'}),{code:'INVALID_MODEL_OUTPUT_MODE'});
});
test('legacy compiles the output-mode selector; Stage v2 edits output modes in the settings center',async()=>{
  const bundle=await compileStagePlayer(path.resolve('.'));
  assert.match(bundle.html,/function mountOutputModes/);assert.match(bundle.html,/outputModes\.changes\(\)/);assert.match(bundle.html,/data|dataset\.outputWorkKind/);
  // UX 2.0: one home for output formats. Stage v2 no longer embeds the legacy
  // selector; the settings center Agent detail owns per-Agent output formats.
  assert.doesNotMatch(bundle.nextHtml,/function mountOutputModes/);
  assert.match(bundle.nextHtml,/function createSettingsCenter/);assert.match(bundle.nextHtml,/輸出格式 Structured Outputs/);assert.match(bundle.nextHtml,/outputModeOptions/);
  for(const html of [bundle.html,bundle.nextHtml]){
    assert.doesNotMatch(html,/\/\* (OUTPUT_MODES_UI|SETTINGS_CENTER) \*\//);
    for(const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g))assert.doesNotThrow(()=>new Function(script[1]));
  }
});

test('UI shows effective inherited labels, preserves other work settings and does not offer unavailable formats',()=>{
  class Tag{
    constructor(tag){this.tag=tag;this.children=[];this.dataset={};}
    append(...nodes){this.children.push(...nodes);}
    replaceChildren(){this.children=[];}
  }
  const view=mountOutputModes({createElement:tag=>new Tag(tag)},{global:true});
  view.setDisabled(true);
  view.render({settings:{outputModes:{writer:'json_object',post_stat:'prompt_only',oldButPreserved:'prompt_only'}},
    outputModeKinds:['writer','post_stat','prose'],
    effectiveOutputModes:{writer:'json_object',post_stat:'prompt_only',prose:'prompt_only'},
    outputModeSources:{writer:'global',post_stat:'global',prose:'default'},
    outputModeOptions:{prose:['prompt_only']}});
  const traverse=node=>[node,...node.children.flatMap(traverse)];
  const options=traverse(view.root).filter(node=>node.tag==='select');
  assert.equal(options.length,3);assert.ok(options.every(node=>node.disabled));
  assert.equal(options[0].children[1].value,'prompt_only');
  assert.deepEqual(options[2].children.map(node=>node.value),['','prompt_only']);
  assert.equal(view.changes(),undefined);
  view.setDisabled(false);assert.ok(options.every(node=>!node.disabled));
  options[0].value='';
  assert.deepEqual(view.changes(),{writer:null,post_stat:'prompt_only',prose:null,oldButPreserved:'prompt_only'});
});
