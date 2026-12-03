import test from 'node:test';
import assert from 'node:assert/strict';
import {backstageView} from '../core/backstage-view.mjs';

test('backstage lists every cast member with their memories even without per-character State', () => {
  const run = {runId: 'r', version: 1, snapshot: {characters: [{id: 'a', name: '甲'}, {id: 'b', name: '乙'}]},
    state: {world: {location: {here: '天台'}}},
    memories: [{text: '甲知道門鎖著', knowers: ['a'], characterIds: [], access: {kind: 'known_event'}, epistemic: {kind: 'observation'}, credibility: 'likely', source: {turn: 1}},
      {text: '乙的舊說法', characterIds: ['b'], access: {kind: 'private'}, source: {turn: 2}}]};
  const v = backstageView(run);
  assert.deepEqual(v.characters.map(c => c.name), ['甲', '乙']);
  assert.deepEqual(v.characters[0].memories.map(m => m.text), ['甲知道門鎖著']);
  assert.deepEqual(v.characters[1].memories.map(m => m.text), ['乙的舊說法']);
  assert.equal(v.readOnly, true);
  assert(!JSON.stringify(v).match(/apiKey|api_key|secret/i));
});
