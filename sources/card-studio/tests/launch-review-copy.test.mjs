import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const expected='\u8acb\u5be9\u95b1\u9019\u4efd\u4f5c\u54c1';
const client=new URL('../../../packages/studio/client.js',import.meta.url);
test('launch rail shows and copies the review request without launching',()=>{
 const src=readFileSync(client,'utf8');
 const start=src.indexOf('          const ask=',src.indexOf('          // R1'));
 const end=src.indexOf('          const rail=launchCard;',start);
 assert.ok(start>=0&&end>start);
 for(const [waiting,gaps,reviewState] of [[true,[],'waiting'],[true,[{id:'opening'}],'idle'],[true,[],'changes'],[false,[],'changes']]){
  const copied=[], launched=[],buttons=[];
  const context={
   v:{doc:{},launchIntent:waiting?{}:null},reviewed:false,published:false,reviewState,gaps,
   GAP_LABEL:{},steps:[],busy:false,ready:true,isDirty:()=>false,
   h:(_tag,_props,...children)=>children,
   action:(label,activate)=>{buttons.push({label,activate});return label;},
   copyText:value=>copied.push(value),launch:()=>launched.push(true)
  };
  const card=runInNewContext(src.slice(start,end)+'\nlaunchCard',context);
  assert.ok(card.flat(Infinity).some(value=>typeof value==='string'&&value.includes(expected)));
  const button=buttons.find(item=>item.label===('\u8907\u88fd\u300c'+expected+'\u300d'));
  assert.ok(button);button.activate();
  assert.deepEqual(copied,[expected]);
  assert.deepEqual(launched,[]);
 }
});
