// 釘選 (pins): the player's own choice of what matters. Stored per Run beside the
// run, outside story state, never sent to any model and never read by the
// Director or Characters. A pin follows a *thread* — the world entry a
// player-visible note is anchored to — so its text keeps up with the story, but
// only through later player-visible notes. It never reads world state itself:
// an entry that changes or disappears without the player perceiving it leaves
// the pin as it was (no leak). Notes without an anchor are pinned as a fixed
// record of that section.
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {SceanError} from '../core/contracts.mjs';
import {validateStoredPlayerView, PLAYER_VIEW_KINDS} from '../core/player-view.mjs';

export const MAX_PINS = 20;
const fail = code => { throw new SceanError(code); };
const pinsFile = (store, runId) => path.join(store.runDir(runId), 'player-pins.json');
const threadKey = ref => ref.category + '\u0000' + ref.key;

async function readRecord(store, runId) {
  try { const v = JSON.parse(await readFile(pinsFile(store, runId), 'utf8')); if (v?.schemaVersion === 1 && Array.isArray(v.pins)) return v; } catch {}
  return {schemaVersion: 1, pins: []};
}

function notesOf(run) {
  const rows = [];
  for (const turn of run.turns ?? []) {
    const v = turn?.playerView;
    if (!v || !validateStoredPlayerView(v)) continue;
    v.items.forEach((item, index) => rows.push({turn: turn.turn, commitId: turn.commitId, index, item}));
  }
  return rows;
}

/** Current view of every pin, resolved against the live (committed, not retired) turns. */
export function resolvePins(run, pins) {
  const notes = notesOf(run), live = new Set((run.turns ?? []).map(t => t.commitId));
  const out = [], dropped = [];
  for (const pin of pins) {
    if (!live.has(pin.commitId)) { dropped.push({id: pin.id, label: pin.label}); continue; }
    if (pin.kind === 'thread') {
      const history = notes.filter(n => n.item.ref && threadKey(n.item.ref) === threadKey(pin.ref) && n.turn >= pin.turn);
      const latest = history.at(-1);
      if (!latest) { dropped.push({id: pin.id, label: pin.label}); continue; }
      out.push({id: pin.id, kind: 'thread', label: pin.label, text: latest.item.text, turn: latest.turn, since: pin.turn,
        ended: latest.item.ref.gone === true, updates: history.length - 1,
        history: history.slice(-8).map(n => ({turn: n.turn, text: n.item.text}))});
    } else {
      const source = notes.find(n => n.commitId === pin.commitId && n.item.text === pin.text);
      if (!source) { dropped.push({id: pin.id, label: pin.label}); continue; }
      out.push({id: pin.id, kind: 'snapshot', label: pin.label, text: pin.text, turn: source.turn});
    }
  }
  return {pins: out, dropped};
}

export async function playerPins(store, run) {
  const {pins} = await readRecord(store, run.runId);
  return {runId: run.runId, limit: MAX_PINS, ...resolvePins(run, pins)};
}

export async function addPlayerPin(store, runId, {commitId, index, expectedLifecycleRevision = 0}, {now = () => new Date().toISOString()} = {}) {
  if (typeof commitId !== 'string' || !Number.isSafeInteger(index) || index < 0 || index > 32) fail('PIN_INVALID');
  return store.withRunLock(runId, async () => {
    const run = await store.read(runId);
    if ((run.recycle?.revision ?? 0) !== expectedLifecycleRevision) fail('RUN_LIFECYCLE_CHANGED');
    const turn = (run.turns ?? []).find(t => t.commitId === commitId);
    if (!turn || !turn.playerView || !validateStoredPlayerView(turn.playerView)) fail('PIN_SOURCE_NOT_FOUND');
    const item = turn.playerView.items[index];
    if (!item) fail('PIN_SOURCE_NOT_FOUND');
    return store.withRunLock(runId, async () => {
      const record = await readRecord(store, runId);
      const pin = item.ref
        ? {id: 'pin-' + randomUUID(), kind: 'thread', ref: {category: item.ref.category, key: item.ref.key}, commitId, turn: turn.turn, label: PLAYER_VIEW_KINDS[item.kind], createdAt: now()}
        : {id: 'pin-' + randomUUID(), kind: 'snapshot', commitId, turn: turn.turn, text: item.text, label: PLAYER_VIEW_KINDS[item.kind], createdAt: now()};
      // Idempotent: pinning the same thread (or the same fixed note) twice keeps one pin.
      const liveIds=new Set(resolvePins(run,record.pins).pins.map(p=>p.id));
      const active=record.pins.filter(p=>liveIds.has(p.id));
      const existing = active.find(p => pin.kind === 'thread' ? p.kind === 'thread' && threadKey(p.ref) === threadKey(pin.ref) : p.kind === 'snapshot' && p.commitId === commitId && p.text === pin.text);
      if (existing) return {pin: existing, created: false};
      if (active.length >= MAX_PINS) fail('PIN_LIMIT');
      await store.atomic(pinsFile(store, runId), {schemaVersion: 1, pins: [...active, pin]}, {commit: true});
      return {pin, created: true};
    }, {namespace: 'player-pins'});
  });
}

export async function removePlayerPin(store, runId, pinId, {expectedLifecycleRevision = 0} = {}) {
  if (typeof pinId !== 'string' || !/^pin-[0-9a-f-]{36}$/.test(pinId)) fail('PIN_INVALID');
  return store.withRunLock(runId, async () => {
    const run = await store.read(runId);
    if ((run.recycle?.revision ?? 0) !== expectedLifecycleRevision) fail('RUN_LIFECYCLE_CHANGED');
    return store.withRunLock(runId, async () => {
      const record = await readRecord(store, runId), pins = record.pins.filter(p => p.id !== pinId);
      if (pins.length === record.pins.length) return {removed: false};
      await store.atomic(pinsFile(store, runId), {schemaVersion: 1, pins}, {commit: true});
      return {removed: true};
    }, {namespace: 'player-pins'});
  });
}
