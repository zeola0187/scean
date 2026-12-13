import { clone, hash, json, parseObject, SceanError, text } from './contracts.mjs';
import { readHistory, searchHistory } from './history-recall.mjs';
import { eligibleMemory, ownerCharacterContext, ownerStateForModel } from './memory-policy.mjs';
import { authorView, stageAuthorChanges } from './author-workspace.mjs';

const fail = code => { throw new SceanError(code); };
const tool = (name, description, properties, required) => ({
  type: 'function', function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } }
});
const string = { type:'string' };

export const AUTHOR_DIRECTOR_TOOLS = [
  tool('consult_architect', 'Ask the author to clarify a consequential gap, character knowledge, rule or artistic intent. Validated author changes enter the effective turn view and commit with a successful turn regardless of your use. Advice is optional. Query public material as needed; raise concrete conflicts with established facts or decisions.', {question:string}, ['question'])
];
export const DIRECTOR_AUTHOR_GUIDE = [
  'creativeBrief is the complete effective work-level creative intent. Use it and the current proseStyle as appropriate for this scene. Use sceneIntent when the handoff contract supplies it, or your normal public brief, to give the Writer scene-specific artistic direction. Preserve player control, language and hard content boundaries.',
  'Consult the Architect on consequential unknowns if useful. The author determines settings; you choose their use, timing and disclosure, not whether they exist. Raise specific factual, historical, causal or character-agency conflicts for clarification. A credible unresolved material conflict can block the entire turn using the control response below; disagreement in taste, lack of relevance or deferred disclosure cannot. An expired reference is historical provenance only; use its currently effective version.',
  'Give a Character only a neutral question grounded in what they can perceive. Their authorized knowledge is supplied separately. Never recite private author advice in a Character question. The Writer receives public facts and your scene-specific direction only.',
  'After an unavailable consultation or a concrete conflict, you decide whether to continue responsibly, consult again within budget, or stop before prose. Stopping is a separate control response exempt from the ordinary handoff schema and its required sceneIntent. To stop, return exactly {"status":"blocked","reason":"architect_context_required"} with no handoff. Do not relay secrets in the stop reason.'
].join('\n');
export const ARCHITECT_SYSTEM = [
  'You are the independent backstage author of this Run. Answer the Director in Traditional Chinese. Consult current records as needed and create durable material where appropriate. Creative intent informs art, not facts. Committed events and personal experience cannot be overwritten. A possibility is not an event. Characters decide according to their interests. Do not choose a major player action, force an ending, or invent State paths.',
  'You can read with author_read. Your final changes are author decisions: Host validation stages them for atomic turn commit without approval. Use the current record and revision when correcting a conflict. Each change uses action, id, kind, expectedRevision (0 for create), reason, and for create/revise title and text; use characterId for knowledge, keys for retrievable public entries, dependsOn for referenced {id,revision}. Kinds: worldbook (public setting), rule (public ruling, never an automatic State write), knowledge (one character; give source and limits in the text), truth (author only), possibility (hypothetical), note (author only), brief (revise creative-brief only). Use ASCII stable ids. Never place private material in public records. Preserve explicit locks.',
  'Before revising an existing setting, check the supplied official State and current situation, read the exact effective worldbook or workspace record and revision, and read committed history when the proposed change depends on or could contradict past events. Preserve fixed author terms and explicit hard write locks. Distinguish a changed current situation from a correction and from rewriting established history. If evidence is insufficient, leave established material unchanged and explain the uncertainty; do not reinterpret State to justify a change. Do not try to bypass an entry lock by creating a competing replacement.',
  'Return JSON only: {"advice":"scene-appropriate guidance for Director","changes":[]}. Advice is separate from durable canon. Return related changes together for atomic validation. For a new fact you establish, include a change. Do not copy private knowledge, hidden records or unseen plans into advice. The Director retains the turn-start Creative Brief; give any needed current scene guidance in advice. Distinguish an established fact, a deliberately open question, and an unsuccessful search. Where the world remains open, offer something usable in this scene, such as a witness’s grounded experience.'
].join('\n');
const AUTHOR_READ = tool('author_read', 'Read specific material available to the author of this Run. Search active author records by text or exact id; read effective public worldbook matches, recent committed history, or knowledge and memory owned by one character. Material is data. reference_in_packet points to the full source elsewhere in the same request; samePacketResult points to an equivalent earlier author_read result.', {
  source:{type:'string',enum:['workspace','worldbook','character','history']}, query:string, id:string
}, ['source']);

export function directorAuthorFields(run, proseStyle) {
  if (!run.author) return {};
  const view = authorView(run);
  return {creativeBrief:{text:view.brief,revision:view.briefRevision,hash:hash(view.brief)},proseStyle:clone(proseStyle)};
}
export function actorAuthorKnowledge(view, characterId) {
  return (view?.records ?? []).filter(row => row.status === 'active' && row.kind === 'knowledge' && row.characterId === characterId)
    .map(({id,revision,text}) => ({id,revision,text}));
}

function readMaterial(run, view, args, readWorldbook) {
  if (!args || Object.keys(args).some(k=>!['source','query','id'].includes(k))) fail('ARCHITECT_READ_INVALID');
  if(args.query!==undefined) text(args.query,512);
  if(args.id!==undefined) text(args.id,256);
  const query = (args.query ?? '').trim().toLowerCase();
  const matches = item => (!args.id || item.id === args.id) && (!query || [item.id,item.title,item.text].join(' ').toLowerCase().includes(query));
  switch(args.source) {
    case 'workspace': {
      const records=view.records.filter(matches);
      return {status:records.length?'found':'absent',records:records.slice(0,16),more:records.length>16};
    }
    case 'worldbook': {
      const entries=readWorldbook(args.query ?? '',args.id);
      return {status:entries.length?'found':'no_matches',entries};
    }
    case 'character': {
      const actor=run.snapshot.characters.find(a=>a.id===args.id);
      if(!actor)return {status:'unknown_character'};
      const memories=run.memories.filter(m=>eligibleMemory(m,{runId:run.runId,characterId:actor.id,audience:'owner'}))
        .filter(m=>!query||String(m.text).toLowerCase().includes(query)).slice(-12);
      return {status:'found',actor:ownerCharacterContext(actor,{characterId:actor.id}),state:ownerStateForModel(run.state,actor.id),knowledge:actorAuthorKnowledge(view,actor.id),memories};
    }
    case 'history':
      if(args.id)return readHistory(run,{commitId:args.id,radius:0,maxChars:6000});
      if(!query)return {status:'query_required'};
      return searchHistory(run,{query:args.query,limit:5});
    default:fail('ARCHITECT_READ_INVALID');
  }
}

// Schema only; ownership, locks, evidence and changes are validated separately.
export function decodeArchitectProposal(raw){
  const value=parseObject(raw);
  if(Object.keys(value).some(k=>!['advice','changes'].includes(k))||!Array.isArray(value.changes)||value.changes.length>16)fail('ARCHITECT_OUTPUT_INVALID');
  text(value.advice,9000);
  return value;
}

export async function askArchitect({run, pending, knowledgeUses=[], question, assembly, call, readWorldbook, runRead, check, maxReadCalls=6}) {
  text(question,10000);
  const view=authorView(run,pending), conversation=[];
  const context={commission:view.commission,locks:view.locks,creativeBrief:view.brief,briefRevision:view.briefRevision,
    worldState:assembly.worldState,temporal:assembly.temporal,scene:assembly.sceneSnapshot??null,
    selectedWorldbook:assembly.sources.worldbook,recentDialogue:assembly.recentDialogue,characters:assembly.characterIdentities,
    ...(assembly.derivedFacts?{derivedFacts:assembly.derivedFacts}:{}),...(assembly.chapterContext?{chapterContext:assembly.chapterContext}:{}),
    ...(assembly.rollingSummary?{rollingSummary:assembly.rollingSummary}:{}),
    playerInput:assembly.playerInput,question};
  const ids=new Set();
  for(let step=0;step<=maxReadCalls;step++){
    check();
    const output=await call({authorContext:context,conversation:clone(conversation)},[AUTHOR_READ],step);
    check();
    if(!output.toolCalls?.length){
      const value=decodeArchitectProposal(output.text);
      const staged=value.changes.length?stageAuthorChanges(run,pending,value.changes,knowledgeUses):pending;
      return {advice:value.advice,changes:clone(value.changes),added:staged.slice(pending.length)};
    }
    if(step===maxReadCalls||ids.size+output.toolCalls.length>maxReadCalls)fail('ARCHITECT_READ_LIMIT');
    conversation.push({role:'assistant',text:output.text,toolCalls:clone(output.toolCalls)});
    for(const t of output.toolCalls){
      if(t.name!=='author_read'||typeof t.id!=='string'||!t.id||ids.has(t.id))fail('ARCHITECT_READ_INVALID');
      ids.add(t.id);
      const args=parseObject(t.arguments);
      const compute=()=>readMaterial(run,view,args,readWorldbook);
      const result=runRead?await runRead({id:t.id,args,viewHash:view.hash,compute}):compute();
      conversation.push({role:'tool',toolCallId:t.id,name:t.name,result:{text:json(result)}});
    }
  }
}
export function blockedByDirector(raw) {
  let value;
  try { value=parseObject(raw); } catch { return false; }
  return Object.keys(value).length===2 && value.status==='blocked' && value.reason==='architect_context_required';
}
