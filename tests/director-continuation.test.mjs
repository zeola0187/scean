import test from 'node:test';
import assert from 'node:assert/strict';
import {directorSessions,directorContinuationCapability} from '../packages/scean/plugin/director-session.mjs';
const effective={provider:'deepseek',model:'deepseek-flash',reasoningEffort:'high'};
const call={id:'seat-1',name:'consult_character',arguments:{characterId:'test',question:'wait?'}};
const tool={role:'tool',toolCallId:call.id,name:call.name,result:{text:'wait'}};
const args=(o={})=>({key:{},stage:'director',input:{assembly:{visible:'one'},conversation:[]},system:'director',context:{attemptId:'1',runId:'run-a'},tools:[{name:call.name}],effective,text:'{}',...o});
const stream=({initial,reasoning='SYNTHETIC_ONLY'}={})=>({captured:new Map([[0,{type:'reasoning',text:reasoning}],[1,{type:'tool-call',...call}]]),rawReplay:{response:{kind:'pi-ai',version:2,api:'openai-completions',provider:'deepseek',model:'deepseek-flash',stopReason:'toolUse'},blocks:[{type:'reasoning'},{type:'tool-call'}]},toolCalls:[call],finalText:''});
test('only allow exact verified identity; identical model string at another provider stays JSON',()=>{
 assert(directorContinuationCapability(effective));
 for(const provider of ['opencode-go','openrouter','nanogpt-subscription','open','phase3-deepseek']){
  const replay=directorSessions('native'),p=replay.dispatch(args({effective:{...effective,provider}}));
  assert.deepEqual(p.receipt,{mode:'json',reason:'route_not_verified'});
  assert.deepEqual(p.messages.map(m=>m.role),['user']);
 }
 assert.equal(directorContinuationCapability({...effective,reasoningEffort:'off'}),null);
 assert.equal(directorSessions().dispatch(args()).receipt,null);
});
test('one native work, separate parallel key, replay disposed on end without exposing bytes in receipts',()=>{
 const replay=directorSessions('native'), a=args(), b=args({context:{attemptId:'2',runId:'run-b'}});
 const first=replay.dispatch(a);
 first.accept(stream());
 const next=replay.dispatch({...a,input:{...a.input,conversation:[{role:'assistant',toolCalls:[call],text:''},tool]}});
 assert.deepEqual(next.messages.map(m=>m.role),['user','assistant','tool']);
 assert(next.receipt.replayBytes>0);
 assert(!JSON.stringify(next.receipt).includes('SYNTHETIC_ONLY'));
 assert.equal(replay.dispatch(b).receipt.replayBytes,0);
 assert.equal(replay.dispatch({...a,stage:'writer'}).receipt,null);
 assert.throws(()=>replay.dispatch({...a,effective:{provider:'openrouter',model:'deepseek-flash'}}),{code:'DIRECTOR_REPLAY_AUTHORITY_CHANGED'});
 replay.end(a.key);
 assert.throws(()=>replay.dispatch(a),{code:'DIRECTOR_REPLAY_CLOSED'});
});
test('JSON checks source-edited public checkpoint; its resume never fabricates native state',()=>{
 const r=directorSessions('native'),a=args({context:{attemptId:'2',runId:'r',directorPublicResume:true}});
 assert.deepEqual(r.dispatch(a).receipt,{mode:'json',reason:'public_checkpoint_only'});
 assert.deepEqual(r.dispatch(a).messages.map(m=>m.role),['user']);
});
test('a native replay rejects source and run changes before dispatch, and format repair has no native data',()=>{
 const r=directorSessions('native'),a=args();
 r.dispatch(a).accept(stream());
 assert.throws(()=>r.dispatch({...a,input:{...a.input,assembly:{visible:'two'}}}),{code:'DIRECTOR_REPLAY_ASSEMBLY_CHANGED'});
 assert.throws(()=>r.dispatch({...a,context:{...a.context,runId:'other'}}),{code:'DIRECTOR_REPLAY_AUTHORITY_CHANGED'});
 assert.deepEqual(r.dispatch({...a,tools:[]}).receipt,{mode:'json',reason:'repair_no_tools'});
});
