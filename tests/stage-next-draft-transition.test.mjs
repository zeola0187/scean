import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../isolated/web/stage-next.html',import.meta.url),'utf8');
const section=(from,to)=>source.slice(source.indexOf(from),source.indexOf(to,source.indexOf(from)));
test('draft flush waits for in-flight writes and sequences a clear on the exact viewer',async()=>{
 let callback,timer,release; const calls=[],store={subscribe:fn=>callback=fn};
 const keeper=new Function('store','call','uuid','addEventListener','clearTimeout','setTimeout',section('const draftKeeper =','/* RUN_RECYCLE_NEXT */')+'return draftKeeper;')(store,(_,row)=>{calls.push(row);if(calls.length===1)return new Promise(r=>release=r)},()=>String(calls.length),()=>{},()=>{timer=null},fn=>(timer=fn));
 const base={screen:'reader',runId:'a',viewerId:'v',run:{lifecycleRevision:2}};
 callback({...base,draft:''});callback({...base,draft:'to save'});timer();await Promise.resolve();await Promise.resolve();
 callback({...base,draft:''});let done=false;const flush=keeper.flush().then(()=>done=true);
 assert.equal(done,false);assert.deepEqual(calls.map(r=>r.input),['to save']);
 release();await flush;
 assert.deepEqual(calls.map(({input,viewerId,expectedLifecycleRevision})=>[input,viewerId,expectedLifecycleRevision]),[['to save','v',2],['','v',2]]);
});
test('earlier ignores a stale page after a Run switch',async()=>{
 let resolve,writes=0;const fixture=new Function('store','call','let selectionEpoch=0; const body={'+section('  async earlier()','  nav(screen)')+'};return [body.earlier,()=>selectionEpoch++];');
 const [earlier,swap]=fixture({get:()=>({runId:'a',history:{beforeCursor:'x'},run:{lastTurn:{commitId:'y'}}}),set:()=>writes++},()=>new Promise(r=>resolve=r));
 const job=earlier();swap();resolve({turns:[{}]});await job;assert.equal(writes,0);
});
