import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempDisposable} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SceanHost} from '../plugin/host.mjs';
import {DurableStore} from '../adapters/store.mjs';
import {TemporalFixtureEngine as SceanEngine} from '../fixtures/temporal-fixture-engine.mjs';
import {sanitizePlayerView,playerNow,splitPlayerView,hiddenCorpus} from '../core/player-view.mjs';
import {publicTurnChanges} from '../core/turn-changes.mjs';
import {postStatOutputContract} from '../core/post-stat-output.mjs';

// R3 information boundary: a synthetic script with a public fact, a hidden
// truth, a character's private knowledge and an author plan.
const HIDDEN='HIDDEN_TRUTH_lighthouse_keeper_is_the_thief';
const PRIVATE='PRIVATE_alice_suspects_bob';
const text=x=>({text:JSON.stringify(x),model:'scripted',usage:{inputTokens:100,outputTokens:10}});
const handoff={handoffVersion:1,sceneIntent:'Work normally.',knownFacts:[],effectiveConstraints:[],expressedCommitmentsOrRefusals:[],characterPositions:[],unknowns:[]};
const snapshot={schemaVersion:1,cardId:'r3-boundary',revision:1,card:{name:'The lighthouse',description:'Synthetic.'},worldbook:{entries:[]},preset:{},characters:[
 {id:'alice',name:'艾莉絲',description:'Keeper.'},{id:'bob',name:'鮑伯',description:'Sailor.'}]};
async function fixture(t,post){
 const temp=await mkdtempDisposable(join(tmpdir(),'r3-view-'));
 const store=new DurableStore({root:join(temp.path,'store')});
 const model={async describe(){return{capabilities:{contextWindow:250000,outputLimit:4096}};},async generate(a){
   switch(a.stage){
   case 'director':return text(handoff);
   case 'writer':return {text:'艾莉絲把一把生鏽的鑰匙交給你，約好明晚在燈塔下見。'};
   case 'post_stat':return text(post(a));
   case 'character':return text({status:'complete',entries:[],selfDescription:null});
   default:assert.fail('Unexpected role '+a.stage);
   }}};
 const engine=new SceanEngine({store,model,postBody:false,memory:{async retrieve(){return{records:[]};}}});
 const host=await new SceanHost({engine,root:join(temp.path,'host')}).init();
 const {runId}=await host.createRun({snapshot});
 t.after(async()=>{await host.close();await temp.remove();});
 return {store,host,runId};
}
const basePost={contractVersion:2,stateChanges:[
  {scope:'world',category:'equipment',key:'rusty_key',operation:'set',value:{holder:'player',note:'生鏽的鑰匙'}},
  {scope:'world',category:'facts',key:'thief_identity',operation:'set',value:HIDDEN},
  {scope:'character',characterId:'alice',visibility:'public',category:'effects',key:'mood',operation:'set',value:'緊張'}],memories:[]};

test('sanitizer keeps natural sentences and drops ids, JSON, markup and character ids',()=>{
 const v=sanitizePlayerView([
  {kind:'item',text:'你拿到一把生鏽的鑰匙。',ref:{category:'equipment',key:'rusty_key'}},
  {kind:'promise',text:'你和艾莉絲約好明晚在燈塔下見。'},
  {kind:'knowledge',text:'thief_identity 已確認'},
  {kind:'other',text:'{"a":1}'},
  {kind:'relationship',text:'alice 對你更信任了'},
  {kind:'weird',text:'海風變冷了。'},
  {kind:'item',text:'你拿到一把生鏽的鑰匙。'}],{characters:snapshot.characters,stateAfter:{world:{equipment:{rusty_key:{}}}}});
 assert.deepEqual(v.items.map(i=>i.text),['你拿到一把生鏽的鑰匙。','你和艾莉絲約好明晚在燈塔下見。','海風變冷了。']);
 assert.equal(v.items[2].kind,'other');assert.equal(v.dropped,4);
 assert.equal(sanitizePlayerView('nope'),null);assert.equal(sanitizePlayerView([{kind:'item',text:'x_y'}]),null);
 assert.deepEqual(splitPlayerView({a:1,playerView:[]}),{proposal:{a:1},playerView:[]});
 const contract=postStatOutputContract(snapshot.characters);
 assert(contract.schema.properties.playerView);assert(contract.rules.some(r=>r.startsWith('Optional playerView')));
});

test('normal panel shows only sanitized notes; hidden truth and private state reach only the backstage',async t=>{
 const f=await fixture(t,()=>({...basePost,playerView:[{kind:'item',text:'你拿到一把生鏽的鑰匙。',ref:{category:'equipment',key:'rusty_key'}},{kind:'promise',text:'你和艾莉絲約好明晚在燈塔下見。'},{kind:'knowledge',text:HIDDEN}]}));
 await f.host.turn({runId:f.runId,requestId:'t1',input:'我接過鑰匙。'});
 const run=await f.store.read(f.runId);
 assert.equal(run.turns[0].playerView.items.length,2);
 // authority is unchanged: the hidden fact is still in world state for Agents.
 assert.equal(run.state.world.facts.thief_identity,HIDDEN);
 const changes=publicTurnChanges(run,run.turns[0]);
 assert.deepEqual(changes.rows,[]);assert.equal(changes.backstageChanges,2);
 assert.deepEqual(changes.player.map(p=>p.label),['持有物','約定']);
 const view=await f.host.runView({runId:f.runId});
 assert.deepEqual(view.playerNow.groups.map(g=>g.label),['持有物','約定']);
 assert(!JSON.stringify(view.playerNow).includes(HIDDEN));
 const page=await f.host.request({action:'historyPage',runId:f.runId,limit:5,changes:true},undefined,{principal:'p',allowGlobalSettings:true}).catch(e=>({error:e.code}));
 assert(!JSON.stringify(page).includes('thief_identity'));
 // Backstage: explicit authority + acknowledgement, read-only.
 await assert.rejects(f.host.backstageRead({runId:f.runId,acknowledgement:'show-backstage-spoilers'},{}),{code:'BACKSTAGE_AUTHORIZATION_REQUIRED'});
 await assert.rejects(f.host.backstageRead({runId:f.runId},{principal:'p',allowPrivateDiagnostics:true}),{code:'BACKSTAGE_AUTHORIZATION_REQUIRED'});
 const before=(await f.store.read(f.runId)).version;
 const back=await f.host.backstageRead({runId:f.runId,acknowledgement:'show-backstage-spoilers'},{principal:'p',allowPrivateDiagnostics:true});
 assert.equal(back.world.data.facts.thief_identity,HIDDEN);assert.equal(back.readOnly,true);
 assert.equal(back.turns[0].world.length,2);
 assert.equal((await f.store.read(f.runId)).version,before);
 assert(!/apiKey|api_key|secret/i.test(JSON.stringify(back)));
});

test('missing or unusable playerView never fails the turn and never falls back to raw world rows',async t=>{
 const f=await fixture(t,()=>({...basePost,playerView:{garbage:true}}));
 const r=await f.host.turn({runId:f.runId,requestId:'t1',input:'我接過鑰匙。'});
 assert.equal(r.status,'committed');
 const run=await f.store.read(f.runId);
 assert.equal(run.turns[0].playerView,undefined);
 const changes=publicTurnChanges(run,run.turns[0]);
 assert.deepEqual(changes.rows,[]);assert.deepEqual(changes.player,[]);
 const now=playerNow(run);assert.deepEqual(now.groups,[]);assert(now.backstageCount>=2);
});

test('rollback removes the turn and its notes from the current panel',async t=>{
 const f=await fixture(t,()=>({...basePost,playerView:[{kind:'item',text:'你拿到一把生鏽的鑰匙。',ref:{category:'equipment',key:'rusty_key'}}]}));
 const r=await f.host.turn({runId:f.runId,requestId:'t1',input:'我接過鑰匙。'});
 assert.equal((await f.host.runView({runId:f.runId})).playerNow.groups.length,1);
 const before=await f.store.read(f.runId);
 await f.host.historyMutation('rollback',{runId:f.runId,operationId:'rb-1',expectedVersion:before.version,expectedHead:before.head,confirmation:'rollback-last-committed-turn'});
 const run=await f.store.read(f.runId);
 assert.equal(run.turns.length,0);assert.equal(playerNow(run).groups.length,0);
 assert.equal((await f.host.runView({runId:f.runId})).playerNow.groups.length,0);
});

test('Stage v2 modules import every helper the redesign uses (no cross-module ReferenceError)',async()=>{
 const {readFile}=await import('node:fs/promises');
 const html=await readFile(new URL('../isolated/web/stage-next.html',import.meta.url),'utf8');
 const modules=[...html.matchAll(/const (m\d)=\(\(\)=>\{([\s\S]*?)\}\)\(\);/g)];
 assert(modules.length>5);
 for(const name of ['playerGroups','notSent','diagnosticCode','friendly','useData','seg','CATEGORY','openArchitectWorkspace','pinButton','setPinAction','pinnedList','guideTip','guideCard']){
  for(const [,id,body] of modules){
   if(!new RegExp('\\b'+name+'\\b\\s*[(\\[.]').test(body)&&!new RegExp('\\b'+name+'\\(').test(body))continue;
   const defined=new RegExp('function '+name+'\\b|const '+name+'\\b|let '+name+'\\b').test(body)||new RegExp('const \\{[^}]*\\b'+name+'\\b[^}]*\\}=m\\d').test(body)||new RegExp('const \\{[^}]*\\b'+name+'\\b[^}]*\\} *= *m\\d').test(body);
   assert(defined,`${name} is used in ${id} without being defined or imported`);
  }
 }
});

test('current view ages out unanchored notes and keeps only the newest place/condition',()=>{
 const t=(turn,items)=>({turn,playerView:{schemaVersion:1,items}});
 const run={state:{world:{}},turns:[t(1,[{kind:'item',text:'舊東西。'},{kind:'place',text:'你在碼頭。'}]),t(2,[{kind:'promise',text:'答應送信。'}]),...Array.from({length:7},(_,i)=>t(3+i,[])),t(10,[{kind:'place',text:'你在酒館。'}])]};
 const now=playerNow(run),texts=now.groups.flatMap(g=>g.items.map(i=>i.text));
 assert(!texts.includes('舊東西。'));assert(!texts.includes('你在碼頭。'));
 assert(texts.includes('答應送信。'));assert(texts.includes('你在酒館。'));
});

test('5.2 spoiler boundary: what is deterministic and what still depends on PostStat following instructions',()=>{
 const run={snapshot:{characters:[{id:'linwu',name:'林霧'}],characterCognitionSeeds:{version:1,characters:[{characterId:'linwu',identity:'x',selfDescription:'',entries:[{kind:'secret',text:'林霧早就知道你外公曾經是走私船的船長'}]}]},
  authorBaseline:{entries:[{kind:'possibility',text:'第三章讓燈塔看守人坦白她偷換了燈油'}]}},
  state:{characters:{linwu:{public:{},private:{plan:'今晚要偷偷把信件燒掉，不讓郵差看見'}}}},
  memories:[{access:{kind:'known_event'},text:'小梅親眼看見魏海山半夜把船推下水'}],turns:[]};
 const hidden=hiddenCorpus(run,{stateAfter:run.state,memories:[]});
 const keep=(text,readText='')=>sanitizePlayerView([{kind:'knowledge',text}],{characters:run.snapshot.characters,stateAfter:run.state,hidden,readText});
 // Deterministic: verbatim reuse of hidden material is dropped.
 assert.equal(keep('你得知：林霧早就知道你外公曾經是走私船的船長。'),null,'private cognition rewritten as a note');
 assert.equal(keep('林霧今晚要偷偷把信件燒掉。'),null,'character private state');
 assert.equal(keep('小梅親眼看見魏海山半夜把船推下水。'),null,'known-event memory the player did not witness');
 assert.equal(keep('燈塔看守人坦白她偷換了燈油。'),null,'unadopted architect proposal written as fact');
 // Once the prose actually showed it, the same words are allowed.
 assert(keep('燈塔看守人坦白她偷換了燈油。','她低聲說：「是我，燈塔看守人坦白她偷換了燈油，就是那晚。」'));
 // NOT covered (model instruction only): a paraphrased secret with no shared run of text.
 assert(keep('林霧其實早就知道你外公的真正身分。'),'paraphrased truths pass the deterministic guard; only the PostStat instruction prevents them');
});
