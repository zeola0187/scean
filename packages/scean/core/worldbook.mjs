import {resolvePlayerText,projectTemplateText} from './player-text.mjs';
import { clone, hash, SceanError } from './contracts.mjs';
import { publicData } from './memory-policy.mjs';

// A literal, bounded selector. No authored regular expression or script executes.
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const finite = (value, fallback) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const strings = value => Array.isArray(value) ? value.filter(v => typeof v === 'string').map(v => v.trim()).filter(Boolean) : [];
const word = char => char !== undefined && /[\p{L}\p{N}\p{M}_]/u.test(char);
const regexLike = key => /^\/[\s\S]*\/[a-z]*$/i.test(key);
const privateContainer = value => object(value) && (value.visibility === 'restricted' || value.visibility === 'private' || value.visibility === 'characters' || Object.hasOwn(value, 'contextScope') || ['private', 'known_event'].includes(value.access?.kind) || value.scope?.kind === 'player_only' || value.role === 'player_history');
/** Existing public projection plus fail-closed for explicit authorization or
 * progression metadata the production selector does not evaluate. */
export function worldbookAccessBlock(value) {
  if (!object(value)) return null;
  if (privateContainer(value)) return 'private_scope';
  const hasGate = row => object(row) && Object.keys(row).some(key =>
    /^(?:unlock|locked|unlockcondition|unlockwhen|unlockrule|unlockrules|unlockstage|unlockat|stagegate|progression|revealcondition|revealwhen|availablewhen|minstage|minimumstage|requiredstage|requiredphase|condition|conditions|gate|gates|stagedlore)$/i.test(key.replace(/[^a-z]/gi,'')));
  const unsupportedScope = (value.visibility != null && value.visibility !== 'public') ||
    (value.access != null && (!object(value.access) || value.access.kind !== 'public')) ||
    (value.scope != null && (!object(value.scope) || value.scope.kind !== 'public'));
  if (unsupportedScope) return 'private_scope';
  if (hasGate(value) || hasGate(value.extensions) || hasGate(value.extensions?.scean)) return 'unsupported_gate';
  return null;
}

function project(value) {
  if (privateContainer(value)) return undefined;
  if (Array.isArray(value)) return value.map(project).filter(v => v !== undefined);
  if (!object(value)) return value;
  const safe = publicData(value);
  if (safe === undefined) return undefined;
  return Object.fromEntries(Object.entries(safe).map(([key, child]) => [key, project(child)]).filter(([, child]) => child !== undefined));
}

function literal(text, key, { caseSensitive, matchWholeWords }) {
  const source = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? key : key.toLowerCase();
  if (!needle) return false;
  const bounded = matchWholeWords || /^\p{Script=Han}$/u.test(needle);
  let offset = 0;
  while (offset <= source.length) {
    const found = source.indexOf(needle, offset);
    if (found < 0) return false;
    // Unicode code points, not JS \b (which treats Han as punctuation).
    const before = [...source.slice(Math.max(0, found - 2), found)].at(-1);
    const after = [...source.slice(found + needle.length, found + needle.length + 2)][0];
    if (!bounded || (!word(before) && !word(after))) return true;
    offset = found + Math.max(1, needle.length);
  }
  return false;
}

function messages(recentDialogue) {
  const result = [];
  let inferredTurn = 0;
  for (const [index, raw] of (Array.isArray(recentDialogue) ? recentDialogue : []).entries()) {
    const row = project(raw);
    if (row === undefined) continue;
    if (typeof row === 'string') { result.push({ source: `history:${index}`, role: 'assistant', turn: `implicit:${inferredTurn}`, playerTurnIndex: inferredTurn, text: row }); continue; }
    if (!object(row) || row.status && row.status !== 'committed') continue;
    if (typeof row.input === 'string' || typeof row.body === 'string') {
      inferredTurn++;
      const turn = row.turn ?? `implicit:${inferredTurn}`;
      if (typeof row.input === 'string') result.push({ source: `history:${index}:input`, role: 'user', turn, playerTurnIndex: inferredTurn, text: row.input });
      if (typeof row.body === 'string') result.push({ source: `history:${index}:body`, role: 'assistant', turn, playerTurnIndex: inferredTurn, text: row.body });
    } else if (['user', 'assistant'].includes(row.role)) {
      if (row.role === 'user' || row.turn !== undefined && result.at(-1)?.turn !== row.turn) inferredTurn++;
      const text = row.content ?? row.text;
      if (typeof text === 'string') result.push({ source: `history:${index}`, role: row.role, turn: row.turn ?? `implicit:${inferredTurn}`, playerTurnIndex: inferredTurn, text });
    }
  }
  return result;
}

function scan(history, playerInput, window) {
  let chosen;
  if (window.unit === 'messages') chosen = window.count === 0 ? [] : history.slice(-window.count);
  else {
    const turns = [...new Set(history.map(row => row.playerTurnIndex))];
    const allowed = new Set(window.count === 0 ? [] : turns.slice(-window.count));
    chosen = history.filter(row => allowed.has(row.playerTurnIndex));
  }
  return [...chosen, { source: 'playerInput', role: 'user', turn: 'current', text: playerInput }];
}

function unwrap(value, chain = []) {
  if (!object(value)) return value;
  chain.push(value);
  if (value.spec === 'lorebook_v3') return value.data;
  if (value.card?.data?.character_book) {chain.push(value.card,value.card.data); return value.card.data.character_book;}
  if (value.data?.character_book) {chain.push(value.data); return value.data.character_book;}
  if (value.book) return unwrap(value.book, chain);
  return value;
}

/** Remove raw books from every recognized source wrapper before model assembly. */
export function stripWorldbookContainers(value, { preservePrivate = false } = {}) {
  // CR's caller has already applied owner authorization; do not public-project
  // that packet merely to remove embedded books.
  const safe = preservePrivate ? clone(value) : project(value);
  function strip(item) {
    if (Array.isArray(item)) return item.map(strip).filter(v => v !== undefined);
    if (!object(item)) return item;
    const rows = Array.isArray(item.entries) ? item.entries : object(item.entries) ? Object.values(item.entries) : [];
    const bookShape = rows.length > 0 && rows.every(row => object(row) && typeof row.content === 'string' && (Array.isArray(row.keys) || Array.isArray(row.key)));
    if (item.spec === 'lorebook_v3' || bookShape) return undefined;
    return Object.fromEntries(Object.entries(item).filter(([key]) => !['character_book', 'worldbook', 'worldbooks'].includes(key)).map(([key, child]) => [key, strip(child)]).filter(([, child]) => child !== undefined));
  }
  return strip(safe);
}

function bookCandidates(snapshot) {
  const result = [];
  const embedded = snapshot.card?.data?.character_book;
  if (embedded !== undefined) result.push({ raw: embedded, path: 'card.data.character_book', source: snapshot.source?.card ?? { id: snapshot.cardId ?? 'card', revision: snapshot.revision ?? null }, parent: snapshot.card });
  const raw = snapshot.worldbooks ?? snapshot.worldbook;
  const values = Array.isArray(raw) ? raw : raw?.books && Array.isArray(raw.books) ? raw.books : [raw];
  for (const [index, value] of values.entries()) if (value !== undefined && value !== null) {
    // Studio can supply the embedded book a second time. Its owner's privacy
    // applies to that mirror too, unless the source is an independent saved publication.
    const origin = value?.source ?? (values.length===1 ? snapshot.source?.worldbook : null);
    const mirror = embedded && object(unwrap(value)) && origin?.kind !== 'saved_document' &&
      (value === embedded || origin?.kind === 'embedded' || hash(unwrap(value)) === hash(embedded));
    result.push({ raw: value, inherited: mirror ? [snapshot.card,snapshot.card?.data] : [], path: values.length === 1 ? 'worldbook' : `worldbooks:${index}`, source: value?.source ?? (values.length === 1 ? snapshot.source?.worldbook : null) ?? { id: value?.sourceId ?? value?.id ?? `worldbook:${index}`, revision: value?.revision ?? null }, parent: value, collection: Array.isArray(raw?.books) ? raw : undefined });
  }
  return result;
}

// Human readers reuse the same canonical source order and wrapper decoding.
export const snapshotWorldbookSources = snapshot => bookCandidates(snapshot).map(c=>({...c,book:unwrap(c.raw)}));

const entryFields = new Set(['id', 'uid', 'name', 'comment', 'content', 'keys', 'key', 'secondary_keys', 'keysecondary', 'enabled', 'disable', 'constant', 'selective', 'selectiveLogic', 'selective_logic', 'insertion_order', 'order', 'priority', 'displayIndex', 'position', 'case_sensitive', 'caseSensitive', 'match_whole_words', 'matchWholeWords', 'use_regex', 'useRegex', 'extensions', 'visibility', 'access', 'scope', 'contextScope']);
const extensionFields = new Set(['position', 'selectiveLogic', 'selective_logic', 'case_sensitive', 'caseSensitive', 'match_whole_words', 'matchWholeWords', 'use_regex', 'useRegex', 'priority', 'sceanRequiredDelivery']);
const bookFields = new Set(['id', 'name', 'description', 'entries', 'version', 'revision', 'scan_depth', 'case_sensitive', 'match_whole_words', 'extensions', 'visibility', 'access', 'contextScope', 'scope']);
const warning = (code, extra = {}) => ({ code, ...extra });
function settings(entry, book, config) {
  const extensions = entry.extensions ?? {};
  const pick = (...names) => { for (const container of [entry, extensions]) for (const name of names) if (container[name] !== undefined) return container[name]; };
  return {
    caseSensitive: pick('case_sensitive', 'caseSensitive') ?? config.caseSensitive ?? book.case_sensitive ?? false,
    matchWholeWords: pick('match_whole_words', 'matchWholeWords') ?? config.matchWholeWords ?? book.match_whole_words ?? false,
    regex: pick('use_regex', 'useRegex') === true,
    logic: pick('selectiveLogic', 'selective_logic') ?? 0,
    position: pick('position') ?? 'after_char',
    priority: finite(pick('priority'), finite(entry.order ?? entry.insertion_order, 100)),
  };
}

/**
 * Pure selection over an immutable Run snapshot. entries are in presentation
 * order; diagnostics.selectionOrder is the independent admission priority order.
 * A selected entry is context, never an event or a state update.
 */
export function selectWorldbooks(snapshot, { playerInput = '', recentDialogue = [], config = {}, playerName, onLookupEligible, onCatalogEligible, worldView, audience, literalFlagRepair, entryContentCorrection } = {}) {
  const requestedWindow = config.scanWindow;
  if (typeof playerInput !== 'string' || !object(config) || requestedWindow && (!['messages', 'player_turns'].includes(requestedWindow.unit) || !Number.isSafeInteger(requestedWindow.count) || requestedWindow.count < 0 || requestedWindow.count > 1000) || config.maxEntries !== undefined && (!Number.isSafeInteger(config.maxEntries) || config.maxEntries < 0 || config.maxEntries > 10000)) throw new SceanError('INVALID_WORLDBOOK_CONFIG');
  const diagnostics = { schemaVersion: 1, status: 'selected', books: [], entries: [], warnings: [], selectionOrder: [], presentationOrder: [], scan: [], stageUse: 'pending' };
  const history = messages(recentDialogue), candidates = [], seen = new Map();
  const books = bookCandidates(snapshot);
  if (worldView?.extraEntries.length) books.push({ raw: { entries: worldView.extraEntries }, path: 'run.author.worldbook', source: { id: 'run-author', revision: worldView.generation }, authored: true });
  for (const [bookIndex, candidate] of books.entries()) {
    const wrapperChain=[];
    const rawBook = unwrap(candidate.raw,wrapperChain);
    const sourceId = `worldbook:${bookIndex}`;
    const bookBlock = [candidate.parent, candidate.collection, ...(candidate.inherited ?? []), ...wrapperChain, rawBook,
      ...(candidate.path === 'card.data.character_book' ? [snapshot.card?.data] : [])
    ].flatMap(r=>[r,r?.extensions,r?.extensions?.scean]).map(worldbookAccessBlock).find(Boolean);
    if (bookBlock) {
      diagnostics.books.push({ sourceId, path: candidate.path, status: 'excluded', reason: bookBlock });
      diagnostics.warnings.push(warning(bookBlock === 'private_scope' ? 'PRIVATE_WORLDBOOK_EXCLUDED' : 'WORLDBOOK_GATE_UNSUPPORTED', { sourceId })); continue;
    }
    if (!object(rawBook) || !object(rawBook.entries) && !Array.isArray(rawBook.entries)) {
      diagnostics.books.push({ sourceId, path: candidate.path, status: 'excluded', reason: 'unsupported_book_format' }); continue;
    }
    const version = candidate.source?.revision ?? rawBook.revision ?? rawBook.version ?? snapshot.revision ?? null;
    // Version participates even when the serialized book is otherwise identical.
    const fingerprint = hash({ book: rawBook, version });
    const provenance = { sourceId, path: candidate.path, bookId: String(candidate.source?.id ?? rawBook.id ?? sourceId), bookVersion: version, contentHash: hash(rawBook) };
    if (seen.has(fingerprint)) {
      diagnostics.books.push({ ...provenance, status: 'deduplicated', identicalTo: seen.get(fingerprint), reason: 'exact_book_and_version' }); continue;
    }
    seen.set(fingerprint, sourceId);
    diagnostics.books.push({ ...provenance, status: 'processed' });
    for (const field of Object.keys(rawBook)) if (!bookFields.has(field)) diagnostics.warnings.push(warning('UNSUPPORTED_BOOK_FIELD', { sourceId, field }));
    for (const field of Object.keys(rawBook.extensions ?? {})) diagnostics.warnings.push(warning('UNSUPPORTED_BOOK_EXTENSION', { sourceId, field }));
    const book = project(rawBook);
    if (book.scan_depth !== undefined && (!Number.isSafeInteger(book.scan_depth) || book.scan_depth < 0 || book.scan_depth > 1000)) diagnostics.warnings.push(warning('INVALID_SCAN_DEPTH_DEFAULTED', { sourceId }));
    const count = Number.isSafeInteger(book.scan_depth) && book.scan_depth >= 0 && book.scan_depth <= 1000 ? book.scan_depth : 2;
    const window = requestedWindow ?? { unit: 'messages', count };
    const material = scan(history, playerInput, window);
    diagnostics.scan.push({ sourceId, window: clone(window), currentInputAlwaysIncluded: true, material });
    const rows = Array.isArray(rawBook.entries) ? rawBook.entries.map((entry, index) => [String(index), entry]) : Object.entries(rawBook.entries);
    for (const [index, [dictionaryKey, rawEntry]] of rows.entries()) {
      const ref = `${sourceId}:entry:${index}`;
      const entryBlock = worldbookAccessBlock(rawEntry) ?? worldbookAccessBlock(rawEntry?.extensions) ?? worldbookAccessBlock(rawEntry?.extensions?.scean);
      if (entryBlock) { diagnostics.entries.push({ ref, sourceId, status: 'excluded', reason: entryBlock }); diagnostics.warnings.push(warning(entryBlock === 'private_scope' ? 'PRIVATE_ENTRY_EXCLUDED' : 'WORLDBOOK_GATE_UNSUPPORTED', { ref })); continue; }
      // Narrow-only flag: it cannot elevate a private/gated entry to public.
      // Per-character knowledge is the separate author/seed channel.
      const nativePolicy=rawEntry?.extensions?.scean;
      if(audience==='character' && nativePolicy?.characterRead!==undefined && nativePolicy.characterRead!=='public'){
        diagnostics.entries.push({ref,sourceId,status:'excluded',reason:'character_read_excluded'});continue;
      }
      let entry = project(rawEntry);
      if (!object(entry) || typeof entry.content !== 'string') { diagnostics.entries.push({ ref, sourceId, status: 'excluded', reason: 'invalid_entry' }); continue; }
      const entryId = String(entry.id ?? entry.uid ?? dictionaryKey);
      const stableId = candidate.authored ? entryId : 'book-'+hash({sourcePath:candidate.path,bookId:String(candidate.source?.documentId ?? provenance.bookId),entryId}).slice(0,32);
      const overlay = worldView?.records.get(stableId);
      const revision = overlay?.revision ?? 1;
      const source = worldView ? {stableId,revision} : {};
      const state = { ref, ...provenance, entryId, ...source, status: 'excluded', primaryHits: [], secondaryHits: [] };
      diagnostics.entries.push(state);
      const gate = worldView?.conditions.get(stableId);
      if (gate) state.condition = gate;
      if (gate && !gate.active) { state.reason = gate.reason; continue; }
      if (overlay && overlay.status !== 'active') { state.reason = 'revision_'+overlay.status; continue; }
      if (overlay?.revision > 1 && !candidate.authored) {
        entry = {...entry, name:overlay.title, content:overlay.text, keys:overlay.keys ?? entry.keys ?? entry.key};
      }
      if(entryContentCorrection){const corrected=entryContentCorrection(candidate.path,entryId,entry.content);if(corrected!==entry.content)entry={...entry,content:corrected};}
      for (const field of Object.keys(entry)) if (!entryFields.has(field)) diagnostics.warnings.push(warning('UNSUPPORTED_ENTRY_FIELD', { ref, field }));
      for (const field of Object.keys(entry.extensions ?? {})) if (!extensionFields.has(field)) diagnostics.warnings.push(warning('UNSUPPORTED_ENTRY_EXTENSION', { ref, field }));
      const options = settings(entry, book, config);
      let placement;
      if ([0, 'before_char'].includes(options.position)) placement = 'before_char';
      else if ([1, 'after_char'].includes(options.position)) placement = 'after_char';
      else { placement = 'after_char'; diagnostics.warnings.push(warning('UNSUPPORTED_PLACEMENT', { ref, fallback: placement })); }
      if (entry.enabled === false || entry.disable === true) { state.reason = 'disabled'; continue; }
      if (!entry.content.trim()) { state.reason = 'empty_content'; continue; }
      const rawPrimary=strings(entry.keys??entry.key),rawSecondary=strings(entry.secondary_keys??entry.keysecondary);
      const primary=rawPrimary.map(key=>resolvePlayerText(key,playerName)),secondary=rawSecondary.map(key=>resolvePlayerText(key,playerName));
      const repairedLiteral = literalFlagRepair?.path === candidate.path && literalFlagRepair.contentHash === provenance.contentHash && literalFlagRepair.entryIds.has(entryId);
      if ((options.regex && !repairedLiteral) || [...rawPrimary,...rawSecondary].some(regexLike)) { state.reason = 'unsupported_regex'; diagnostics.warnings.push(warning('REGEX_UNSUPPORTED', { ref })); continue; }
      // Publication identity and source text must survive player-name substitution.
      // Admit the supported literal macro but never an unresolved template or executable field.
      const rawTitle = [entry.name,entry.comment].find(v=>typeof v==='string'&&v.trim()) ?? '';
      if(onCatalogEligible && !/<%|<script\b|\{\{|@@/i.test(projectTemplateText(entry.content,'Player'))) {
        onCatalogEligible({ref,stableId,title:rawTitle,keys:rawPrimary,content:entry.content,authorWriteLocked:nativePolicy?.authorWriteLocked===true});
      }
      const unresolvedTemplate = onLookupEligible && /<%|<script\b|\{\{|@@/i.test(projectTemplateText(entry.content,playerName));
      if (/<%|<script\b|\{\{|@@/i.test(entry.content)) diagnostics.warnings.push(warning('EXECUTABLE_SYNTAX_LITERAL_ONLY', { ref }));
      if (onLookupEligible && !unresolvedTemplate) onLookupEligible({
        ref, stableId, revision, title: resolvePlayerText(rawTitle, playerName),
        keys: [...primary,...secondary], content: projectTemplateText(entry.content, playerName)
      });
      const requiredDelivery=entry.extensions?.sceanRequiredDelivery===true;
      if (requiredDelivery) state.reason='explicit_required_delivery';
      else if (entry.constant === true) state.reason = 'constant';
      else {
        const hits = keys => keys.filter(key => material.some(row => literal(row.text, key, options))).map(key => ({ key, sources: material.filter(row => literal(row.text, key, options)).map(row => row.source) }));
        state.primaryHits = hits(primary); state.secondaryHits = hits(secondary);
        if (!state.primaryHits.length) { state.reason = 'primary_miss'; continue; }
        if (entry.selective === true) {
          const logic = ({ and_any: 0, not_all: 1, not_any: 2, and_all: 3 })[options.logic] ?? options.logic;
          if (![0, 1, 2, 3].includes(logic)) { state.reason = 'unsupported_selective_logic'; diagnostics.warnings.push(warning('SELECTIVE_LOGIC_UNSUPPORTED', { ref })); continue; }
          if (!secondary.length) { state.reason = 'secondary_keys_missing'; continue; }
          const n = state.secondaryHits.length;
          if (![n > 0, n !== secondary.length, n === 0, n === secondary.length][logic]) { state.reason = 'secondary_condition_failed'; continue; }
        }
        state.reason = 'key_match';
      }
      state.status = 'candidate';
      candidates.push({ ref, ...provenance, entryId, ...source, content: projectTemplateText(entry.content,playerName), priority: options.priority, placement, visibility: 'public', ...(requiredDelivery?{requiredDelivery:true}:{}), displayIndex: finite(entry.displayIndex, index), bookIndex, entryIndex: index });
    }
  }
  const ordered = candidates.sort((a, b) => b.priority - a.priority || a.displayIndex - b.displayIndex || a.bookIndex - b.bookIndex || a.entryIndex - b.entryIndex);
  const indispensable=ordered.filter(entry=>entry.requiredDelivery);
  const optionalLimit=Math.max(0,(config.maxEntries??ordered.length)-indispensable.length);
  let optionalCount=0;
  const admitted=ordered.filter(entry=>entry.requiredDelivery||optionalCount++<optionalLimit);
  const admittedSet = new Set(admitted.map(e => e.ref));
  for (const row of diagnostics.entries) if (row.status === 'candidate') { row.status = admittedSet.has(row.ref) ? 'selected' : 'excluded'; if (row.status === 'excluded') row.reason = 'entry_limit'; }
  admitted.forEach((entry, rank) => { entry.selectionRank = rank; });
  diagnostics.selectionOrder = admitted.map(entry => entry.ref);
  // Lower-priority context first within each coarse before/after bucket.
  const entries = admitted.sort((a, b) => (a.placement === 'before_char' ? 0 : 1) - (b.placement === 'before_char' ? 0 : 1) || a.priority - b.priority || a.bookIndex - b.bookIndex || a.entryIndex - b.entryIndex).map((entry, presentationRank) => ({ ...entry, presentationRank }));
  diagnostics.presentationOrder = entries.map(entry => entry.ref);
  return { entries, diagnostics };
}
