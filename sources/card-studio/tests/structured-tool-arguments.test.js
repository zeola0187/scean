import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {nativeHost} from './helpers/portable-host.js';
import * as studio from '../cardstudio-bundle/index.js';

test('Studio SDK advertises structured parameters and preserves revision on rejection',async()=>{
 const home=await fs.mkdtemp(path.join(tmpdir(),'scean-tool-objects-'));
 const previous=process.env.DSH_HOME; process.env.DSH_HOME=home;
 let host;
 try{
  host=await nativeHost(home,studio);
  const agent=host.agent('test-tool-objects',host.registry.list()[0].path);
  const bridge=host.ctx.get('cardstudioSceanBridge'),signal=new AbortController().signal;
  const human=async req=>{const r=await bridge.request(agent,req,signal);assert(r.ok,JSON.stringify(r));return r.value;};
  const claim=await human({action:'acquire',page_id:'test-tool-objects-page'});
  const c=await human({claim,action:'create',args:{name:'Synthetic guide',description:'Synthetic station.'}});
  const byName=Object.fromEntries(host.ctx.tools.schemas(agent).map(row=>[row.name,row.parameters.properties]));
  for(const [tool,key] of [['lorebook_upsert_entry','entry'],['lorebook_patch_entry','changes'],['lorebook_patch_config','changes'],['card_bind_scean_character','character']]){
   assert.equal(byName[tool][key].type,'object');assert.equal(byName[tool][key].additionalProperties,true);
  }
  assert.equal(byName.card_bind_scean_character.sources.type,'array');assert.equal(byName.card_bind_scean_character.sources.items.type,'object');
  let rev=c.revision;
  const run=(name,args)=>host.ctx.tools.get(name,agent).execute({document_id:c.id,expected_revision:rev,...args},{agent,signal});
  const input={id:10,keys:[],content:'Synthetic contract.',extensions:{unknown:{keep:true}},enabled:true,insertion_order:10};
  const success=async(name,args)=>{const r=await run(name,args);assert(r.ok,JSON.stringify(r));rev=r.value.revision;};
  await success('lorebook_upsert_entry',{entry:input});
  await success('lorebook_patch_entry',{entry_id:'id:10',changes:{content:'Updated synthetic contract.'}});
  for(const bad of [JSON.stringify(input),[input]])await assert.rejects(run('lorebook_upsert_entry',{entry:bad}),{code:'INVALID_ARGS'});
  await assert.rejects(run('lorebook_patch_config',{changes:'{"scan_depth":2}'}),{code:'INVALID_ARGS'});
  let saved=await human({claim,action:'read',args:{document_id:c.id}});
  assert.equal(saved.revision,rev);
  assert.equal(saved.card.data.character_book.entries[0].extensions.unknown.keep,true);
  const character={id:'synthetic-actor',name:'Synthetic actor',description:'Synthetic station keeper.'};
  await assert.rejects(run('card_bind_scean_character',{character,sources:'[]'}),{code:'INVALID_ARGS'});
  await success('card_bind_scean_character',{character,sources:[{kind:'worldbook_entry',entryId:10}]});
  saved=await human({claim,action:'read',args:{document_id:c.id}});
  assert.equal(saved.revision,rev);
  assert.equal(saved.card.data.extensions.scean.characters[0].sourceBindings.sources[0].entryId,10);
 }finally{
  try{await host?.close();}finally{
   if(previous===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=previous;
   await fs.rm(home,{recursive:true,force:true});
  }
 }
});
