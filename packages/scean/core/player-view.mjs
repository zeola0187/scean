// Player projection (R3). Presentation only: it is derived from committed data,
// never written back into world state, and never widens what an Agent can read.
//
// Five separate notions are kept apart on purpose:
//  1. authoritative data      - run.state / turns / memories (unchanged here)
//  2. Agent access            - memory-policy.mjs (unchanged here)
//  3. player-allowed data     - committed prose plus PostStat's optional
//                               `playerView` notes, sanitized below
//  4. what the play UI shows  - playerNow() / turnPlayerView()
//  5. backstage               - the separate read-only operator view
//
// PostStat already runs once per turn and already reads the committed body, so
// it may add short natural-language notes about what the player character
// directly perceived. No extra model call is made. Notes that fail the checks
// below are dropped (the turn never fails because of them) and an absent or
// unusable note set degrades to "nothing to show", never to raw world data.

export const PLAYER_VIEW_LIMITS = Object.freeze({items: 12, textChars: 160, keyChars: 120});
export const PLAYER_VIEW_KINDS = Object.freeze({
  item: '持有物', promise: '約定', task: '進行中的事', relationship: '關係',
  place: '地點', condition: '狀態', knowledge: '得知', other: '其他'
});
const CATEGORIES = new Set(['locations', 'tasks', 'resources', 'equipment', 'effects', 'facts']);
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// Text that looks like machine data, internal identifiers or markup is not a
// player-facing sentence. Character ids are checked separately.
function unsafeText(text, ids) {
  if (/[{}[\]<>`]/.test(text)) return true;
  if (/[A-Za-z0-9]+_[A-Za-z0-9_]+/.test(text)) return true;
  if (/\b(?:stateChanges|world|characterId|memor(?:y|ies)|director|PostStat|Writer|JSON|null|undefined)\b/i.test(text)) return true;
  const lower = text.toLowerCase();
  for (const id of ids) if (/^[\x21-\x7e]+$/.test(id) && id.length > 1 && lower.includes(id.toLowerCase())) return true;
  return false;
}

// Deterministic leak guard (R3 5.2). A note that reuses a run of text from data
// the player has not been shown — a character's private state, private or
// known-event memories, initial cognition seeds, author/architect material —
// and that run is not in the prose the player has read, is dropped. This is a
// cheap textual guard, not semantic spoiler protection: a paraphrased secret
// still passes and relies on PostStat following its instruction.
const LEAK_WINDOW = 8;
const squash = v => String(v ?? '').replace(/[\s，。、「」『』！？：；,.!?:;"'（）()…—-]/g, '');
function strings(value, out = [], depth = 0) {
  if (depth > 6 || out.length > 4000) return out;
  if (typeof value === 'string') { if (value.length >= LEAK_WINDOW) out.push(value); }
  else if (Array.isArray(value)) for (const v of value) strings(v, out, depth + 1);
  else if (object(value)) for (const v of Object.values(value)) strings(v, out, depth + 1);
  return out;
}
export function hiddenCorpus(run, {stateAfter, memories = []} = {}) {
  const texts = [];
  for (const actor of Object.values(stateAfter?.characters ?? run?.state?.characters ?? {})) strings(actor?.private, texts);
  for (const m of [...(run?.memories ?? []), ...memories]) if (m?.access?.kind !== 'world_public') strings(m?.text, texts);
  strings(run?.snapshot?.characterCognitionSeeds, texts);
  strings(run?.snapshot?.authorBaseline, texts);
  return texts.map(squash).filter(t => t.length >= LEAK_WINDOW);
}
function leaks(text, corpus, readText) {
  const t = squash(text);
  if (t.length < LEAK_WINDOW || !corpus.length) return false;
  for (let i = 0; i + LEAK_WINDOW <= t.length; i++) {
    const w = t.slice(i, i + LEAK_WINDOW);
    if (readText.includes(w)) continue;
    if (corpus.some(c => c.includes(w))) return true;
  }
  return false;
}

/** Sanitize PostStat's optional playerView output. Returns null when nothing usable remains. */
export function sanitizePlayerView(raw, {characters = [], stateAfter = null, hidden = [], readText = ''} = {}) {
  const read = squash(readText);
  const list = Array.isArray(raw) ? raw : object(raw) && Array.isArray(raw.items) ? raw.items : null;
  if (!list) return null;
  const ids = characters.map(c => String(c?.id ?? '')).filter(Boolean);
  const names = new Map(characters.map(c => [String(c?.id ?? ''), String(c?.name ?? '')]));
  const world = object(stateAfter?.world) ? stateAfter.world : {};
  const items = [], seen = new Set();
  let dropped = 0;
  for (const entry of list.slice(0, PLAYER_VIEW_LIMITS.items * 2)) {
    if (!object(entry) || typeof entry.text !== 'string') { dropped++; continue; }
    const text = entry.text.replace(/\s+/g, ' ').trim();
    const kind = Object.hasOwn(PLAYER_VIEW_KINDS, entry.kind) ? entry.kind : 'other';
    if (!text || text.length > PLAYER_VIEW_LIMITS.textChars || unsafeText(text, ids.filter(id => id !== names.get(id))) || seen.has(text) || leaks(text, hidden, read)) { dropped++; continue; }
    let ref = null;
    if (object(entry.ref) && CATEGORIES.has(entry.ref.category) && typeof entry.ref.key === 'string' && entry.ref.key && entry.ref.key.length <= PLAYER_VIEW_LIMITS.keyChars) {
      const present = object(world[entry.ref.category]) && Object.hasOwn(world[entry.ref.category], entry.ref.key);
      ref = {category: entry.ref.category, key: entry.ref.key, ...(present ? {} : {gone: true})};
    }
    seen.add(text);
    items.push({kind, text, ...(ref ? {ref} : {})});
    if (items.length >= PLAYER_VIEW_LIMITS.items) break;
  }
  if (!items.length) return null;
  return {schemaVersion: 1, items, ...(dropped ? {dropped} : {})};
}

/** Remove the optional playerView from a PostStat proposal before strict validation. */
export function splitPlayerView(proposal) {
  if (!object(proposal) || !Object.hasOwn(proposal, 'playerView')) return {proposal, playerView: undefined};
  const {playerView, ...rest} = proposal;
  return {proposal: rest, playerView};
}

/** Validate a persisted turn.playerView (used by save import). */
export function validateStoredPlayerView(value) {
  if (!object(value) || value.schemaVersion !== 1 || !Array.isArray(value.items) || !value.items.length || value.items.length > PLAYER_VIEW_LIMITS.items) return false;
  for (const key of Object.keys(value)) if (!['schemaVersion', 'items', 'dropped'].includes(key)) return false;
  return value.items.every(i => object(i) && Object.hasOwn(PLAYER_VIEW_KINDS, i.kind) && typeof i.text === 'string' && i.text.length > 0 && i.text.length <= PLAYER_VIEW_LIMITS.textChars
    && Object.keys(i).every(k => ['kind', 'text', 'ref'].includes(k))
    && (i.ref === undefined || object(i.ref) && CATEGORIES.has(i.ref.category) && typeof i.ref.key === 'string' && Object.keys(i.ref).every(k => ['category', 'key', 'gone'].includes(k))));
}

/** Per-turn notes for the normal play panel. */
export function turnPlayerView(turn) {
  const v = turn?.playerView;
  if (!v || !validateStoredPlayerView(v)) return [];
  return v.items.map((i, index) => ({kind: i.kind, label: PLAYER_VIEW_KINDS[i.kind], text: i.text, index, ...(i.ref ? {thread: true} : {})}));
}

/**
 * Current player-facing situation, folded from the committed turns' notes.
 * A note anchored to a world entry stays only while that entry still exists;
 * a later note for the same entry replaces the earlier one. Unanchored notes
 * of lasting kinds are kept (latest first, bounded); momentary ones are not.
 */
export function playerNow(run, {limit = 18} = {}) {
  const turns = Array.isArray(run?.turns) ? run.turns : [];
  const world = object(run?.state?.world) ? run.state.world : {};
  const anchored = new Map(), loose = [], momentary = new Map(), lastTurn = turns.at(-1)?.turn ?? 0;
  for (const turn of turns) {
    const v = turn?.playerView;
    if (!v || !validateStoredPlayerView(v)) continue;
    for (const [index, item] of v.items.entries()) {
      if (item.ref) {
        const key = item.ref.category + '\u0000' + item.ref.key;
        if (item.ref.gone) anchored.delete(key); else anchored.set(key, {item, turn: turn.turn, commitId: turn.commitId, index});
      } else if (['promise', 'relationship', 'item', 'task'].includes(item.kind)) {
        loose.push({item, turn: turn.turn, commitId: turn.commitId, index});
      } else if (['place', 'condition'].includes(item.kind)) {
        // Where you are and how you are: only the newest note is current.
        momentary.set(item.kind, {item, turn: turn.turn, commitId: turn.commitId, index});
      }
    }
  }
  const rows = [];
  // Recency only; importance is the player's choice (pins). World state is not
  // consulted: an entry that changed without the player perceiving it must not
  // make its note vanish (that would leak).
  for (const row of anchored.values()) if (lastTurn - row.turn < 8) rows.push(row);
  // Unanchored notes have no world entry to expire them, so they age out:
  // promises and relationships stay longer than items and tasks.
  for (const row of loose) if (lastTurn - row.turn < (['promise', 'relationship'].includes(row.item.kind) ? 12 : 6)) rows.push(row);
  for (const row of momentary.values()) if (lastTurn - row.turn < 3) rows.push(row);
  rows.sort((a, b) => b.turn - a.turn);
  const groups = new Map();
  for (const {item, turn, commitId, index} of rows.slice(0, limit)) {
    if (!groups.has(item.kind)) groups.set(item.kind, []);
    groups.get(item.kind).push({text: item.text, turn, commitId, index, ...(item.ref ? {thread: true} : {})});
  }
  const order = Object.keys(PLAYER_VIEW_KINDS);
  return {schemaVersion: 1, groups: [...groups.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([kind, items]) => ({kind, label: PLAYER_VIEW_KINDS[kind], items})),
    backstageCount: Object.entries(world).filter(([c]) => c !== 'time').reduce((n, [, rows]) => n + (object(rows) ? Object.keys(rows).filter(k => k !== 'story_events').length : 0), 0)};
}

export const PLAYER_VIEW_RULE = 'Optional playerView: up to 12 short natural Traditional Chinese sentences about what the PLAYER CHARACTER directly saw, heard, received, promised, learned or now carries in finalBody of this turn, each {kind, text, ref?}. kind is one of item, promise, task, relationship, place, condition, knowledge, other. ref {category,key} points at the world entry the sentence describes; for an ongoing promise, task, item or relationship always give ref, and keep using the same key in later turns when that same thread changes, so the player can follow it. Write only what the player character perceived in finalBody; never hidden truths, NPC private thoughts, plans, director intentions, rules, internal keys, ids or JSON. Omit playerView when nothing player-visible changed. It is presentation only and never changes state.';
export const PLAYER_VIEW_SCHEMA = Object.freeze({type: 'array', maxItems: 12, items: {type: 'object', additionalProperties: false, required: ['kind', 'text'], properties: {
  kind: {enum: Object.keys(PLAYER_VIEW_KINDS)}, text: {type: 'string', minLength: 1, maxLength: 160},
  ref: {type: 'object', additionalProperties: false, required: ['category', 'key'], properties: {category: {enum: [...CATEGORIES]}, key: {type: 'string', minLength: 1, maxLength: 120}}}}}});
