import {readFile} from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
const source=await readFile(new URL('../cardstudio-bundle/client-template.js',import.meta.url),'utf8');
const block=source.slice(source.indexOf('const goWork='),source.indexOf('const runRow='));
function fake(){
 let owner='origin',timers=[],events=[],state={};
 const sessions={list:{getSnapshot:()=>({byId:{[owner]:{id:owner,retainedBy:{mainView:1}}}})}};
 const ctx={sessions,layout:{selectPanel:p=>events.push(p)},uiWorkspace:{openSession:()=>{}}};
 const go=new Function('ctx','guard','setV','window','CustomEvent','sessionId','valid','setWorks','setTimeout','let shelfNavigationTicket=0;'+block+';return goWork;')(ctx,fn=>fn(),()=>{}, {dispatchEvent:e=>events.push(e.detail)},class{constructor(_,o){this.detail=o.detail;}},'origin',()=>true,fn=>state=fn(state),fn=>timers.push(fn));
 return {go,events,get state(){return state},focus:id=>owner=id,step:()=>timers.shift()?.(),drain:()=>{while(timers.length)timers.shift()()}};
}
test('shelf: a failed owner switch must never open an unrelated card or run',()=>{const f=fake();f.go({owner:'B',documentId:'b'},'local-scean','run-b');f.drain();assert.deepEqual(f.events,[]);assert.ok(f.state.error);});
test('shelf: superseding navigation and switching away during mount cancel stale opens',()=>{const f=fake();f.go({owner:'B',documentId:'b'},'local-scean','rB');f.go({owner:'C',documentId:'c'},'local-scean','rC');f.focus('C');f.drain();assert.deepEqual(f.events,[{authoringSessionId:'C',documentId:'c',runId:'rC'},'local-scean']);const g=fake();g.go({owner:'B',documentId:'b'},'local-scean','rB');g.focus('B');g.step();g.focus('origin');g.drain();assert.deepEqual(g.events,[]);});
