
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {compileNativePlayer} from '../scripts/build-player-native.mjs';

class Node {
  constructor(tag,props,...children){this.tag=tag;this.props=props??{};this.children=children.flat(Infinity);this.dataset={};}
  get textContent(){return this.children.map(x=>x instanceof Node?x.textContent:String(x??'')).join('');}
  querySelector(css){return this.children.filter(x=>x instanceof Node).map(x=>x.props.class?.split(' ').includes(css.slice(1))?x:x.querySelector(css)).find(Boolean);}
}
const opts={onSpeaker(){}};
const {client,nextHtml}=await compileNativePlayer();
assert.equal(readFileSync(new URL('../packages/scean/plugin/client.js',import.meta.url),'utf8'),client);
const modules=nextHtml.slice(nextHtml.indexOf('const m5=(()=>{'),nextHtml.indexOf('const m3=(()=>{'));
assert(modules.startsWith('const m5=')&&modules.includes('function proseNodes'));
const render=html=>runInNewContext(html+'\n({render:m4.proseNodes,make:m5.makeDialoguePresentation})',{m1:{h:(...args)=>new Node(...args)}});
const {render:prose,make}=render(modules);
const actors=[{id:'char-lu',name:'露'},{id:'char-el',name:'艾'}];
const run={runId:'r',snapshot:{hash:'s',characters:actors}};
function fixture(body,[...chunks]){
 const basis={body,bodyHash:'h',commitId:'c',runId:'r',snapshotHash:'s',actors};
 const entries=chunks.map(([text,speakerId='char-lu'])=>({kind:'speech',speakerId,text}));
 return {...basis,dialoguePresentation:make({...basis,entries})};
}
const talk=x=>x.filter(n=>n.props.class?.startsWith('line ')).map(n=>n.querySelector('.speech').textContent);
for(const inner of ['『露』','“露”','‘露’','"露"','『代號「露」』','『露』『艾』','［露］']){
 const phrase='我今天確實是休假中的'+inner+'沒錯呀！';
 const turn=fixture('露答道，「'+phrase+'」',[ [phrase] ]);
 assert.deepEqual(Array.from(talk(prose(turn,run,opts))),['「'+phrase+'」']);
 const speech=prose(turn,run,opts).find(n=>n.querySelector('.speech')).querySelector('.speech');
 assert.equal(turn.body.slice(speech.dataset.bodyStart,speech.dataset.bodyEnd),speech.textContent);
}
const aside=fixture('「看見了。」她回頭看一眼。「別擔心。」',[['看見了。'],['別擔心。']]);
assert.deepEqual(Array.from(talk(prose(aside,run,opts))),['「看見了。」','「別擔心。」']);
const other=fixture('「先來『露』再說」',[['先來'],['再說','char-el']]);
assert.equal(talk(prose(other,run,opts)).length,2);
assert.equal(talk(prose({...aside,bodyHash:'invalid'},run,opts)).length,0);
assert.equal(talk(prose(aside,run,{draft:true})).length,0);
if(process.argv[2]){
 const actualRun=JSON.parse(readFileSync(process.argv[2],'utf8'));
 const turn=actualRun.turns.find(t=>t.turn===22);
 assert(turn?.body.includes('我今天確實是休假中的『露』沒錯呀！'));
 assert(talk(prose(turn,actualRun,opts)).some(s=>s.includes('我今天確實是休假中的『露』沒錯呀！')));
}
console.log('Dialogue rendering passed: nested punctuation, exact body offsets, speaker and narration boundaries, invalid hashes, draft'+(process.argv[2]?', and saved turn 22':''));

