import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {SceanHost} from '../plugin/host.mjs';
import {createNativeBridge} from '../plugin/player-native-bridge.mjs';

const authority={principal:'human',allowGlobalSettings:true};
test('native bridge and Host use authenticated scoped method settings and preserve pinned library versions',async(t)=>{
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'scean-method-host-'));
 t.after(()=>fs.rm(tmp,{recursive:true,force:true}));
 const make=runId=>({runId});
 for(const id of ['run-a','run-b'])await fs.mkdir(path.join(tmp,id));
 const store={root:tmp,runDir:id=>path.join(tmp,id),retrySharingViolation:f=>f(),read:async id=>make(id),
 withRunLock:async(id,fn)=>fn(),atomic:async(file,v)=>fs.writeFile(file,JSON.stringify(v))};
 const host=Object.assign(Object.create(SceanHost.prototype),{metadata:{runs:[make('run-a'),make('run-b')]},engine:{store},auxRunning:new Map()});
 const direct=(action,payload,a=authority)=>host.request({action,...payload},undefined,a);
 const bridge=createNativeBridge({getSessionId:()=>'session-1',call:async(r)=>{const res=await host.request(r,undefined,authority);if(!res.ok)throw Object.assign(Error(res.error?.message),{code:res.error?.code});return res.value;}});
 const off=await bridge.request('writingMethod',{runId:'run-a'});
 assert.equal(off.selection,'off');assert.equal(off.revision,0);
 assert.equal((await direct('writingMethod',{runId:'run-a'},{})).error.code,'WRITING_METHOD_DENIED');
 assert.equal((await direct('writingMethodLibrarySave',{runId:'run-a'},{})).error.code,'WRITING_METHOD_DENIED');
 assert.equal((await direct('writingMethodSave',{runId:'run-a'},{})).error.code,'WRITING_METHOD_DENIED');
 const first=await bridge.request('writingMethodLibrarySave',{runId:'run-a',id:'local-draft',label:'手稿',text:'第一版',expectedRevision:off.library.revision,operationId:'library-1'});
 const row=first.methods.find(x=>x.label==='手稿');
 assert.equal(row.version,1);
 const pick={runId:'run-a',selection:'library',methodId:row.id,methodVersion:row.version,methodHash:row.sha256,expectedRevision:0,operationId:'choice-1'};
 const saved=await bridge.request('writingMethodSave',pick);
 assert.equal(saved.method.text,'第一版');
 assert.deepEqual(await bridge.request('writingMethodSave',pick),saved);
 await assert.rejects(bridge.request('writingMethodSave',{...pick,operationId:'choice-2'}),{code:'VERSION_CONFLICT'});
 const second=await bridge.request('writingMethodLibrarySave',{runId:'run-b',id:row.id,label:'手稿',text:'第二版',expectedRevision:first.revision,operationId:'library-2'});
 assert.equal(second.methods.find(x=>x.id===row.id).version,2);
 const a=await bridge.request('writingMethod',{runId:'run-a'}),b=await bridge.request('writingMethod',{runId:'run-b'});
 assert.equal(a.method.text,'第一版');assert.equal(b.selection,'off');
});

