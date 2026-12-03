import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {WorkspaceLoader} from '../cardstudio-bundle/lib/loader.js';
import {createSceanControl} from '../cardstudio-bundle/lib/scean-integration.js';
import {createWorkReview} from '../cardstudio-bundle/lib/work-review.js';

test('R1: the 開演 checklist reads readiness of each newest saved revision without recording or publishing',async t=>{
  const root=await fs.mkdtemp(path.join(tmpdir(),'scean-readiness-peek-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const agent={id:'synthetic-editor',session:{header:{cwd:root}},status:'idle',whenIdle:async()=>{},cancel(){}};
  const loader=new WorkspaceLoader({root,agentLookup:id=>id===agent.id?agent:null,activateAddon:async()=>({dispose:async()=>{}})});
  await loader.init();await loader.setArchiveState([]);t.after(()=>loader.close());
  const claim=await loader.acquire(agent,'readiness-peek-page-0001'),lease=loader.records.get(agent.id);
  const tool=(action,args)=>loader.call(agent,lease,null,action,args);
  const document_id=(await tool('create',{name:'Night shop',description:'Clerk',first_mes:'The door chimes.'})).value.id;
  const stage={startFromStudio:()=>assert.fail('no start'),inspectFromStudio:()=>assert.fail('no inspect'),auditSavedSnapshot:()=>assert.fail('no audit'),publishFromStudio:()=>assert.fail('no publish')};
  const control=createSceanControl(loader,()=>stage,createWorkReview(loader));
  const first=await control(agent,{claim,mode:'readiness',document_id});
  assert.equal(first.revision,0);assert.equal(first.readiness.ready,false);
  assert.equal(first.readiness.items.find(i=>i.id==='opening').status,'ok');
  assert.equal(first.readiness.items.find(i=>i.id==='roster').status,'missing');
  const revision=(await tool('scean_character',{document_id,expected_revision:0,character:{id:'guest',name:'Guest',description:'Buys coffee at 3am'},sources:[{kind:'card_field',path:'/data/description'}]})).value.revision;
  const second=await control(agent,{claim,mode:'readiness',document_id});
  assert.equal(second.revision,revision);assert.equal(second.readiness.items.find(i=>i.id==='roster').status,'ok');
  await assert.rejects(control(agent,{claim,mode:'readiness',document_id:'another-card'}),e=>/SESSION_CARD_MISMATCH|SCEAN_SELECTION/.test(e.code));
});
