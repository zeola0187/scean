import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempDisposable} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SceanHost} from '../plugin/host.mjs';
import {DurableStore} from '../adapters/store.mjs';
import {TemporalFixtureEngine as SceanEngine} from '../fixtures/temporal-fixture-engine.mjs';

// R2 書架: summaries of every requested card's runs, re-checked against each
// run's own snapshot card scope; nothing beyond titles, counts and read lines.
const text=x=>({text:JSON.stringify(x),model:'scripted',usage:{inputTokens:1,outputTokens:1}});
const handoff={handoffVersion:1,sceneIntent:'Work.',knownFacts:[],effectiveConstraints:[],expressedCommitmentsOrRefusals:[],characterPositions:[],unknowns:[]};
const SECRET='PRIVATE_STATE_MARKER';
const snap=cardId=>({schemaVersion:1,cardId,revision:1,card:{data:{name:'作品 '+cardId}},worldbook:{entries:[]},preset:{},characters:[{id:'a',name:'甲',description:'x'}],
 source:{provider:'@local/dsh-card-studio-scean-test',card:{id:cardId,revision:1,sha256:'0'.repeat(64)}}});
test('worksSummaryFromStudio lists runs per requested card only, newest first, with no private data',async t=>{
 const temp=await mkdtempDisposable(join(tmpdir(),'works-'));
 const store=new DurableStore({root:join(temp.path,'store')});
 const model={async describe(){return{capabilities:{contextWindow:250000,outputLimit:4096}};},async generate(a){
  switch(a.stage){case 'director':return text(handoff);case 'writer':return {text:'雨停了，你推開門。'};
   case 'post_stat':return text({contractVersion:2,stateChanges:[{scope:'character',characterId:'a',visibility:'public',category:'facts',key:'k',operation:'set',value:SECRET}],memories:[]});
   case 'character':return text({status:'complete',entries:[],selfDescription:null});default:assert.fail(a.stage);}}};
 const engine=new SceanEngine({store,model,postBody:false,memory:{async retrieve(){return{records:[]};}}});
 const host=await new SceanHost({engine,root:join(temp.path,'host')}).init();
 t.after(async()=>{await host.close();await temp.remove();});
 const a1=await host.createRun({snapshot:snap('card-a')}),a2=await host.createRun({snapshot:snap('card-a')}),b=await host.createRun({snapshot:snap('card-b')});await host.createRun({snapshot:snap('card-c')});
 await host.turn({runId:a2.runId,requestId:'t1',input:'推門'});
 const out=await host.worksSummaryFromStudio({cardIds:['card-a','card-b']});
 assert.deepEqual(out.map(w=>w.cardId),['card-a','card-b']);
 assert.equal(out[0].runs.length,2);assert.equal(out[0].runs[0].runId,a2.runId);assert.equal(out[0].runs[0].turnCount,1);
 assert.match(out[0].runs[0].excerpt,/推開門/);
 assert.equal(out[1].runs[0].runId,b.runId);
 assert(!JSON.stringify(out).includes('card-c'));assert(!JSON.stringify(out).includes(SECRET));
 await assert.rejects(host.worksSummaryFromStudio({cardIds:'card-a'}),{code:'WORKS_INDEX_INVALID'});
 void a1;
});
