// Exercise the generated Stage v2 composer's private scope without DSH or a model.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {compileNativePlayer} from '../scripts/build-player-native.mjs';

test('generated Stage v2 passes its draft keeper to composer input, insertion and exactly one submit', async () => {
  const {nextHtml} = await compileNativePlayer();
  const source = nextHtml.match(/\bfunction createComposer\(actions\) \{[\s\S]+?(?=\nreturn \{createReader(?:,kvRow)?\};)/)?.[0];
  assert.ok(source, 'compile the actual phone/desktop Stage document');
  assert.match(nextHtml, /\bcall, ops, store, reload, draftKeeper,\n\};/);
  class Node {
    constructor(tag, props, kids) {
      Object.assign(this, props ?? {}); this.tag = tag; this.children = kids.filter(x => x != null);
      this.value = ''; this.style = {}; this.scrollHeight = 40; this.handlers = new Map();
    }
    setAttribute(k, v) { this[k] = v; }
    // The send button doubles as the cancel button while a turn runs.
    get classList() { const self=this; return {add(c){self.class=[...new Set([...(self.class??'').split(' ').filter(Boolean),c])].join(' ');},remove(c){self.class=(self.class??'').split(' ').filter(x=>x&&x!==c).join(' ');},contains(c){return (self.class??'').split(' ').includes(c);}}; }
    get firstChild() { return this.children[0]; }
    get lastChild() { return this.children.at(-1); }
    addEventListener(k, fn) { this.handlers.set(k, fn); }
    querySelector(selector) {
      const part = selector.slice(1);
      for (const child of this.children) if (child instanceof Node) {
        if (child.class?.split(' ').includes(part)) return child;
        const nested = child.querySelector(selector); if (nested) return nested;
      }
      return null;
    }
    findText(text) {
      if (this.children[0] === text) return this;
      for (const child of this.children) if (child instanceof Node) { const n = child.findText(text); if(n) return n; }
      return null;
    }
    focus() { this.focused = true; }
    async fire(type) { return (this.handlers.get(type) ?? this['on'+type])?.({preventDefault() {}}); }
  }
  const vmGlobals = {
    h: (tag, props, ...items) => new Node(tag, props, items.flat()),
    mountChapterSettlement: () => () => {},
    mountCompass: () => ({close(){}, update(){}}), document: {},
    innerHeight: 437, placeOf: () => '合成場景', replace: (node, ...children) => {node.children = children;},
  };
  let state = {run: {runId:'run-a', head:'head-a', version:1, timeControls:null, state:{world:{}}}, runId:'run-a', op:null, draft:'', turns:[]};
  const events=[]; let ui;
  const draftKeeper = {edited(){events.push(['edited']);},discardPending(){events.push(['discard']);},accept(s,v){events.push(['accept',s.runId,v]);}};
  const store = {get: () => state,set: input => {state={...state,...input};ui.update(state);}};
  const ops = {send: (input, time) => events.push(['send',input,time])};
  ui = vm.runInNewContext('('+source.trim()+')',vmGlobals)({store,ops,draftKeeper,call: async () => {}});
  ui.update(state);
  const input = ui.el.querySelector('.composer-box').children[0];
  const send = ui.el.querySelector('.send');
  assert.equal(send.disabled,true);
  input.value='合成行動';
  await input.fire('input');
  assert.equal(state.draft,'合成行動');
  assert.equal(send.disabled,false);
  await ui.el.findText('時間…').fire('click');
  assert.match(ui.el.querySelector('.tray').querySelector('.idea').children[0].children[0], /稍等片刻/);
  await ui.el.querySelector('.tray').querySelector('.idea').fire('click');
  assert.match(state.draft,/合成行動\n我在合成場景稍等一下/);
  const final=state.draft;
  await ui.el.fire('submit');
  await ui.el.fire('submit');
  assert.equal(input.value,'');
  assert.equal(state.draft,'');
  assert.equal(send.disabled,true);
  assert.equal(send.classList.contains('is-cancel'),false);
  assert.deepEqual(events,[['edited'],['edited'],['edited'],['discard'],['accept','run-a',''],['send',final,undefined]]);
});
