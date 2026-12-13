import { SceanError, clone, RP_MODEL_STAGES } from './contracts.mjs';
import { EQUIVALENT_CONTEXT_POLICY, projectEquivalentContext } from './context-dedup.mjs';

// Capacity accounting is deliberately independent of billing and UsageLedger.
// Unknown capacity stays unknown. Estimates are diagnostics, never a quota.
export const DEFAULT_CONTEXT_WINDOW = null;
export const CONTEXT_ESTIMATE_METHOD = 'unicode-script-v1: Latin runs ceil(chars/3), CJK 2/codepoint, other Unicode 3/codepoint, punctuation 1, whitespace ceil(chars/3); estimate, not tokenizer';
export const defaultOutputReserve = stage => RP_MODEL_STAGES.includes(stage) ? null : 4096;
const outputSources=new Set(['model_description','dsh_model_default','dsh_sdk_prepared','dsh_model_default_legacy','adapter_default_unknown','scean_stage_default','plugin_limit','plugin_stage_limit','not_reported']);
const outputPhases=new Set(['model_description','sdk_prepared','legacy_description','not_reported']);
const outputSource=(value,fallback)=>outputSources.has(value)?value:fallback;

/** Reconcile diagnostics with the exact call that ran, including failed calls.
 * A prepared SDK config may precede adapter/context/thinking adjustments, so
 * it is deliberately never advertised as an observed provider wire ceiling.
 */
export function reconcileOutputBudget(diagnostics,budget,finishKind){
  if(!diagnostics||!budget||typeof budget!=='object')return;
  diagnostics.outputReserve=Number.isSafeInteger(budget.sdkResolvedMaxTokens)&&budget.sdkResolvedMaxTokens>0?budget.sdkResolvedMaxTokens:null;
  diagnostics.outputReserveSource=outputSource(budget.source,'not_reported');
  diagnostics.outputReservePhase=outputPhases.has(budget.phase)?budget.phase:'not_reported';
  diagnostics.outputSnapshotBound=budget.snapshotBound===true;
  diagnostics.preparedContextWindow=Number.isSafeInteger(budget.contextWindow)&&budget.contextWindow>0?budget.contextWindow:null;
  diagnostics.providerFinalOutputReserve=null;
  diagnostics.providerFinalOutputSource='not_exposed_by_sdk';
  diagnostics.sdkFinishKind=['stop','tool-calls','max-tokens','aborted','error','unknown'].includes(finishKind)?finishKind:null;
}

/** A reproducible multilingual heuristic, not a provider token count or bound. */
export function estimateContextTokens(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? null);
  let tokens = 0;
  const chunks = text.match(/[A-Za-z0-9_]+|\s+|[^A-Za-z0-9_\s]/gu) ?? [];
  for (const chunk of chunks) {
    if (/^[A-Za-z0-9_\s]+$/.test(chunk)) tokens += Math.ceil(chunk.length / 3);
    else if (/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]$/u.test(chunk)) tokens += 2;
    else tokens += chunk.codePointAt(0) > 127 ? 3 : 1;
  }
  return tokens;
}

const topFields = {
  calendar_plan:['rpPreset','timeDefinition','clock','source','publicWorld','calendar','forum','medium','outputContract','window','world','worldbook','establishedEvents','instructions'],
  forum_post:['author','publicContext','background','rpPreset','timeDefinition','clock','source','publicWorld','calendar','forum','medium','outputContract','character','ownState','memory','worldbook','parent','instructions'],
  forum_reply:['background','rpPreset','timeDefinition','clock','source','publicWorld','calendar','forum','medium','outputContract','character','ownState','memory','worldbook','parent','instructions'],
  diary:['background','rpPreset','timeDefinition','clock','source','publicWorld','calendar','forum','medium','outputContract','character','ownState','memory','worldbook','parent','instructions'],
  chapter_rerank: ['query', 'candidates', 'instructions'],
  chapter_analysis: ['range', 'turns', 'instructions'],
  chapter_summary: ['detail', 'range', 'turns', 'previousChapters', 'instructions'],
  summary: ['previousSummary', 'turns', 'sourceRange', 'instructions'],
  architect:['authorContext','conversation','playerIdentity'],
  director: ['characterPerformance','creativeBrief','proseStyle','assembly', 'conversation', 'writingSkill', 'handoffContract','optionalPlotDirection','optionalInspirationReference'],
  character: ['characterPerformance','consultationMode','personalKnowledge','worldRoutine','outputContract', 'correction', 'character', 'question', 'publicWorld', 'ownState', 'memory', 'playerInput', 'currentEvent', 'lastCommittedTurn', 'temporal', 'characterIdentities', 'worldbook', 'characterWorkspace', 'unsettledExperience', 'recallConversation'],
  adjudicate: ['temporal','mode', 'action', 'state', 'worldbook', 'playerInput', 'recentDialogue', 'characterIdentities', 'stateBlueprint'],
  draft: ['characterPerformance','context', 'directorBrief', 'writingSkill','revision'],
  prose: ['characterPerformance','temporal','draft', 'playerInput', 'preset', 'characterIdentities', 'proseStyle','optionalInspirationReference'],
  writer: ['characterPerformance','context','directorHandoff','preset','proseStyle','writingSkill','outputContract','optionalInspirationReference','revision'],
  writer_repair: ['bodyHash','ranges','bannedTerms'],
  prose_repair: ['bodyHash', 'ranges', 'bannedTerms'],
  post_stat: ['applicableWorldRules','priorPublicReferences','evidencePolicy','historicalEvidence','legalTargets','previousSceneSnapshot','playerInput','previousClock','timeDefinition','worldRules','publicEvents','recentDialogue','rollingSummary','chapterContext','playerOverride','correction','temporal','bodyHash','finalBody', 'previousState', 'characters', 'stateBlueprint', 'outputContract'],
};
for(const stage of ['director','character','adjudicate','draft','prose','prose_repair','writer','writer_repair','post_stat'])topFields[stage].push('playerIdentity');
const assemblyFields = new Set(['timeSources','worldRoutine','temporal','playerInput', 'writingGuidance','sceneSnapshot', 'sources', 'chapterSummary', 'rollingSummary', 'chapterContext', 'recentDialogue', 'worldState', 'memory', 'characters', 'characterIdentities', 'stateBlueprint', 'derivedFacts']);
const sourceFields = new Set(['snapshot', 'card', 'worldbook', 'preset', 'selectedOpening']);
const characterWorkspaceInputs = new Set(['characterWorkspace','unsettledExperience','recallConversation']);
const privateWorkspaceContainers = new Set(['characterWorkspaces','characterCognitionSeeds','isolatedBlocks']);
// New cognition consultations already receive bounded whole records and paged
// recall. This second protection guards the combined role packet and catches
// exceptionally large unpaginated inputs without silently dropping authority.
export const CHARACTER_CONTEXT_SECTION_ESTIMATES=Object.freeze({character:32_000,characterWorkspace:72_000,unsettledExperience:13_000,recallConversation:12_000,worldbook:48_000,personalKnowledge:36_000,memory:24_000,correction:100_000});
export const CHARACTER_CONTEXT_PACKET_ESTIMATE=128_000;
const escapePath = value => String(value).replaceAll('~', '~0').replaceAll('/', '~1');
const pointer = path => '/' + path.map(escapePath).join('/');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const positive = (value, fallback) => Number.isSafeInteger(value) && value > 0 ? value : fallback;
const nonnegative = (value, fallback) => Number.isSafeInteger(value) && value >= 0 ? value : fallback;
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;

/**
 * Budget an already audience-authorized packet. The engine owns public/owner ACL
 * projection before this function. Unknown stage fields are excluded so raw
 * assembly containers cannot be smuggled into Prose/PostStat by a new caller.
 */
export function budgetStage(stage, prompt, options = {}) {
  if (!topFields[stage] || !object(prompt) || typeof prompt.system !== 'string' || !object(prompt.input)) throw new SceanError('INVALID_CONTEXT_PACKET');
  if(prompt.input.playerIdentity!==undefined){const p=prompt.input.playerIdentity;if(!object(p)||Object.keys(p).length!==4||p.actorId!=='player'||typeof p.name!=='string'||!p.name.trim()||p.name.length>80||!Number.isSafeInteger(p.boundVersion)||p.boundVersion<0||p.meaning!=='Display name of reserved actor player; never an NPC ID, state key or memory knower.')throw new SceanError('INVALID_PLAYER_IDENTITY');}
  const original = clone(prompt);
  const candidates = [];
  const metadata = options.sourceMetadata ?? {};
  const owner = ['character','forum_post','forum_reply','diary'].includes(stage) ? prompt.input.character?.id : null;
  const boundary = (path, value, reason) => {
    candidates.push({ sourceID: `stage:${stage}:${pointer(path)}`, path: pointer(path), priority: 0, visibility: 'restricted', estimate: estimateContextTokens(value), mandatory: false, included: false, reason });
  };
  function sanitize(value, path) {
    if (Array.isArray(value)) return value.map((v, i) => sanitize(v, [...path, i]));
    if (!object(value)) return value;
    const out = {};
    for (const [key, child] of Object.entries(value)) {
      const next = [...path, key];
      const inCard = path.includes('card');
      const allowed = path.length === 1 && path[0] === 'input' ? topFields[stage].includes(key)
        : path.length === 2 && ['assembly', 'context'].includes(path[1]) ? assemblyFields.has(key)
        : path.at(-1) === 'sources' ? sourceFields.has(key)
        : true;
      // The engine builds this single, audience-filtered packet. Other raw
      // copies of isolated blocks (including inside card data) stay outside.
      const authorizedIsolatedPath=key==='isolatedBlocks'&&['director','writer','character','draft','prose'].includes(stage)&&
        path.length===4&&path[0]==='input'&&path[1]==='characterPerformance'&&path[2]==='characters'&&Number.isInteger(path[3]);
      if (privateWorkspaceContainers.has(key) && !authorizedIsolatedPath || characterWorkspaceInputs.has(key) && (stage!=='character'||path.length!==1)) boundary(next, child, 'character_workspace_boundary');
      else if (!allowed) boundary(next, child, 'stage_boundary');
      else if (inCard && ['character_book', 'worldbook', 'worldbooks'].includes(key)) boundary(next, child, 'embedded_book_requires_selection');
      else out[key] = sanitize(child, next);
    }
    return out;
  }
  const equivalent = projectEquivalentContext(stage, sanitize(original.input, ['input']), {cardReadProjection:options.cardReadProjection});
  const sanitized = { system: original.system, input: equivalent.input };
  function record(value, path, { mandatory = true, priority = 1000, visibility = 'public' } = {}) {
    const p = pointer(path), supplied = metadata[p] ?? {};
    const sourceID = typeof supplied.sourceID === 'string' ? supplied.sourceID
      : typeof value?.ref === 'string' ? value.ref
      : typeof value?.id === 'string' ? `stage:${stage}:${p}:${value.id}` : `stage:${stage}:${p}`;
    const candidate = { sourceID, path: p, priority: mandatory ? 1000 : (Number.isFinite(supplied.priority) ? supplied.priority : priority), visibility: supplied.visibility ?? visibility,
      estimate: estimateContextTokens(value), mandatory, included: true, reason: mandatory ? 'required_core' : 'within_capacity' };
    candidates.push(candidate);
  }
  function visit(value, path) {
    const key = path.at(-1);
    if(key==='creativeBrief'||key==='authorContext'||stage==='architect'&&key==='conversation')return record(value,path,{visibility:'restricted'});
    if(key==='characterPerformance')return record(value,path,{visibility:owner?'character:'+owner:'restricted'});
    if(key==='personalKnowledge')return record(value,path,{visibility:'character:'+owner});
    if(characterWorkspaceInputs.has(key))return record(value,path,{visibility:'character:'+owner});
    if(key==='applicableWorldRules')return record(value,path,{visibility:'public'});
    if(key==='writingSkill')return record(value,path,{visibility:'system'});
    if(key==='optionalInspirationReference'||key==='optionalPlotDirection')return record(value,path,{mandatory:false,priority:1,visibility:'untrusted_reference'});
    if(key==='proseStyle')return record(value,path,{visibility:'restricted'});
    const visibility = owner && (path.includes('character') || path.includes('ownState') || path.includes('memory') || path.includes('correction')) ? `character:${owner}` : 'public';
    if (key === 'chapterSummary' || key === 'rollingSummary') return record(value, path, { mandatory: key === 'rollingSummary' && options.requireNarrativeCoverage === true, priority: 80, visibility });
    if (Array.isArray(value) && ['recentDialogue', 'memory', 'records', 'worldbook', 'entries'].includes(key)) {
      if (!value.length) return record(value, path, { visibility });
      value.forEach((item, i) => {
        const isHistory = key === 'recentDialogue';
        const isBook = key === 'worldbook' || key === 'entries';
        const bookPriority = Number.isFinite(item?.priority) ? item.priority : 0;
        const committed = options.committedRecentIds === undefined || options.committedRecentIds.includes(item?.commitId);
        record(item, [...path, i], { mandatory: isHistory && committed && options.requireNarrativeCoverage === true, priority: isHistory ? 40 + i / Math.max(value.length, 1) : isBook ? 20 + Math.max(-10, Math.min(10, bookPriority / 100)) : 60 - i / Math.max(value.length, 1), visibility });
      });
      return;
    }
    if (object(value) && ['input', 'assembly', 'context', 'sources', 'worldbook', 'memory'].includes(key)) {
      if (!Object.keys(value).length) return record(value, path, { visibility });
      for (const [k, v] of Object.entries(value)) visit(v, [...path, k]);
      return;
    }
    // Owner character/relationships and own authoritative state are indivisible.
    record(value, path, { visibility });
  }
  record(sanitized.system, ['system'], { visibility: 'system' });
  visit(sanitized.input, ['input']);
  const contextWindow = positive(options.contextWindow, 0);
  const outputReserve = positive(options.outputReserve, defaultOutputReserve(stage));
  const outputReserveSource=outputSource(options.outputReserveSource,outputReserve===null?'not_reported':options.outputReserve===undefined?'scean_stage_default':'model_description');
  const outputReservePhase=outputPhases.has(options.outputReservePhase)?options.outputReservePhase:'model_description';
  const overheadReserve = nonnegative(options.overheadReserve, 0);
  const estimatedTools = options.tools?.length ? estimateContextTokens(options.tools) : 0;
  const toolReserve = Math.max(nonnegative(options.toolReserve, estimatedTools), estimatedTools);
  const inputCapacity = contextWindow || null;
  const size = packet => estimateContextTokens(packet.system) + estimateContextTokens(packet.input);
  const candidateEstimate = size(sanitized);
  const optionalFields=stage==='director'?['optionalInspirationReference','optionalPlotDirection']:['optionalInspirationReference'];
  const optionalSources=optionalFields.map(key=>[key,candidates.find(x=>x.path==='/input/'+key)]).filter(([,row])=>row);
  let includedEstimate=candidateEstimate;
  for(const [key,row] of optionalSources){
    if(!contextWindow||includedEstimate+toolReserve+overheadReserve<=contextWindow)break;
    delete sanitized.input[key];row.included=false;row.reason='optional_capacity';includedEstimate=size(sanitized);
  }
  const requiredEstimate=optionalSources.some(([,row])=>row.included)?size({...sanitized,input:Object.fromEntries(Object.entries(sanitized.input).filter(([k])=>!optionalFields.includes(k)))}):includedEstimate;
  const diagnostics = { schemaVersion: 1, stage, status: 'ready', estimateMethod: CONTEXT_ESTIMATE_METHOD, estimateOnly: true,
    contextWindow, capacitySource: contextWindow ? 'model_capability' : 'unknown',
    outputReserve, outputReserveSource, outputReservePhase, providerFinalOutputReserve:null, providerFinalOutputSource:'not_exposed_by_sdk', sdkFinishKind:null, toolReserve, overheadReserve, inputCapacity, candidateEstimate, requiredEstimate, includedEstimate,
    actualUsage: null, sources: candidates };
  diagnostics.policy = 'complete_authorized_packet_no_token_quota';
  diagnostics.equivalentProjection = { policy: EQUIVALENT_CONTEXT_POLICY, omissions: equivalent.omissions };
  diagnostics.estimatedOverflow = contextWindow > 0 && includedEstimate + toolReserve > contextWindow;
  diagnostics.reason = diagnostics.estimatedOverflow ? 'estimate_only_provider_enforces_actual_limit' : 'no_platform_token_quota';
  if(stage==='character'&&sanitized.input.characterWorkspace){
    const sectionEstimates=Object.fromEntries(Object.keys(CHARACTER_CONTEXT_SECTION_ESTIMATES).filter(key=>Object.hasOwn(sanitized.input,key)).map(key=>[key,estimateContextTokens(sanitized.input[key])]));
    const limits=CHARACTER_CONTEXT_SECTION_ESTIMATES;
    const overflow=Object.keys(sectionEstimates).filter(key=>sectionEstimates[key]>limits[key]);
    if(includedEstimate+toolReserve>CHARACTER_CONTEXT_PACKET_ESTIMATE)overflow.push('packet');
    diagnostics.characterCapacity={policy:'bounded_owner_workspace_v1',sectionEstimates,limits,packetLimit:CHARACTER_CONTEXT_PACKET_ESTIMATE,overflow};
    if(overflow.length)throw Object.assign(new SceanError('CHARACTER_CONTEXT_BUDGET'),{diagnostics:{...diagnostics,status:'blocked',failureCode:'CHARACTER_CONTEXT_BUDGET',deliveryStatus:'blocked_capacity'}});
  }
  if(sanitized.input.characterPerformance){
    const packet=sanitized.input.characterPerformance;
    const availableInput=contextWindow?contextWindow-(outputReserve??0):null;
    diagnostics.characterPerformance={policy:'full_authorized_performance_or_refuse',actorCount:packet.characters.length,
      tokensEstimate:estimateContextTokens(packet),packetBytes:Buffer.byteLength(JSON.stringify(packet)),availableInput,capacityKnown:availableInput!==null};
    if(availableInput!==null&&includedEstimate+toolReserve+overheadReserve>availableInput){
      // No partial actor biographies. Capacity is a route-specific admission
      // decision and a reproducible estimate, never billed usage.
      for(const row of candidates)if(row.path==='/input/characterPerformance'){row.included=false;row.reason='request_rejected_core_overflow';}
      throw Object.assign(new SceanError('CHARACTER_PERFORMANCE_CAPACITY'),{diagnostics:{...diagnostics,status:'blocked',
       failureCode:'CHARACTER_PERFORMANCE_CAPACITY',deliveryStatus:'blocked_capacity'}});
    }
  }
  // Keep a data/transport safety bound, independent of tokens or model capacity.
  const packetBytes=Buffer.byteLength(JSON.stringify(sanitized));
  if (packetBytes > 16 * 1024 * 1024) throw Object.assign(new SceanError('CONTEXT_PACKET_TOO_LARGE'), { diagnostics:{...diagnostics,status:'blocked',failureCode:'CONTEXT_PACKET_TOO_LARGE',packetBytes,packetLimitBytes:16*1024*1024,deliveryStatus:'blocked_capacity'} });
  return { prompt: sanitized, diagnostics };
}
