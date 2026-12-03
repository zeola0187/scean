// R1: one deterministic readiness contract for the creation Agent, the
// creation page and publishing. It only reads the saved card; it never edits,
// relaxes a validation or decides anything creative. Each gap says who can
// close it: the Agent with an existing tool (system contract work), or the
// author (a genuine creative choice). Publishing still runs every original
// validation; this module only makes the gaps visible early and in one place.
import { validateRoster } from './w01/core/contracts.mjs';

const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = v => typeof v === 'string' && v.trim().length > 0;

export function workReadiness(saved, { seeds } = {}) {
  const items = [];
  const add = (id, ok, row) => items.push({ id, status: ok ? 'ok' : 'missing', ...row });
  const data = saved?.card?.data ?? {};
  const scean = object(data.extensions?.scean) ? data.extensions.scean : {};

  add('saved_card', saved?.type === 'card' && Number.isSafeInteger(saved?.revision), {
    who: 'author', title: '已保存的工作卡', detail: '先選取並保存一張工作卡。' });

  const openings = [data.first_mes, ...(Array.isArray(data.alternate_greetings) ? data.alternate_greetings : [])].filter(text);
  add('opening', openings.length > 0, { who: 'agent', tool: 'card_patch_fields',
    title: '開場', detail: openings.length ? `有 ${openings.length} 個開場。` : '還沒有開場白；請依作者的構想寫一個開場（/data/first_mes）。' });

  let roster = null, rosterProblem = null;
  const raw = scean.characters;
  if (!Array.isArray(raw) || !raw.length) rosterProblem = '還沒有角色名冊。請為故事中的每位角色建立穩定 ID、名稱與專屬背景。';
  else {
    try { validateRoster(raw); roster = raw; }
    catch (error) { rosterProblem = '角色名冊未通過檢查：' + (error?.message ?? error?.code ?? '格式不符'); }
  }
  add('roster', !!roster, { who: 'agent', tool: 'card_bind_scean_character',
    title: '角色名冊', detail: roster ? `${roster.length} 位角色：${roster.map(a => a.name).join('、')}` : rosterProblem });

  const cognition = saved?.character_cognition;
  const required = cognition?.required === true;
  let covered = cognition?.present === true;
  let missingIds = [];
  if (roster && Array.isArray(seeds?.characters)) {
    const have = new Set(seeds.characters.map(s => s?.characterId ?? s?.id));
    missingIds = roster.map(a => a.id).filter(id => !have.has(id));
    covered = covered && missingIds.length === 0;
  }
  add('character_cognition', !required || covered, { who: 'agent', tool: 'cardstudio_scean_character_cognition',
    title: '角色初始認知', detail: !required ? '這部作品不需要初始認知。' : covered ? '每位角色都有初始認知。'
      : missingIds.length ? '缺少這些角色的初始認知：' + missingIds.join('、') : '請為名冊中的每位角色寫下他們一開始知道、相信與不知道的事。' });

  const ready = items.every(i => i.status === 'ok');
  return { schemaVersion: 1, documentId: saved?.id ?? null, revision: saved?.revision ?? null, ready,
    items, nextAgentSteps: items.filter(i => i.status === 'missing' && i.who === 'agent').map(i => ({ id: i.id, tool: i.tool, detail: i.detail })),
    authorDecisions: items.filter(i => i.status === 'missing' && i.who === 'author').map(i => ({ id: i.id, detail: i.detail })) };
}

/** One player-language message the author can send to the creation Agent. */
export function readinessRequestText(readiness) {
  const gaps = (readiness?.items ?? []).filter(i => i.status === 'missing' && i.who === 'agent');
  if (!gaps.length) return '請審閱這份作品';
  return '請先用開演檢查（cardstudio_scean_readiness）補齊：' + gaps.map(g => g.title).join('、') + '。需要我決定的創作選擇再問我；補齊並保存後，請審閱這份作品。';
}
