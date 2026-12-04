import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DurableStore} from '../adapters/store.mjs';
import {syntheticLongrun} from '../fixtures/synthetic-longrun-d.mjs';
import {chapterEligibility,defaultChapterSettings,updateChapterSettings} from '../core/chapter-summary.mjs';
import {encodeRunBundle,validateRunBundle} from '../core/save-bundle.mjs';
import {compileStagePlayer} from '../scripts/stage-documents.mjs';

test('large thresholds round-trip without changing history or the new-run default',async t=>{
 const root=await mkdtemp(join(tmpdir(),'scean-chapter-ceiling-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const store=new DurableStore({root}),run=syntheticLongrun({turns:120,bodyRepeats:10});
 await store.create(run);
 const settings=tokenThreshold=>({tokenThreshold,autoEnabled:true,detail:'auto',bufferTurns:6});
 const save=async tokenThreshold=>{
  const before=await store.read(run.runId);
  return updateChapterSettings({store},{runId:run.runId,operationId:'ceiling-'+tokenThreshold,expectedVersion:before.version,expectedHead:before.head,settings:settings(tokenThreshold)});
 };
 for(const value of [32000,48000,100000]){
  await save(value);
  const persisted=await new DurableStore({root}).read(run.runId);
  assert.equal(persisted.narrative.chapterSettings.tokenThreshold,value);
  assert.deepEqual(persisted.turns,run.turns);
  assert.equal(persisted.head,run.head);
  assert.equal(chapterEligibility(persisted).eligible,chapterEligibility(persisted).uncompressedEstimatedTokens>=value);
  validateRunBundle(encodeRunBundle(persisted));
 }
 await assert.rejects(save(100001),{code:'INVALID_CHAPTER_SETTINGS'});
 assert.equal((await store.read(run.runId)).narrative.chapterSettings.tokenThreshold,100000);
 assert.equal(defaultChapterSettings().tokenThreshold,16000);
});

test('compiled Stage workshop and standalone form agree with the backend ceiling',async()=>{
 const root=fileURLToPath(new URL('../',import.meta.url));
 const {html}=await compileStagePlayer(root);
 const standalone=await readFile(join(root,'isolated/web/index.html'),'utf8');
 for(const source of [html,standalone])
  assert.match(source,/<input id="chapter-token-threshold"[^>]*max="100000"[^>]*value="16000"/);
 const app=await readFile(join(root,'isolated/web/app.mjs'),'utf8');
 for(const source of [html,app])assert.match(source,/settings\.tokenThreshold>100000/);
});
