// Backstage viewer (R3): a read-only, spoiler-inclusive view of the SAME
// canonical Run the Agents and the play panel use. It is computed from a fresh
// store read and never written back; opening it changes no Agent cognition or
// state. It deliberately excludes model routing, attempt prompts, receipts and
// anything credential-like, which are not story data.
//
// Every row is labelled with what kind of truth it is:
//   established - committed world/character state and world_public memories
//   subjective  - a character's own cognition, beliefs, rumours, private memory
//   proposal    - architect possibilities/notes that are not adopted facts
import {authorView} from './author-workspace.mjs';
import {eligibleMemory} from './memory-policy.mjs';
import {clone} from './contracts.mjs';

const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const SECRET_KEY = /(api[-_]?key|secret|token|password|credential|authorization|bearer)/i;
// Defensive: story data should never contain credentials, but strip keys that
// look like them anywhere in the copied tree.
export function stripSecrets(value, depth = 0) {
  if (depth > 40) return null;
  if (Array.isArray(value)) return value.map(v => stripSecrets(v, depth + 1));
  if (!object(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([k]) => !SECRET_KEY.test(k)).map(([k, v]) => [k, stripSecrets(v, depth + 1)]));
}

// A confirmed fact stays a fact even when only some characters know it
// (known_event); beliefs, rumours and unverified claims are subjective.
function memoryTruth(m) {
  const kind = m?.epistemic?.kind, cred = m?.credibility;
  if (kind === 'fact' && cred === 'confirmed') return 'established';
  return 'subjective';
}

function diff(before = {}, after = {}) {
  const rows = [];
  for (const category of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])) {
    const x = before?.[category] ?? {}, y = after?.[category] ?? {};
    if (!object(x) || !object(y)) continue;
    for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
      if (JSON.stringify(x[key]) === JSON.stringify(y[key])) continue;
      rows.push({category, key, kind: key in x ? (key in y ? 'changed' : 'removed') : 'added', ...(key in x ? {before: clone(x[key])} : {}), ...(key in y ? {after: clone(y[key])} : {})});
    }
  }
  return rows;
}

export function backstageView(run, {turnLimit = 60} = {}) {
  const names = new Map((run.snapshot?.characters ?? []).map(c => [c.id, c.name]));
  // Every cast member is listed, even one whose State has no character section yet (cards without
  // per-character fields), so the backstage never shows an empty cast while memories exist.
  const stateChars = run.state?.characters ?? {};
  const knows = (m, id) => [...(Array.isArray(m.knowers) ? m.knowers : []), ...(Array.isArray(m.characterIds) ? m.characterIds : [])].includes(id);
  const characters = [...new Set([...names.keys(), ...Object.keys(stateChars)])].map(id => [id, stateChars[id]]).map(([id, value]) => ({
    id, name: names.get(id) ?? id, public: clone(value?.public ?? {}), private: clone(value?.private ?? {}),
    workspace: run.characterWorkspaces?.[id] ? clone(run.characterWorkspaces[id]) : null,
    memories: (run.memories ?? []).filter(m => knows(m, id)).map(m => ({truth: memoryTruth(m), text: m.text, access: m.access?.kind ?? null, epistemic: m.epistemic?.kind ?? null, credibility: m.credibility ?? null, turn: m.source?.turn ?? null}))
  }));
  const turns = (run.turns ?? []).slice(-turnLimit).map(t => ({turn: t.turn, commitId: t.commitId, input: t.input,
    world: diff(t.stateBefore?.world, t.stateAfter?.world),
    characters: Object.keys({...(t.stateBefore?.characters ?? {}), ...(t.stateAfter?.characters ?? {})}).map(id => ({id, name: names.get(id) ?? id,
      public: diff(t.stateBefore?.characters?.[id]?.public, t.stateAfter?.characters?.[id]?.public),
      private: diff(t.stateBefore?.characters?.[id]?.private, t.stateAfter?.characters?.[id]?.private)})).filter(c => c.public.length || c.private.length),
    playerView: t.playerView ? clone(t.playerView.items) : []})).reverse();
  // Read the current revision through the same journal replay as the Architect.
  // Notes and possibilities are not established facts; character knowledge remains subjective.
  const plans=(authorView(run)?.records ?? []).filter(e=>e.status==='active'&&['possibility','truth','knowledge','note'].includes(e.kind))
    .map(e=>({truth:e.kind==='truth'?'established':e.kind==='knowledge'?'subjective':'proposal',kind:e.kind,title:e.title,text:e.text,id:e.id,revision:e.revision}));
  return stripSecrets({schemaVersion: 1, runId: run.runId, version: run.version, head: run.head ?? null, turnCount: run.turns?.length ?? 0,
    readOnly: true, legend: {established: '已成立的事實', subjective: '角色的主觀認知（可能錯）', proposal: '未採用的構想／計畫'},
    world: {truth: 'established', data: clone(run.state?.world ?? {})},
    characters, turns, turnsTruncated: (run.turns?.length ?? 0) > turnLimit,
    publicMemories: (run.memories ?? []).filter(m => eligibleMemory(m,{runId:run.runId,audience:'public'})).map(m => ({text: m.text, turn: m.source?.turn ?? null})),
    playerHistory: (run.playerHistory ?? []).map(p => ({text: p.text, turn: p.source?.turn ?? null, epistemic: p.epistemic?.kind ?? null})),
    chapters: (run.narrative?.chapterSummaries ?? []).filter(c => c.current !== false).map(c => ({title: c.title ?? null, summary: c.summary ?? null, startTurn: c.startTurn ?? null, endTurn: c.endTurn ?? null})),
    architect: plans.length ? {plans} : null,
    raw: {state: clone(run.state ?? {}), memories: clone(run.memories ?? []), playerHistory: clone(run.playerHistory ?? []), characterWorkspaces: clone(run.characterWorkspaces ?? {})}});
}
