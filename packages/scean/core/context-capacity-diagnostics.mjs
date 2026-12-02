import { estimateContextTokens } from './context-budget.mjs';

const asArray = value => Array.isArray(value) ? value : [];
const bytes = value => Buffer.byteLength(JSON.stringify(value ?? null), 'utf8');
const measure = value => ({ bytes: bytes(value), estimatedTokens: estimateContextTokens(value) });
const count = value => ({ count: asArray(value).length, ...measure(asArray(value)) });
const readSources = new Set(['workspace', 'worldbook', 'character', 'history']);

export function workspaceCapacity(view, characterIds=[]) {
  if(!view) return null;
  // Contents stay in their existing authority/ACL lanes. A roster ID, not a
  // private record ID, is enough to correlate sizing in owner inspection.
  const records = asArray(view.records).filter(r => r.status === 'active');
  const perCharacter = new Map(characterIds.map(id => [id, []]));
  for (const {kind,characterId,id,revision,text} of records) {
    if(kind==='knowledge' && perCharacter.has(characterId)) perCharacter.get(characterId).push({id,revision,text});
  }
  return {
    schemaVersion: 1,
    activeRecords: count(records),
    brief: measure(view.brief),
    workspace: measure(view),
    perCharacter: [...perCharacter].map(([characterId, rows])=>({characterId,...count(rows)})),
  };
}

function readArgument(value) {
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return null; }
  }
  return value;
}
function authorReads(conversation) {
  const calls = new Map(), seen = new Map(), read = [];
  for (const row of asArray(conversation)) {
    if (row.role==='assistant') {
      for(const call of asArray(row.toolCalls)) {
        if(call.name!=='author_read'||typeof call.id!=='string') continue;
        const arg=readArgument(call.arguments);
        calls.set(call.id,{source:readSources.has(arg?.source)?arg.source:'unknown',
          argumentKey:JSON.stringify([arg?.source??null,arg?.id??null,arg?.query??null])});
      }
    }
    if(row.role==='tool'&&row.name==='author_read') {
      const call=calls.get(row.toolCallId), argumentKey=call?.argumentKey??null;
      const repeatedQuery=argumentKey!==null && seen.has(argumentKey);
      const content=JSON.stringify(row.result??null), repeatsResult=repeatedQuery&&seen.get(argumentKey).has(content);
      if(argumentKey!==null){if(!repeatedQuery)seen.set(argumentKey,new Set());seen.get(argumentKey).add(content);}
      read.push({source:call?.source??'unknown', ordinal:read.length+1,
        repeatedQuery,repeatsResult,bytes:Buffer.byteLength(content,'utf8'),estimatedTokens:estimateContextTokens(content)});
    }
  }
  return read;
}

// Separate delivered bytes from selector counts and provider usage. In
// particular, a Writer reference into its own packet is not another full entry.
function worldbookCapacity(payload, packet) {
  const selected=packet?.sources?.worldbook?.entries??payload.worldbook?.entries??payload.worldRules?.worldbook?.entries??payload.worldRules?.entries;
  const referenced=asArray(payload.directorHandoff?.evidence).filter(row=>row?.kind==='worldbook_reference');
  const rules=payload.applicableWorldRules;
  if(!Array.isArray(selected)&&!referenced.length&&!Array.isArray(rules))return null;
  return {
    ...(Array.isArray(selected)?{selected:count(selected)}:{}),
    ...(referenced.length?{handoff:{...count(referenced),withText:referenced.filter(row=>typeof row.reference?.content==='string').length,
      samePacket:referenced.filter(row=>typeof row.reference?.samePacketWorldbook==='string').length}}:{}),
    ...(Array.isArray(rules)?{applicableRules:count(rules)}:{}),
  };
}

const summaryStates=['pending','completed','failed','cancelled','stale','blocked','not_started','unknown'];
const summaryCounts = rows => {
  const result=Object.fromEntries(summaryStates.map(s=>[s,0]));
  for(const row of asArray(rows)) {
    const status=row?.summaryStatus??row?.status;
    result[summaryStates.includes(status)?status:'unknown']++;
  }
  return result;
};

// chapterSummaryView owns the job status. Chapter recall owns validated
// coverage. Do not infer an outage from an empty new campaign or the raw size.
export function chapterCapacity(view, diagnostics, lastRecall, {armed=false, active=false, pausedAfterFailure=false}={}) {
  const result={schemaVersion:1,armed,active,pausedAfterFailure,chapters:summaryCounts(view.chapters),operations:summaryCounts(view.operations),
    coverage:numberReceipt(diagnostics,['eligibleChapters','excludedChapters','archivedTurns','uncoveredTurns','uncoveredBytes','uncoveredEstimatedTokens'])};
  if(lastRecall)result.lastDelivery={
    retrievalStatus:allowedRetrievalStatus.has(lastRecall.retrievalStatus)?lastRecall.retrievalStatus:'unknown',
    fullOriginalFallback:lastRecall.fullOriginalFallback===true,
    fallbackPolicy:allowedFallback.has(lastRecall.fallback)?lastRecall.fallback:null,
    fallbackReason:allowedFallbackReason.has(lastRecall.fullOriginalFallbackReason)?lastRecall.fullOriginalFallbackReason:
      lastRecall.fullOriginalFallbackReason?'other':null,
    ...numberReceipt(lastRecall,['uncoveredTurns','uncoveredBytes','uncoveredEstimatedTokens']),
  };
  return result;
}

export function stageCapacity(stage, payload, budget, {chapterRecall, rawConversation}={}) {
  const packet=payload.assembly??payload.context??(stage==='architect'?payload.authorContext:payload);
  const systemEstimate=budget?.sources?.find(s=>s.path==='/system')?.estimate;
  const overall=Number.isFinite(systemEstimate)&&Number.isFinite(budget.includedEstimate)?{bytes:bytes(payload),estimatedTokens:Math.max(0,budget.includedEstimate-systemEstimate)}:measure(payload);
  const estimatedTotal=(budget?.includedEstimate??overall.estimatedTokens)+(budget?.toolReserve??0)+(budget?.overheadReserve??0)+(budget?.outputReserve??0);
  const knownWindow=Number.isFinite(budget?.contextWindow)&&budget.contextWindow>0;
  const utilization=knownWindow ? Math.round(1000*estimatedTotal/budget.contextWindow)/1000 : null;
  const history=typeof packet==='object'&&(packet?.recentDialogue||packet?.chapterContext||packet?.rollingSummary) ? {
    ...(packet.recentDialogue?{originals:{...count(packet.recentDialogue),withCommitIdCount:asArray(packet.recentDialogue).filter(t=>typeof t?.commitId==='string').length}}:{}),
    ...(packet.chapterContext?{chapters:{...count([...asArray(packet.chapterContext.recent),...asArray(packet.chapterContext.retrieved)]),retrievalStatus:chapterRecall?.retrievalStatus??packet.chapterContext.status??'unknown',fullOriginalFallback:chapterRecall?.fullOriginalFallback??null}}:{}),
    ...(packet.rollingSummary?{rollingSummary:measure(packet.rollingSummary)}:{}),
  } : null;
  const worldbook=worldbookCapacity(payload,packet);
  return {schemaVersion:1, payload:overall, utilization,
    ...(worldbook?{worldbook}:{}), outputReserveKnown:Number.isFinite(budget?.outputReserve)&&budget.outputReserve>0, capacityStatus:utilization===null?'unknown':utilization>=1?'estimate_over_window':utilization>=0.8?'estimate_near_window':'estimate_below_reference',
    ...(history?{history}:{}),
    ...(Array.isArray(payload.conversation)?{conversation:count(payload.conversation),...(Array.isArray(rawConversation)?{auditConversation:count(rawConversation)}:{})}:{}),
    ...(stage==='character'?{personalKnowledge:count(payload.personalKnowledge)}:{}),
    ...(stage==='architect'?{authorReads:authorReads(rawConversation??payload.conversation),deliveredAuthorReads:authorReads(payload.conversation)}:{}),
  };
}

// Public inspection deliberately gets no per-character data, author reads or
// author packet sizes. The detailed attempt still records numeric receipts.
const allowedCapacityStatus = new Set(['unknown','estimate_over_window','estimate_near_window','estimate_below_reference']);
const allowedRetrievalStatus = new Set(['unknown','ready','normal','degraded','unavailable','not_attempted']);
const allowedFallback = new Set(['all_verified_summaries','all_committed_originals']);
const allowedFallbackReason = new Set(['no_valid_chapter_archive','CHAPTER_SERVICE_DISABLED','CHAPTER_EMBEDDING_UNAVAILABLE',
  'CHAPTER_RERANK_UNAVAILABLE','CHAPTER_RECALL_SOURCE_LIMIT','CHAPTER_EMBEDDING_FAILED','CHAPTER_RERANK_FAILED','CHAPTER_RECALL_STALE']);
const numberReceipt = (value, fields) => Object.fromEntries(fields.filter(k=>Number.isSafeInteger(value?.[k])&&value[k]>=0).map(k=>[k,value[k]]));
export function publicStageCapacity(value, stage) {
  if (value?.schemaVersion!==1 || !['director','draft','writer','prose','post_stat'].includes(stage)) return null;
  const history = value.history;
  const result = {schemaVersion:1,capacityStatus:allowedCapacityStatus.has(value.capacityStatus)?value.capacityStatus:'unknown'};
  if(value.worldbook)result.worldbook=Object.fromEntries(['selected','handoff','applicableRules']
    .filter(key=>value.worldbook[key]).map(key=>[key,numberReceipt(value.worldbook[key],['count','bytes','estimatedTokens','withText','samePacket'])]));
  if(!history) return result;
  result.history={};
  if(history.originals) result.history.originals=numberReceipt(history.originals,['count','withCommitIdCount','bytes','estimatedTokens']);
  if(history.rollingSummary) result.history.rollingSummary=numberReceipt(history.rollingSummary,['bytes','estimatedTokens']);
  if(history.chapters) result.history.chapters={...numberReceipt(history.chapters,['count','bytes','estimatedTokens']),
    retrievalStatus:allowedRetrievalStatus.has(history.chapters.retrievalStatus)?history.chapters.retrievalStatus:'unknown',
    fullOriginalFallback:typeof history.chapters.fullOriginalFallback==='boolean'?history.chapters.fullOriginalFallback:null};
  return result;
}
