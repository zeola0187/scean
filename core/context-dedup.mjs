import { isDeepStrictEqual } from 'node:util';
import { hash } from './contracts.mjs';

export const EQUIVALENT_CONTEXT_POLICY = 'same_packet_exact_equivalence_v1';

// Keep canonical import/export and frozen assemblies complete. The following
// narrow reads are only projected for the stages with an established Card
// envelope; a different schema or non-equivalent shadow value is not an alias.
const CARD_SCOPE = {
  director: ['assembly', 'sources'],
  writer: ['context', 'sources'],
  draft: ['context', 'sources'],
  post_stat: ['worldRules'],
};
const CARD_ALIASES = ['name', 'description', 'personality', 'scenario', 'first_mes', 'mes_example',
  'creator_notes', 'system_prompt', 'post_history_instructions', 'alternate_greetings', 'group_only_greetings'];
const GREETING_LISTS = new Set(['alternate_greetings', 'group_only_greetings']);
const EXTERNAL_REGEX_FIELDS = new Set(['id', 'scriptName', 'findRegex', 'replaceString', 'trimStrings',
  'placement', 'disabled', 'markdownOnly', 'promptOnly', 'runOnEdit', 'substituteRegex', 'minDepth', 'maxDepth']);
const object = value => value != null && typeof value === 'object' && !Array.isArray(value);
const own = (value, name) => Object.hasOwn(value, name);
const isKnownCard = card => object(card) && object(card.data) &&
  (card.spec === 'chara_card_v2' && card.spec_version === '2.0' ||
   card.spec === 'chara_card_v3' && card.spec_version === '3.0');
const isExternalRegexList = rows => Array.isArray(rows) && rows.length > 0 && rows.every(row =>
  object(row) && typeof row.findRegex === 'string' && typeof row.replaceString === 'string' &&
  Object.keys(row).every(key => EXTERNAL_REGEX_FIELDS.has(key)) &&
  ['id', 'scriptName'].every(key => !own(row, key) || typeof row[key] === 'string') &&
  ['disabled', 'markdownOnly', 'promptOnly', 'runOnEdit'].every(key => !own(row, key) || typeof row[key] === 'boolean') &&
  ['substituteRegex', 'minDepth', 'maxDepth'].every(key => !own(row, key) || row[key] === null || Number.isFinite(row[key])) &&
  (!own(row, 'trimStrings') || Array.isArray(row.trimStrings) && row.trimStrings.every(x => typeof x === 'string')) &&
  (!own(row, 'placement') || Array.isArray(row.placement) && row.placement.every(Number.isSafeInteger)));

function projectCardRead(stage, packet, omit) {
  const scope = CARD_SCOPE[stage];
  if (!scope) return packet;
  const [key, sub] = scope;
  const container = sub ? packet[key]?.[sub] : packet[key];
  const card = container?.card;
  if (!isKnownCard(card)) return packet;
  const {data} = card;
  const path = '/input/' + scope.join('/') + '/card';
  let projected = card;
  for (const field of CARD_ALIASES) {
    if (!own(card, field) || !own(data, field)) continue;
    const value = card[field];
    const readable = GREETING_LISTS.has(field)
      ? Array.isArray(value) && value.length > 0 && value.every(x => typeof x === 'string')
      : typeof value === 'string' && value.trim().length > 0;
    if (!readable || !isDeepStrictEqual(value, data[field])) continue;
    if (projected === card) projected = {...card};
    delete projected[field];
    omit(path + '/' + field, path + '/data/' + field, value, {reason: 'exact_card_schema_alias'});
  }
  const ext = data.extensions;
  if (object(ext) && isExternalRegexList(ext.regex_scripts)) {
    const {regex_scripts, ...rest} = ext;
    projected = {...projected, data: {...data, extensions: rest}};
    omit(path + '/data/extensions/regex_scripts', null, regex_scripts, {reason: 'external_card_runtime_only'});
  }
  if (projected === card) return packet;
  const read = {...container, card: projected};
  return sub ? {...packet, [key]: {...packet[key], [sub]: read}} : {...packet, [key]: read};
}

/** Input must already be projected for this audience. This function never adds
 * sources or updates authorized records. Keep canonical fields in their
 * existing positions and remove only values with a readable equivalent. */
export function projectEquivalentContext(stage, input, {cardReadProjection = true} = {}) {
  const omissions = [];
  const omit = (path, retainedPath, value, fields = {}) =>
    omissions.push({path, retainedPath, contentHash: hash(value), ...fields});
  let projected = input;
  const section = stage === 'director' ? 'assembly' : ['writer', 'draft'].includes(stage) ? 'context' : null;
  const assembly = section ? input[section] : undefined;
  if (Array.isArray(assembly?.characters) && Array.isArray(assembly.characterIdentities) &&
      isDeepStrictEqual(assembly.characters, assembly.characterIdentities)) {
    const {characters, ...rest} = assembly;
    projected = {...projected, [section]: rest};
    omit('/input/' + section + '/characters', '/input/' + section + '/characterIdentities', characters);
  }
  if (stage === 'writer' && input.preset != null && Object.hasOwn(input.context?.sources ?? {}, 'preset') &&
      isDeepStrictEqual(input.preset, input.context.sources.preset)) {
    const {preset, ...rest} = projected;
    projected = rest;
    omit('/input/preset', '/input/context/sources/preset', preset);
  }
  if (cardReadProjection) projected = projectCardRead(stage, projected, omit);
  const recent = new Map((Array.isArray(assembly?.recentDialogue) ? assembly.recentDialogue : []).flatMap((row, index) =>
    typeof row?.commitId === 'string' && typeof row.input === 'string' && typeof row.body === 'string' ?
      [[row.commitId, {row, index}]] : []));
  const projectHistory = (reference, basePath, sourceFields) => {
    if (reference?.kind !== 'history_read' || !Array.isArray(reference.turns)) return reference;
    let changed = false;
    const turns = reference.turns.map((turn, index) => {
      const match = recent.get(turn?.commitId);
      if (!match || turn.active !== true || turn.turn !== match.row.turn ||
          turn.input !== match.row.input || turn.body !== match.row.body ||
          turn.bodyHash !== hash(match.row.body)) return turn;
      const retainedPath = '/input/' + section + '/recentDialogue/' + match.index;
      const {input: originalInput, body, ...metadata} = turn;
      const replacement = {...metadata, samePacketOriginal: retainedPath.slice('/input'.length)};
      if (JSON.stringify(replacement).length >= JSON.stringify(turn).length) return turn;
      changed = true;
      const fields = ['input', 'body'];
      omit(basePath + '/turns/' + index, retainedPath, {input: originalInput, body}, {...sourceFields, fields});
      return replacement;
    });
    return changed ? {...reference, turns} : reference;
  };
  if (stage === 'director' && Array.isArray(input.conversation)) {
    const conversation = input.conversation.map((message, index) => {
      const result = message?.result;
      if (message?.role === 'tool' && message.name === 'read_history' && typeof result?.text === 'string') {
        let parsed;
        try { parsed = JSON.parse(result.text); } catch { return message; }
        const reference = projectHistory(parsed, '/input/conversation/' + index + '/result/text',
          {toolCallId: message.toolCallId});
        return reference === parsed ? message : {...message, result: {...result, text: JSON.stringify(reference)}};
      }
      if (message?.role !== 'tool' || message.name !== 'consult_character' ||
          typeof result?.text !== 'string' || result.advice?.kind !== 'advice_not_event') return message;
      let parsed;
      try { parsed = JSON.parse(result.text); } catch { return message; }
      if (!isDeepStrictEqual(parsed, result.advice)) return message;
      const {text, ...rest} = result;
      const path = '/input/conversation/' + index + '/result/';
      omit(path + 'text', path + 'advice', rest.advice, {toolCallId: message.toolCallId});
      return {...message, result: rest};
    });
    if (conversation.some((m, index) => m !== input.conversation[index]))
      projected = {...projected, conversation};
  }
  if (stage === 'writer' && Array.isArray(input.directorHandoff?.evidence)) {
    const evidence = input.directorHandoff.evidence.map((item, index) => {
      if (item?.kind === 'worldbook_reference' && item.source?.tool === 'lookup_worldbook') {
        const reference = item.reference;
        const entries = assembly?.sources?.worldbook?.entries;
        if (!Array.isArray(entries) || reference?.status !== 'reference' || typeof reference.id !== 'string' ||
            !Number.isSafeInteger(reference.revision) || typeof reference.content !== 'string' ||
            reference.contentHash !== hash(reference.content)) return item;
        const at = entries.findIndex(row => row?.stableId === reference.id &&
          row.revision === reference.revision && row.content === reference.content);
        if (at < 0) return item;
        const retainedPath = '/input/context/sources/worldbook/entries/' + at + '/content';
        const {content, ...metadata} = reference;
        const replacement = {...metadata,samePacketWorldbook:retainedPath.slice('/input'.length)};
        if (JSON.stringify(replacement).length >= JSON.stringify(reference).length) return item;
        omit('/input/directorHandoff/evidence/' + index + '/reference/content', retainedPath, content,
          {toolCallId:item.source.toolCallId, sourceId:reference.id, revision:reference.revision});
        return {...item, reference:replacement};
      }
      if (item?.kind !== 'historical_reference' || item.source?.tool !== 'read_history') return item;
      const reference = projectHistory(item.reference, '/input/directorHandoff/evidence/' + index + '/reference',
        {toolCallId: item.source.toolCallId});
      return reference === item.reference ? item : {...item, reference};
    });
    if (evidence.some((item, index) => item !== input.directorHandoff.evidence[index]))
      projected = {...projected, directorHandoff: {...input.directorHandoff, evidence}};
  }
  if (stage === 'architect' && Array.isArray(input.conversation)) {
    // An Architect dispatch has a single immutable read view for its entire
    // consultation. Prove the same call scope and verbatim successful result;
    // never coalesce between consultations or point to another alias.
    const requests = new Map(), firstReads = new Map();
    const conversation = input.conversation.map((message, index) => {
      if (message?.role === 'assistant' && Array.isArray(message.toolCalls)) {
        for (const request of message.toolCalls)
          if (request?.name === 'author_read' && typeof request.id === 'string' && request.arguments != null)
            requests.set(request.id, request.arguments);
        return message;
      }
      const args = requests.get(message?.toolCallId), original = message?.result?.text;
      if (message?.role !== 'tool' || message.name !== 'author_read' || args == null ||
          typeof original !== 'string' || original.length < 180) return message;
      let value;
      try { value = JSON.parse(original); } catch { return message; }
      if (value?.status !== 'found' && !['history_read', 'history_search'].includes(value?.kind)) return message;
      const path = '/input/conversation/' + index + '/result/text';
      const digest = hash(original), earlier = firstReads.get(digest);
      if (!earlier) { firstReads.set(digest,{args, original, path}); return message; }
      if (!isDeepStrictEqual(earlier.args,args) || earlier.original !== original) return message;
      const summary = JSON.stringify({status:'equivalent_read_in_this_packet',samePacketResult:earlier.path.slice('/input'.length),
        instruction:'Read the equivalent earlier successful author_read result at this JSON Pointer.'});
      if (Buffer.byteLength(summary) >= Buffer.byteLength(original)) return message;
      omit(path, earlier.path, original, {toolCallId: message.toolCallId});
      return {...message,result:{...message.result,text:summary}};
    });
    if (conversation.some((message, index) => message !== input.conversation[index]))
      projected = {...projected,conversation};
  }
  return {input: projected, omissions};
}
