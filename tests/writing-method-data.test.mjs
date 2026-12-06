import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm,readFile,writeFile,mkdir} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {DurableStore} from '../adapters/store.mjs';
import {listWritingMethods,saveWritingMethod,readRunWritingMethod,saveRunWritingMethod,pinWritingMethod,validateWritingMethodPin,writingMethodReference,validateWritingMethodReference,applyWritingMethod,writingMethodLibraryView} from '../core/writing-method.mjs';
const ids=['run-one','run-two'];
class MethodFixture extends DurableStore{
 constructor(root){super(root);this.runs=Object.fromEntries(ids.map(runId=>[runId,{runId}]));}
 async read(runId){if(!this.runs[runId])throw Error('not found');return structuredClone(this.runs[runId]);}
}
async function fixture(t){
 const root=await mkdtemp(path.join(os.tmpdir(),'scean-writing-method-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 return new MethodFixture(root);
}
const runSave=(s,v)=>saveRunWritingMethod(s,{runId:'run-one',operationId:randomUUID(),expectedRevision:0,...v});
const libSave=(s,v)=>saveWritingMethod(s,{id:'local-a',label:'自訂方法',text:'  保留首尾與\n段落  ',operationId:randomUUID(),expectedRevision:0,...v});
const select=method=>({selection:'library',methodId:method.id,methodVersion:method.version,methodHash:method.sha256});
test('unaltered release bytes are injected only for narrative Writer',async t=>{
 const s=await fixture(t);
 let cfg=await readRunWritingMethod(s,await s.read('run-one'));
 assert.equal(cfg.selection,'off');
 assert.equal(pinWritingMethod(cfg,{mode:'single_writer'}),null);
 assert.equal(applyWritingMethod('baseline system','writer',{},null),'baseline system');
 const method=(await listWritingMethods(s)).methods[0];
 const bytes=await readFile(new URL('../runtime-skills/narrative-beats.v1.txt',import.meta.url));
 assert.equal(bytes.length,1061);
 assert.equal([...method.text].length,357);
 assert.equal(bytes.subarray(0,2).toString('hex'),'0a0a');
 assert.equal(bytes.toString('utf8').endsWith('\n'),false);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),'0c608cd23980578abf54e32f158aadf5bcc3a44daf2139705fde5ab160f18ef2');
 cfg=await runSave(s,select(method));
 assert.equal(pinWritingMethod(cfg,{mode:'current'}),null);
 assert.equal(pinWritingMethod(cfg,{mode:'materials'}),null);
 const pin=pinWritingMethod(cfg,{mode:'single_writer'});
 const original='existing\nsystem',payload={a:'existing user serialized payload'};
 assert.deepEqual(Buffer.from(applyWritingMethod(original,'writer',payload,pin)),Buffer.concat([Buffer.from(original),bytes]));
 assert.deepEqual(payload,{a:'existing user serialized payload'});
 for(const stage of ['director','character','architect','post_stat','remember','writer_repair','prose','prose_repair','draft'])assert.equal(applyWritingMethod(original,stage,{},pin),original);
 assert.equal(applyWritingMethod(original,'writer',{outputContract:{transportRecovery:{priorDraft:'existing story'}}},pin),original);
 assert.equal(applyWritingMethod(original,'writer',{outputContract:{transportRecovery:{code:'FORMAT'}}},pin),original+method.text);
 const ref=writingMethodReference(pin);
 assert.equal(ref.method.text,undefined);
 assert.deepEqual(validateWritingMethodReference(ref),ref);
 assert.throws(()=>validateWritingMethodPin({...pin,method:{...pin.method,text:pin.method.text.trim()}}),{code:'WRITING_METHOD_PIN_CORRUPT'});
});
test('profile revisions, save receipts, detached selection copy, restart and multi-run isolation',async t=>{
 const s=await fixture(t);
 const op='lib-write-1';
 let lib=await libSave(s,{operationId:op});
 assert.equal(lib.revision,1);
 assert.deepEqual(await libSave(s,{operationId:op}),lib);
 await assert.rejects(libSave(s,{operationId:op,text:'重複請求'}),{code:'IDEMPOTENCY_CONFLICT'});
 await assert.rejects(libSave(s,{id:'builtin-narrative-beats',expectedRevision:1}),{code:'WRITING_METHOD_INVALID'});
 const chosen=lib.methods.find(x=>x.id==='local-a');
 const params={...select(chosen),operationId:'select-one'};
 const applied=await runSave(s,params);
 assert.deepEqual(await runSave(s,params),applied);
 assert.equal((await readRunWritingMethod(s,await s.read('run-two'))).selection,'off');
 lib=await libSave(s,{expectedRevision:1,label:'第二版',text:'新的文風內容'});
 const fresh=lib.methods.find(x=>x.id==='local-a');
 assert.equal(fresh.version,2);
 assert.equal((await readRunWritingMethod(new MethodFixture(s.root),await s.read('run-one'))).method.text,chosen.text);
 await assert.rejects(runSave(s,{...select(chosen),expectedRevision:1}),{code:'WRITING_METHOD_SELECTION_CHANGED'});
 await assert.rejects(runSave(s,{...select(fresh),expectedRevision:0}),{code:'VERSION_CONFLICT'});
 const updated=await runSave(s,{...select(fresh),expectedRevision:1});
 assert.equal(updated.method.text,'新的文風內容');
 const clone=await runSave(s,{selection:'custom',text:'本文  ',expectedRevision:2});
 const pinned=pinWritingMethod(clone,{mode:'single_writer'});
 assert.equal(applyWritingMethod('baseline','writer',{},pinned),'baseline\n\n本文  ');
 const off=await runSave(s,{selection:'off',expectedRevision:3});
 assert.equal(pinWritingMethod(off,{mode:'single_writer'}),null);
 assert.equal(applyWritingMethod('baseline','writer',{},pinned),'baseline\n\n本文  ');
});
test('store fails closed on invalid metadata, lifecycle conflict and corrupt copy',async t=>{
 const s=await fixture(t);
 const built=(await listWritingMethods(s)).methods[0];
 for(const fields of [{selection:'bogus'},{selection:'off',text:''},{selection:'custom',text:'   '},{selection:'library',methodId:built.id,methodVersion:1,methodHash:'0'.repeat(64)}]){
  await assert.rejects(runSave(s,fields),e=>['WRITING_METHOD_INVALID','WRITING_METHOD_SELECTION_CHANGED'].includes(e.code));
 }
 s.runs['run-one'].recycle={revision:2};
 await assert.rejects(runSave(s,select(built)),{code:'RUN_LIFECYCLE_CHANGED'});
 await mkdir(s.runDir('run-one'),{recursive:true});
 await writeFile(path.join(s.runDir('run-one'),'writing-method.json'),JSON.stringify({schemaVersion:1,runId:'run-one',revision:0,selection:'off',method:null,added:'unknown'}));
 await assert.rejects(readRunWritingMethod(s,await s.read('run-one')),{code:'WRITING_METHOD_CORRUPT'});
 await writeFile(path.join(s.root,'writing-method-library.json'),'not JSON');
 assert.equal((await writingMethodLibraryView(s)).status,'unavailable');
 assert.equal((await readRunWritingMethod(s,await s.read('run-two'))).selection,'off');
});
