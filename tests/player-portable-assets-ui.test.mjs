import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const stage=readFileSync(new URL('../isolated/web/stage-next.html',import.meta.url),'utf8');
function fixture(result={name:'SCEAN 測試.scean.json',mediaType:'application/json',bytesBase64:'e30='}){
  const calls=[],downloads=[];
  const h=(tag,props,...children)=>({tag,props:props??{},children:children.flat(),isConnected:true,
    value:tag==='select'?children[0]?.props.value:props?.value,checked:false,focus(){this.focused=true;},
    addEventListener(event,fn){this[event]=fn;}});
  const window={document:{body:{append(){}},createElement(){return {click(){downloads.push(this.download);},remove(){}};}},
    URL:{createObjectURL(){return 'blob:sample';},revokeObjectURL(){}},Blob,h,atob,btoa,setTimeout(fn){fn();}};
  const first=stage.indexOf('  portableExport(s, actions) {');
  const last=stage.indexOf('  cast(s, actions) {',first);
  const {portableExport}=vm.runInNewContext('Object({'+stage.slice(first,last)+'})',window);
  const sheet=portableExport({runId:'private-synthetic'},{async call(...args){calls.push(args);return result;}});
  const all=function* (node){if(node&&typeof node==='object'){yield node;for(const child of node.children)yield* all(child);}};
  const items=[...all(sheet.body)];
  return {calls,downloads,button:items.find(el=>el.tag==='button'),format:items.find(el=>el.tag==='select'),
    ack:items.find(el=>el.props.type==='checkbox'),cover:items.find(el=>el.props.type==='file'),status:items.find(el=>el.props.role==='status')};
}
test('portable stage export needs human acknowledgement and downloads the fixed run asset',async()=>{
  const f=fixture();
  await f.button.props.onclick();
  assert.equal(f.calls.length,0);
  assert.equal(f.ack.focused,true);
  f.ack.checked=true; f.format.value='json';
  f.cover.files=[{size:1,async arrayBuffer(){throw Error('JSON must not read a PNG cover');}}];
  await f.button.props.onclick();
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0][0],'portableExport');
  assert.equal(JSON.stringify(f.calls[0][1]),'{"runId":"private-synthetic","format":"json","acknowledgement":"export-private-script-asset"}');
  assert.deepEqual(f.downloads,['SCEAN 測試.scean.json']);
});
test('portable stage PNG export validates cover size and shows transport/format failures without download',async()=>{
  const f=fixture(); f.ack.checked=true;
  f.cover.files=[{size:8*1024*1024+1}];
  await f.button.props.onclick();
  assert.equal(f.calls.length,0);assert.match(f.status.textContent,/8 MiB/);
  f.cover.files=[{size:3,async arrayBuffer(){return Uint8Array.of(1,2,3).buffer;}}];
  await f.button.props.onclick();
  assert.equal(f.calls[0][1].coverBase64,'AQID');
  assert.equal(f.downloads.length,0);assert.match(f.status.textContent,/有效的劇本檔案/);
});

