import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chapterSettlementPresentation,mountChapterSettlement} from '../isolated/web/chapter-settlement-ui.mjs';
import {compileStagePlayer} from '../scripts/stage-documents.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
test('settlement view labels status and denies all raw private diagnostic fields',()=>{
 const cast=[{id:'a',name:'石砥'},{id:'b',name:'苓舟'}];
 const res=chapterSettlementPresentation({blocked:true,status:'retry_required',chapter:{startTurn:2,endTurn:7},summary:{status:'completed',summary:'PRIVATE_TEST'},characters:[{characterId:'a',status:'ready',compactionStatus:'completed',result:'PRIVATE_TEST'},{characterId:'b',status:'failed',self:'PRIVATE_TEST'}],failure:{code:'MODEL_TIMEOUT',message:'PRIVATE_TEST'},retryable:true},cast);
 assert.deepEqual({...res,message:undefined},{heading:'章節整理 · 第 2–7 回合',progress:'等待重試',summary:'已完成',rows:[{name:'石砥',memory:'已完成',compaction:'已完成'},{name:'苓舟',memory:'失敗',compaction:null}],reason:'MODEL_TIMEOUT',retryable:true,phase:'needs_reader',readerAction:true,message:undefined});
 assert.match(res.message,/模型回應逾時。正文已保存。請按「重試未完成項目」/);assert.doesNotMatch(res.message,/MODEL_TIMEOUT/);
 const auto=chapterSettlementPresentation({blocked:true,status:'failed',retryable:true,failure:{code:'MODEL_TIMEOUT'},automation:{willAutoRetry:true}});
 assert.equal(auto.phase,'auto_retry');assert.equal(auto.readerAction,false);assert.match(auto.message,/自動再試/);
 const working=chapterSettlementPresentation({blocked:true,status:'pending',retryable:true,automation:{queued:true}});
 assert.equal(working.phase,'working');assert.equal(working.readerAction,false);assert.match(working.message,/不會自動送出/);
 assert(!JSON.stringify(res).includes('PRIVATE_TEST'));
 assert.equal(chapterSettlementPresentation({blocked:false,required:true}),null);
});
test('progress panel toggles, rejects duplicate retry and resumes after a safe status refresh',async()=>{
 const doc={createElement(tag){return {tag,ownerDocument:doc,children:[],attributes:{},listeners:{},textContent:'',append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},setAttribute(n,v){this.attributes[n]=v},addEventListener(n,fn){this.listeners[n]=fn}}}};
 const panel=doc.createElement('section');let retried=0,finish;
 const update=mountChapterSettlement(panel,{onRetry:()=>{retried++;return new Promise(r=>{finish=r})}});
 update({blocked:true,retryable:true,status:'failed',summary:{status:'failed'}},[],'r');
 assert.equal(panel.hidden,false);
 const button=panel.children.find(x=>x.tag==='button');assert(button);
 const pending=button.listeners.click();await button.listeners.click();
 assert.equal(retried,1);assert(panel.children.find(x=>x.tag==='button').disabled);
 update({blocked:false,status:'committed'},[],'r');finish();await pending;
 assert.equal(panel.hidden,true);assert.equal(panel.children.length,0);
});
test('official generated native variants include valid browser scripts and guarded composer',async()=>{
 const compiled=await compileStagePlayer(root);new vm.Script(compiled.client);
 for(const html of [compiled.html,compiled.nextHtml]){
  assert.match(html,/function mountChapterSettlement/);
  assert.match(html,/chapterSettlement\?\.blocked/);
  assert.match(html,/chapterSettlementRetry/);
  assert.doesNotMatch(html,/\/\* CHAPTER_SETTLEMENT_UI \*\//);
  for(const s of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(s[1]);
 }
 const legacy=await readFile(new URL('../isolated/web/app.mjs',import.meta.url),'utf8');assert.match(legacy,/chapterSettlement\?\.blocked/);
});

