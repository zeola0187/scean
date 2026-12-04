import test from 'node:test';
import assert from 'node:assert/strict';
import {inspirationContext, nativeInspirationProviders, validatedInspirationQuery} from '../plugin/inspiration-providers.mjs';

const query='How do volunteer teams divide cleanup after a shared meal?';
const plan=(q=query)=>JSON.stringify({selected:'A',candidates:[
 {direction:'A',query:q},
 {direction:'B',query:'What helps groups express gratitude after working together?'},
 {direction:'C',query:'How do rotating responsibilities prevent unequal workloads?'}
]});
const run={snapshot:{card:{data:{name:'隱名劇本'}},characters:[{name:'艾莉絲'}]},playerIdentity:{name:'鄭先生'},
 turns:Array.from({length:12},(_,i)=>({input:'Action '+i,body:i===11?'艾莉絲在旅人蕉旁停了一會，晚風輕吹。眾人吃完飯後準備收拾。':'Earlier narration '+i}))};
const offlineKey=()=> 'synthetic-test-key';

test('bounded recent pairs omit known names and no longer select a fixed topic from scenery',async()=>{
 const c=inspirationContext(run);
 assert.equal(c.recentInteractions.length,9);
 assert.equal(c.recentInteractions[0].action,'Action 2');
 assert.equal(c.latestInteraction.action,'Action 11');
 assert.match(c.latestInteraction.narration,/旅人蕉/);
 assert(!c.latestInteraction.narration.includes('艾莉絲'));
 const calls=[];
 const p=nativeInspirationProviders({generate:async req=>{calls.push(req);return {text:calls.length===1?plan():'可參考：輪值分工。'};},searchKey:()=>''});
 assert.deepEqual(await p.model({context:c}),{query,reference:'可參考：輪值分工。',skipped:false});
 assert.equal(calls.length,2);
 assert(!Object.hasOwn(calls[0].input,'privateTerms'));
 assert.deepEqual(calls[1].input,{subject:query});
});

test('external service receives only the selected checked query; composer gets no story excerpts',async()=>{
 const calls=[],requests=[];
 const p=nativeInspirationProviders({searchKey:offlineKey,generate:async req=>{calls.push(req);return {text:calls.length===1?plan():'可參考：輪值分工。'};},fetchImpl:async (_url,req)=>{
   requests.push(JSON.parse(req.body));return Response.json({results:[{url:'https://example.com/rotas',title:'Rotation',snippet:'Volunteers rotate cleanup.'}]});
 }});
 assert.deepEqual(await p.search({context:inspirationContext(run)}),{query,sources:['https://example.com/rotas'],reference:'可參考：輪值分工。',skipped:false});
 assert.deepEqual(requests,[{query,count:3,need_content:false}]);
 assert.equal(calls[1].input.subject,query);
 assert(!JSON.stringify(calls[1].input).includes('旅人蕉'));
});

test('private, copied, and repeating query plans fail before any search or composition',async()=>{
 for(const [q,history,pattern] of [
  ['艾莉絲如何分享工作進度？',[],/PRIVATE/],
  ['眾人吃完飯後準備收拾這件事？',[],/PRIVATE/],
  ['https://example.com',[],/PRIVATE/],
  [query,[query],/REPEAT/],
  ['How do teams divide cleanup after a shared meal?',[query],/REPEAT/]
 ]){
  let searches=0,calls=0;
  const p=nativeInspirationProviders({searchKey:offlineKey,generate:async()=>{calls++;return {text:plan(q)};},fetchImpl:async()=>{searches++;throw Error('unexpected');}});
  await assert.rejects(p.search({context:inspirationContext(run,history)}),pattern);
  assert.equal(searches,0);assert.equal(calls,1);
 }
 assert.equal(validatedInspirationQuery('{"selected":null,"candidates":[]}',inspirationContext(run)),null);
});
