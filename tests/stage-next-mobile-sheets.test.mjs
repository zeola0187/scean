// Use the emitted Stage module scopes, not separately copied implementations.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {compileNativePlayer} from '../scripts/build-player-native.mjs';

test('generated Stage v2 此刻 dialog shows nonempty State using the reader module binding', async () => {
 const {nextHtml}=await compileNativePlayer();
 const readerSource=nextHtml.match(/const m6=\(\(\)=>\{[\s\S]+?(?=\nconst m10=)/)?.[0];
 const sheetSource=nextHtml.match(/const m9=\(\(\)=>\{[\s\S]+?(?=\nconst m0=)/)?.[0];
 assert.ok(readerSource&&sheetSource);
 const walkers=(tag,props,...children)=>({tag,props,children});
 const asText=x=>typeof x==='object'&&x!==null?(Array.isArray(x)?x:x.children??[]).map(asText).join(' '):String(x??'');
 const env={
  m1:{h:walkers, replace(){}, friendly(){}},
  m2:{}, m7:{}, m10:{resolveTemplateSegments(){}},
  m4:{
   stateGroups:()=>[['resources',[{label:'合成魔力',value:75,unit:'點'}]]],
   playerGroups:()=>[],
   sceneCard:()=>walkers('p',null,'合成房間'),
   changeRows:()=>[],
   CATEGORY:{resources:'資源'},
   valueText:(v,u)=>String(v)+' '+u,
   clockText:()=> '清晨'
  },
 };
 const rendered=vm.runInNewContext(readerSource+'\n'+sheetSource+
   '\nm9.renderSheet({sheet:{kind:"now"},run:{},turns:[],pins:{pins:[]}},{});',
   env);
 const text=asText(rendered);
 assert.match(text,/此刻/);
 assert.match(text,/合成房間/);
 assert.match(text,/資源/);
 assert.match(text,/合成魔力 75 點/);
});
