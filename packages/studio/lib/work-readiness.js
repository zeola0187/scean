// R1: one deterministic readiness contract for the creation Agent, the
// creation page and publishing. It only reads the saved card; it never edits,
// relaxes a validation or decides anything creative. Each gap says who can
// close it: the Agent with an existing tool (system contract work), or the
// author (a genuine creative choice). Publishing still runs every original
// validation; this module only makes the gaps visible early and in one place.
import { fail } from './codec.js';
import {validateCharacterSources} from './character-sources.js';
import {validateCharacterCognitionSeeds,validateRoster} from './w01/core/contracts.mjs';
import {routinePolicy} from './w01/core/world-routine.mjs';

const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = v => typeof v === 'string' && v.trim().length > 0;

// Snapshot and checklist resolve the same defaults and portable overrides.
export function effectiveStudioRoutineDefinition(saved){
  const effective=saved?.portableBaseline?.effective;
  if(effective&&Object.hasOwn(effective,'worldRoutineDefinition'))return effective.worldRoutineDefinition;
  const authored=saved?.card?.data?.extensions?.scean?.worldRoutineDefinition;
  return authored===undefined?{schemaVersion:1,calendar:true,forum:true}:authored;
}

export function resolveRoster(card, characters) {
  const roster=characters??card?.data?.extensions?.scean?.characters;
  if(!Array.isArray(roster)||!roster.length||roster.length>100)fail('SCEAN_ROSTER_REQUIRED','請設定角色名冊：至少一位角色的穩定 ID、名稱與專屬背景；不會以卡名猜測 main。');
  const ids=new Set();
  for(const actor of roster){
    if(!actor||typeof actor!=='object'||Array.isArray(actor)||typeof actor.id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(actor.id)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9]|constructor|prototype)$/i.test(actor.id)||typeof actor.name!=='string'||!actor.name.trim()||actor.name.length>500||typeof actor.description!=='string'||!actor.description.trim()||actor.description.length>100000)fail('SCEAN_CHARACTERS','每位角色需要合法穩定 ID、非空名稱與專屬背景；背景未知時請明示未知，不得杜撰。');
    if(actor.id==='player')fail('RESERVED_ACTOR_ID','player is not an NPC ID.');
    if(ids.has(actor.id))fail('SCEAN_CHARACTERS','角色 ID 不可重複；同名角色請使用不同 ID 與可辨識的背景。');
    ids.add(actor.id);
  }
  // The same portable core contract used at Runtime creation also validates
  // identity/relationships/JSON before the dedicated binding tool can save.
  try{validateRoster(roster);}catch(error){fail(error.code,error.message);}
  return structuredClone(roster);
}
export function workReadiness(saved, { seeds, characters, worldbook, sourceMissing=false } = {}) {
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
  const raw = characters ?? saved?.portableBaseline?.characters ?? scean.characters;
  if (!Array.isArray(raw) || !raw.length) rosterProblem = '還沒有角色名冊。請為故事中的每位角色建立穩定 ID、名稱與專屬背景。';
  else {
    try { roster = resolveRoster(saved.card,raw); }
    catch (error) { rosterProblem = '角色名冊未通過檢查：' + (error?.message ?? error?.code ?? '格式不符'); }
  }
  add('roster', !!roster, { who: 'agent', tool: 'card_bind_scean_character',
    title: '角色名冊', detail: roster ? `${roster.length} 位角色：${roster.map(a => a.name).join('、')}` : rosterProblem });

  const cognition = saved?.character_cognition;
  const required = cognition?.required === true;
  let covered = cognition?.present === true && seeds != null;
  let missingIds = [];
  let seedError;
  if (roster && Array.isArray(seeds?.characters)) {
    const have = new Set(seeds.characters.map(s => s?.characterId ?? s?.id));
    missingIds = roster.map(a => a.id).filter(id => !have.has(id));
    covered = covered && missingIds.length === 0;
  }
  if(roster&&seeds!=null){
    try{validateCharacterCognitionSeeds(seeds,roster);}
    catch(error){seedError=error?.code??'INVALID_COGNITION';}
  }
  add('character_cognition', (!required || covered)&&!seedError, { who: 'agent', tool: 'cardstudio_scean_character_cognition',
    title: '角色初始認知', detail: seedError ? '已保存的初始認知與目前名冊或格式不符，請重新核對。'
      : !required ? '這部作品不需要初始認知。' : covered ? '每位角色都有初始認知。'
      : missingIds.length ? '缺少這些角色的初始認知：' + missingIds.join('、') : '請為名冊中的每位角色寫下他們一開始知道、相信與不知道的事。',
    ...(seedError?{reason:seedError}:{}) });

  const attached=Boolean(saved?.portableBaseline?.worldbookDocumentId);
  const sourcePending=attached&&!worldbook&&!sourceMissing;
  const book=worldbook?.card?.data?.character_book??data.character_book??{entries:[]};
  if(sourceMissing)add('attached_worldbook',false,{who:'author',title:'附屬世界書',reason:'SCEAN_WORLDBOOK',
    detail:'劇本的附屬世界書找不到或無法讀取，請補回原本的來源；不會以空白資料替代。'});
  else if(sourcePending)items.push({id:'attached_worldbook',status:'not_checked',title:'附屬世界書',
    detail:'獨立附屬來源會在準備這個確切版本時核對。'});
  const sourceProblems=[];
  for(const actor of roster??[]){
    // A references check may inspect source bytes, but never echoes them.
    if(sourceMissing||sourcePending&&actor.sourceBindings?.sources?.some?.(x=>x?.kind==='worldbook_entry'))continue;
    try{validateCharacterSources(actor,{card:saved.card,worldbook:book});}
    catch(error){sourceProblems.push({id:actor.id,reason:error?.code??'CHARACTER_SOURCE_BINDING'});}
  }
  if(sourceProblems.length)add('character_sources',false,{who:'agent',tool:'card_bind_scean_character',title:'人物來源',
    reason:sourceProblems[0].reason,detail:'人物設定的已綁定來源缺少、格式不符或已變更，請核對：'+sourceProblems.map(x=>x.id).join('、')+'。不能只移除連結來通過檢查。'});

  const def=effectiveStudioRoutineDefinition(saved);
  let routine;
  if(roster){
    try{routine=routinePolicy(def,roster);}
    catch(error){add('world_routine',false,{who:'author',title:'日曆與論壇設定',reason:error?.code??'ROUTINE_POLICY',
      detail:'日曆／論壇設定不能用於目前名冊或格式。請確認版本、媒介與作者角色。'});}
  }
  if(def?.forum===true&&(def.medium==null||roster&&!routine?.medium?.label?.trim())){
    // Same policy as Runtime formalReadiness: a structurally valid trial
    // without a forum medium remains possible; only reviewed publication and
    // formal opening require it. An invalid routine is a separate trial gap.
    const missing=def.medium==null;
    add('forum_medium',false,{who:'author',title:'論壇媒介',formalOnly:true,reason:missing?'FORUM_MEDIUM_REQUIRED':'FORUM_MEDIUM_INVALID',
      detail:missing?'論壇已啟用，但沒有設定媒介。正式發布前請設定論壇名稱和 ID；作品不需要論壇時可以關閉。'
        :'論壇已啟用，但媒介或適用條件無效。請修正設定，或關閉不需要的論壇。'});
  }

  const ready = items.every(i => i.status !== 'missing');
  const trialBlocked=items.some(i=>i.status==='missing'&&!i.formalOnly);
  // This is a structural precheck, never a promise that a later, separately
  // authorized operation will begin, or that the next selected snapshot is equal.
  const workflow={
    save:saved?.type==='card'&&Number.isSafeInteger(saved?.revision)?'saved_draft':'unsaved',
    trial:trialBlocked?'blocked':sourcePending?'source_unchecked':'precheck_passed',
    publish:!ready?'blocked':sourcePending?'source_unchecked':'review_required',
    formalStart:!ready?'blocked':sourcePending?'source_unchecked':'published_script_required',
  };
  return { schemaVersion: 1, documentId: saved?.id ?? null, revision: saved?.revision ?? null, ready,
    workflow, items, nextAgentSteps: items.filter(i => i.status === 'missing' && i.who === 'agent').map(i => ({ id: i.id, tool: i.tool, detail: i.detail })),
    authorDecisions: items.filter(i => i.status === 'missing' && i.who === 'author').map(i => ({ id: i.id, detail: i.detail })) };
}

/** One player-language message the author can send to the creation Agent. */
export function readinessRequestText(readiness) {
  const gaps = (readiness?.items ?? []).filter(i => i.status === 'missing' && i.who === 'agent');
  if (!gaps.length) return '請審閱這份作品';
  return '請先用開演檢查（cardstudio_scean_readiness）補齊：' + gaps.map(g => g.title).join('、') + '。需要我決定的創作選擇再問我；補齊並保存後，請審閱這份作品。';
}
