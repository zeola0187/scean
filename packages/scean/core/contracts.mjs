import {assertCurrentCognitionSeed} from './character-cognition.mjs';
import {validateAuthorBaseline} from './author-workspace.mjs';
import {routinePolicy} from './world-routine.mjs';
import {storyTimeDefinition} from './story-clock.mjs';
import {validatePublicEvents} from './state-operations.mjs';
import { createHash, randomUUID } from 'node:crypto';
import {derivedFactsPackage} from './derived-facts.mjs';
import { frontendPackage } from './frontend.mjs';
import { validateCharacterSources } from './character-sources.mjs';

export class SceanError extends Error {
  constructor(code, message = code) { super(message); this.name = 'SceanError'; this.code = code; }
}
export const clone = value => structuredClone(value);
// Only these interactive RP calls inherit DSH output settings. Background work
// keeps its existing explicit/default budgets, even when it shares the port.
export const RP_MODEL_STAGES = Object.freeze(['director','architect','character','adjudicate','draft','prose','prose_repair','writer','writer_repair','post_stat']);
export const id = prefix => `${prefix}-${randomUUID()}`;
export function safeId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value)) throw new SceanError('INVALID_ID');
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9]|constructor|prototype)$/i.test(value)) throw new SceanError('INVALID_ID');
  return value;
}
export function json(value) {
  const seen = new Set();
  function normalize(v) {
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (!v || typeof v !== 'object' || seen.has(v)) throw new SceanError('INVALID_JSON');
    if (!Array.isArray(v) && Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) throw new SceanError('INVALID_JSON');
    seen.add(v);
    const out = Array.isArray(v) ? v.map(normalize) : Object.fromEntries(Object.keys(v).sort().map(k => [k, normalize(v[k])]));
    seen.delete(v); return out;
  }
  return JSON.stringify(normalize(value));
}
export const hash = value => createHash('sha256').update(typeof value === 'string' ? value : json(value)).digest('hex');
/** Compact, ordered reference into the authoritative provenance array of an Architect save. */
export function validProvenanceSpan(span,records,commitId,offset,count) {
  if (!span || !Array.isArray(records) || Object.keys(span).sort().join(',')!=='count,hash,offset' ||
      !Number.isSafeInteger(span.offset) || span.offset<0 || span.offset!==offset ||
      !Number.isSafeInteger(span.count) || span.count<0 || span.count!==count ||
      span.offset+span.count>records.length) return false;
  const delta=records.slice(span.offset,span.offset+span.count);
  return delta.every(row=>row.source?.id===commitId) && span.hash===hash(delta);
}
export function checkAbort(signal) { if (signal?.aborted) throw new SceanError('CANCELLED'); }
export function object(value, code = 'INVALID_OBJECT') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SceanError(code);
  json(value); return value;
}
export function text(value, max = 200000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new SceanError('INVALID_TEXT');
  return value;
}
export function parseObject(value) {
  if (typeof value !== 'string') return object(value);
  const cleaned = value.trim().replace(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/, '$1');
  try { return object(JSON.parse(cleaned)); } catch { throw new SceanError('INVALID_MODEL_JSON'); }
}
export function validateSnapshot(snapshot) {
  object(snapshot);
  if (snapshot.schemaVersion !== 1 || !snapshot.cardId || snapshot.revision === undefined || !snapshot.card || snapshot.worldbook === undefined || snapshot.preset === undefined || !Array.isArray(snapshot.characters)) throw new SceanError('INVALID_SNAPSHOT');
  validateRoster(snapshot.characters);routinePolicy(snapshot.worldRoutineDefinition,snapshot.characters);
  const storyDefinition=storyTimeDefinition(snapshot.storyTimeDefinition);validatePublicEvents(snapshot.publicEvents,storyDefinition);
  for (const actor of snapshot.characters) validateCharacterSources(actor, snapshot);
  derivedFactsPackage(snapshot.derivedFacts,snapshot.stateBlueprint,snapshot.characters);
  if (snapshot.frontend) frontendPackage(snapshot.frontend,snapshot.stateBlueprint,snapshot.characters,snapshot.derivedFacts);
  if (Object.hasOwn(snapshot,'authorBaseline')) validateAuthorBaseline(snapshot.authorBaseline,snapshot);
  if (Object.hasOwn(snapshot,'characterCognitionSeeds')) validateCharacterCognitionSeeds(snapshot.characterCognitionSeeds,snapshot.characters);
  assertCharacterPerformanceSnapshotIsolation(snapshot);
  const copy = clone(snapshot); delete copy.hash;
  const actualHash = hash(copy);
  if (snapshot.hash && snapshot.hash !== actualHash) throw new SceanError('SNAPSHOT_HASH_MISMATCH');
  return { ...copy, hash: actualHash };
}
/** Private authored initialization; v1 performance is an explicit publication decision. */
export function validateCharacterCognitionSeeds(seeds, roster) {
  const fail = () => { throw new SceanError('CHARACTER_COGNITION_SEED_INVALID'); };
  const fields = (r, required, optional=[]) => r && typeof r === 'object' && !Array.isArray(r) &&
    required.every(k=>Object.hasOwn(r,k)) && Object.keys(r).every(k=>required.includes(k)||optional.includes(k));
  const prose = (v,n,allowEmpty=false) => typeof v==='string' && v.length<=n && (allowEmpty || !!v.trim());
  const kinds = new Set(['experience','knowledge','secret','relationship','impression','belief','uncertainty']);
  if (!fields(seeds,['version','characters'],['performanceVersion']) || seeds.version!==1 ||
      (Object.hasOwn(seeds,'performanceVersion')&&seeds.performanceVersion!==1) || !Array.isArray(seeds.characters) ||
      seeds.characters.length>100 || json(seeds).length>320000) fail();
  const modern=seeds.performanceVersion===1,ids=new Set();
  // When merely reading an old work revision the roster can be unavailable.
  // New writes/publications pass the actual roster, never infer it from prose.
  const runtimeRoster=roster??seeds.characters.map(s=>({id:s?.characterId}));
  for(const seed of seeds.characters){
    if(!fields(seed,['characterId','identity','entries','selfDescription'],modern?['currentCognition','isolatedBlocks']:[]) || !prose(seed.identity,8000) ||
       !prose(seed.selfDescription,8000,true) || !Array.isArray(seed.entries) || seed.entries.length>48) fail();
    safeId(seed.characterId);
    if(seed.characterId==='player'||ids.has(seed.characterId)) fail();
    ids.add(seed.characterId);
    for(const entry of seed.entries) if(!fields(entry,['kind','text'])||!kinds.has(entry.kind)||!prose(entry.text,2200)) fail();
    if(Object.hasOwn(seed,'currentCognition'))assertCurrentCognitionSeed(seed.currentCognition,{characters:runtimeRoster});
    if(Object.hasOwn(seed,'isolatedBlocks')){
      if(!Array.isArray(seed.isolatedBlocks)||seed.isolatedBlocks.length>32)fail();
      const blockIds=new Set();
      for(const block of seed.isolatedBlocks){
        if(!fields(block,['id','text','audience'])||!prose(block.text,8000)||!block.text.isWellFormed()||
          !Array.isArray(block.audience)||!block.audience.length||new Set(block.audience).size!==block.audience.length||
          block.audience.some(seat=>!['director','writer','character'].includes(seat)))fail();
        safeId(block.id);
        if(blockIds.has(block.id))fail();
        blockIds.add(block.id);
      }
    }
  }
  if (roster && (ids.size!==roster.length || roster.some(actor=>!ids.has(actor.id)))) {
    throw new SceanError('CHARACTER_COGNITION_ROSTER_MISMATCH','Seed every roster character by its exact stable ID before publication.');
  }
  return clone(seeds);
}
/** A hard-isolated source must have exactly one physical author-time location.
 * This rejects verbatim copies (including Unicode-width/line-ending aliases).
 * It is not a classifier for paraphrases, implication, encodings or guesses. */
export function assertCharacterPerformanceSnapshotIsolation(snapshot){
  const seeds=snapshot?.characterCognitionSeeds;
  if(seeds?.performanceVersion!==1)return;
  const blocks=seeds.characters.flatMap(seed=>(seed.isolatedBlocks??[]).map(b=>b.text.normalize('NFKC').replace(/\s+/gu,' ').trim()));
  if(!blocks.length)return;
  const fail=()=>{throw new SceanError('CHARACTER_ISOLATION_SOURCE_DUPLICATE','Move the isolated text out of other card, worldbook, profile, or cognition fields. Keep only its authorized compartment.');};
  if(new Set(blocks).size!==blocks.length)fail();
  // Each compartment must also be independent of other compartments. A
  // longer block cannot act as a second, differently scoped copy.
  const embedded=blocks.filter(text=>text.length>=8);
  for(const block of blocks)if(embedded.some(text=>text!==block&&block.includes(text)))fail();
  const {characterCognitionSeeds:_seeds,hash:_hash,...outside}=snapshot;
  const cleanSeeds=seeds.characters.map(({isolatedBlocks:_blocks,...seed})=>seed);
  const visit=(node)=>{
    if(typeof node==='string'){
      const s=node.normalize('NFKC').replace(/\s+/gu,' ').trim();
      if(blocks.some(text=>s===text||(text.length>=8&&s.includes(text))))fail();
      if(/^\s*[\[{]/.test(node)){
        let decoded;
        try{decoded=JSON.parse(node);}catch{}
        if(decoded&&typeof decoded==='object')visit(decoded);
      }
    }else if(node&&typeof node==='object')for(const [key,child] of Object.entries(node)){visit(key);visit(child);}
  };
  visit(outside);visit(cleanSeeds);
}
/** Creation-time contract only: existing frozen runs are never rewritten. */
export function validateRoster(characters) {
  if (!Array.isArray(characters) || !characters.length || characters.length > 100) throw new SceanError('ROSTER_REQUIRED', 'Configure at least one identified character before creating a run.');
  const ids = new Set();
  for (const actor of characters) {
    object(actor, 'INVALID_ACTOR'); safeId(actor.id); text(actor.name, 500);
    if (typeof actor.description !== 'string' || !actor.description.trim() || actor.description.length > 100000) throw new SceanError('ACTOR_BACKGROUND_REQUIRED', 'Each character needs an explicit character-specific background. Unknown background must be stated explicitly.');
    if (actor.id === 'player') throw new SceanError('RESERVED_ACTOR_ID');
    // Relationships may be authored prose or structured owner-scoped data. Keep
    // valid unknown metadata; do not flatten it or infer missing relationships.
    if (actor.relationships !== undefined && (actor.relationships === null ||
        !['string', 'object'].includes(typeof actor.relationships) || json(actor.relationships).length > 100000)) throw new SceanError('INVALID_ACTOR_RELATIONSHIPS');
    if (actor.identity !== undefined) {
      object(actor.identity, 'INVALID_ACTOR_IDENTITY');
      if (!['user-explicit', 'card-explicit'].includes(actor.identity.source) ||
          Object.keys(actor.identity).some(k => !['gender', 'pronouns', 'source'].includes(k)) ||
          !['gender', 'pronouns'].some(k => typeof actor.identity[k] === 'string' && actor.identity[k].trim())) throw new SceanError('INVALID_ACTOR_IDENTITY');
      for (const key of ['gender', 'pronouns']) if (actor.identity[key] !== undefined) text(actor.identity[key], 500);
    }
    if (ids.has(actor.id)) throw new SceanError('DUPLICATE_ACTOR'); ids.add(actor.id);
  }
  return clone(characters);
}
export function validateState(state, characters) {
  object(state); object(state.world); object(state.characters);
  const known = new Set(characters.map(c => c.id));
  for (const [actorId, value] of Object.entries(state.characters)) {
    if (!known.has(actorId)) throw new SceanError('UNKNOWN_STATE_ACTOR'); object(value);
  }
  if (json(state).length > 250000) throw new SceanError('STATE_TOO_LARGE');
  return clone(state);
}
export function validateMemories(memories, characters) {
  if (!Array.isArray(memories) || memories.length > 100) throw new SceanError('INVALID_MEMORIES');
  const known = new Set(characters.map(c => c.id));
  return memories.map(m => {
    object(m); text(m.text, 10000);
    if (!Array.isArray(m.characterIds) || !['public', 'characters'].includes(m.visibility)) throw new SceanError('INVALID_MEMORY_SCOPE');
    if (m.visibility === 'characters' && !m.characterIds.length) throw new SceanError('EMPTY_PRIVATE_SCOPE');
    if (m.characterIds.some(actor => !known.has(actor)) || new Set(m.characterIds).size !== m.characterIds.length) throw new SceanError('UNKNOWN_MEMORY_ACTOR');
    return { text: m.text, characterIds: [...m.characterIds], visibility: m.visibility };
  });
}
export function publicState(state) {
  return { world: clone(state.world), characters: Object.fromEntries(Object.entries(state.characters).map(([k, v]) => [k, { public: clone(v.public ?? {}) }])) };
}
