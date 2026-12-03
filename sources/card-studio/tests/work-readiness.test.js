import test from 'node:test';
import assert from 'node:assert/strict';
import {workReadiness,readinessRequestText} from '../cardstudio-bundle/lib/work-readiness.js';
import {toolSpecs} from '../cardstudio-bundle/lib/tool-definitions.js';

const card=(scean={},extra={})=>({id:'c1',type:'card',revision:3,card:{data:{name:'燈塔',first_mes:'海風很冷。',...extra,extensions:{scean}}}});
const roster=[{id:'alice',name:'艾莉絲',description:'燈塔看守人。'},{id:'bob',name:'鮑伯',description:'水手。'}];

test('R1 readiness lists every gap with the existing tool that closes it, without editing anything',()=>{
 const empty=card({}, {first_mes:''});
 const r=workReadiness(empty);
 assert.equal(r.ready,false);
 assert.deepEqual(r.nextAgentSteps.map(s=>[s.id,s.tool]),[['opening','card_patch_fields'],['roster','card_bind_scean_character']]);
 assert.equal(JSON.stringify(empty),JSON.stringify(card({}, {first_mes:''})));
 assert.match(readinessRequestText(r),/開場、角色名冊/);
});

test('R1 readiness requires initial cognition for every roster character when the card requires it',()=>{
 const saved={...card({characters:roster}),character_cognition:{required:true,present:true}};
 const partial=workReadiness(saved,{seeds:{version:1,characters:[{characterId:'alice',identity:'x',entries:[],selfDescription:''}]}});
 assert.equal(partial.ready,false);assert.match(partial.items.find(i=>i.id==='character_cognition').detail,/bob/);
 const full=workReadiness(saved,{seeds:{version:1,characters:roster.map(a=>({characterId:a.id,identity:'x',entries:[],selfDescription:''}))}});
 assert.equal(full.ready,true);assert.equal(readinessRequestText(full),'請審閱這份作品');
 assert.equal(workReadiness({...saved,character_cognition:{required:true,present:false}}).ready,false);
});

test('R1 invalid roster is reported, not repaired; the Agent tool is registered read-only',()=>{
 const r=workReadiness(card({characters:[{id:'player',name:'x',description:'y'}]}));
 assert.equal(r.items.find(i=>i.id==='roster').status,'missing');
 const spec=toolSpecs.find(s=>s[0]==='cardstudio_scean_readiness');
 assert(spec);assert.equal(spec[2],'scean_readiness');assert.deepEqual(Object.keys(spec[3]),['document_id']);
});
