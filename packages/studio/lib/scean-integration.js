import {randomUUID} from 'node:crypto';
import {encodePortableScript,decodePortableScript,PORTABLE_SCRIPT_LIMITS} from './portable-script-codec.mjs';
import {storyTimeDefinition} from './w01/core/story-clock.mjs';
import {validatePublicEvents} from './w01/core/state-operations.mjs';
import {derivedFactsPackage} from './w01/core/derived-facts.mjs';
import {frontendPackage} from './w01/core/frontend.mjs';
import { canonical, sha, fail } from './codec.js';
import { validateCharacterSources } from './character-sources.js';
import { assertCharacterPerformanceSnapshotIsolation,validateCharacterCognitionSeeds } from './w01/core/contracts.mjs';
import {createWorkReview} from './work-review.js';
import {effectiveStudioRoutineDefinition,resolveRoster,workReadiness} from './work-readiness.js';
import {inspectFrontend} from './frontend-authoring.js';
import {createPresetStore} from './preset-store.js';
import {DEFAULT_PRESET} from './preset-default.js';
export {DEFAULT_PRESET} from './preset-default.js';

const copy = value => structuredClone(value);
const digest = value => sha(Buffer.from(canonical(value)));
const reviewBlockers=audit=>audit?.reviewBlockers??[];
const hasOtherHardFailures=audit=>audit.items?.some(item=>item.status==='FAIL'&&!reviewBlockers(audit).some(blocker=>blocker.itemID===item.itemID));

// Only classify deterministic entry exclusions, not misses, disabled entries,
// warnings about optional fields, or semantic review conclusions.
export function worldbookPublicationWarning(snapshot, audit) {
  const affected = (audit?.items ?? []).filter(item=>
    item.status==='UNSUPPORTED' && /^A\.entry\.worldbook:\d+:entry:\d+$/.test(item.itemID) &&
    ['unsupported_regex','unsupported_selective_logic'].includes(item.reason)
  ).map(item=>({ref:item.itemID.slice(8),entryId:String(item.observed?.entryId??''),reason:item.reason}));
  if(!affected.length)return null;
  return {count:affected.length,entries:affected.slice(0,24),
    acknowledgement:digest(['studio-worldbook-publication-v1',snapshot.cardId,snapshot.revision,snapshot.hash,affected])};
}


function portableBytes(value,max){
  if(typeof value!=='string'||!value.length||value.length>Math.ceil(max/3)*4||value.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(value))fail('PORTABLE_BYTES','檔案內容不完整或超過容量限制。');
  const bytes=Buffer.from(value,'base64');
  if(!bytes.length||bytes.length>max||bytes.toString('base64')!==value)fail('PORTABLE_BYTES','檔案內容不完整或超過容量限制。');
  return bytes;
}
export async function portableScriptDownload(cardService,{payload,format,coverBase64,cardId,revision}){
  if(!['png','json'].includes(format))fail('PORTABLE_FORMAT','請選擇 PNG 或 JSON。');
  let coverPng=coverBase64===undefined?undefined:portableBytes(coverBase64,PORTABLE_SCRIPT_LIMITS.coverBytes);
  if(!coverPng&&cardService?.coverForPortable&&cardId){
    try{coverPng=await cardService.coverForPortable(cardId,revision);}
    catch(error){if(!['NOT_FOUND','DOCUMENT_NOT_FOUND','REVISION','REVISION_NOT_FOUND'].includes(error.code))throw error;}
  }
  const title=String(payload.snapshot.card?.data?.name??'SCEAN').normalize('NFC');
  const base=title.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/gu,'_').trim().replace(/[. ]+$/u,'').slice(0,100)||'SCEAN';
  const bytes=encodePortableScript({payload,format,coverPng:coverPng??undefined});
  return {name:base+'.scean.'+format,mediaType:format==='png'?'image/png':'application/json',bytesBase64:bytes.toString('base64')};
}

/** Availability only. Resolves no playback/authoring grant, creates no lease,
 * and never initializes lifecycle recovery. Archived Sessions stay archived. */
export async function resolveSceanPlaybackStatus(loader,sessionId){
  const unavailable={status:'unavailable'};
  if(typeof sessionId!=='string'||!sessionId||loader.closed||loader.archiveIds===null)return unavailable;
  try{
    const agent=loader.agentLookup(sessionId);
    if(!agent||!await loader.isCard(agent))return unavailable;
    if(loader.archived.has(sessionId))return {status:'session_archived'};
    const service=loader.workspace?.service??loader.serviceFactory(),before=await service.playbackStatus(sessionId);
    if(loader.closed||loader.agentLookup(sessionId)!==agent||!await loader.isCard(agent))return unavailable;
    if(loader.archived.has(sessionId))return {status:'session_archived'};
    const after=await service.playbackStatus(sessionId);
    if(before.status!==after.status||before.authoringBindingRequired!==after.authoringBindingRequired)return unavailable;
    if(loader.closed||loader.agentLookup(sessionId)!==agent||!await loader.isCard(agent))return unavailable;
    if(loader.archived.has(sessionId))return {status:'session_archived'};
    return after;
  }catch{return unavailable;}
}
/** Host-only playback read: preserve exact legacy selections without promoting
 * them to authoring bindings. No name matching, migration or RP activation. */
export async function resolveSceanCardContext(loader, sessionId) {
  if(typeof sessionId!=='string'||!sessionId)return null;
  const agent=loader.agentLookup(sessionId),r=loader.records.get(sessionId);
  if(!agent||!r)return null;
  await loader.validate(agent,r,null);
  const selected=await loader.workspace.service.selectedPlaybackDocument(sessionId);
  await loader.validate(agent,r,null);
  if(selected?.type!=='card')return null;
  const saved=await loader.workspace.service.read(selected.document_id);
  const current=await loader.workspace.service.selectedPlaybackDocument(sessionId);
  await loader.validate(agent,r,null);
  if(current?.document_id!==selected.document_id||current.type!=='card'||current.authoringBindingRequired!==selected.authoringBindingRequired)return null;
  return {schemaVersion:1,provider:'@local/dsh-card-studio-scean-test',cardId:selected.document_id,authoringSessionId:sessionId,generation:r.generation,savedRevision:saved.revision,savedSha256:saved.sha256,title:String(saved.card?.data?.name??selected.document_id).slice(0,500),authoringBindingRequired:selected.authoringBindingRequired};
}
/** Navigation only: an existing source conversation does not need an open
 * authoring page. This creates no lease, association, tool or write grant. */
export async function resolveSceanSourceSession(loader,sessionId,cardScope){
  const unavailable={available:false,authoringSessionId:sessionId};
  if(typeof sessionId!=='string'||!sessionId||cardScope?.provider!=='@local/dsh-card-studio-scean-test'||typeof cardScope.cardId!=='string')return unavailable;
  const agent=loader.agentLookup(sessionId);
  if(!agent||loader.closed||loader.archiveIds===null||loader.archived.has(sessionId)||!await loader.isCard(agent))return unavailable;
  // A fresh service object only reads persisted associations and lifecycle.
  // init/acquire/associate are intentionally absent from this lookup.
  const service=loader.workspace?.service??loader.serviceFactory();
  const selected=await service.selectedPlaybackDocument(sessionId),life=await service.lifecycle.read();
  const copy=life?.copies.find(row=>row.id===cardScope.cardId);
  if(selected?.type!=='card'||selected.document_id!==cardScope.cardId||copy&&(copy.location!=='active'||copy.pending))return unavailable;
  const current=await service.selectedPlaybackDocument(sessionId);
  if(current?.document_id!==selected.document_id||current.type!=='card')return unavailable;
  if(loader.agentLookup(sessionId)!==agent||loader.archived.has(sessionId)||!await loader.isCard(agent))return unavailable;
  return {available:true,authoringSessionId:sessionId,cardId:cardScope.cardId};
}
/** Human-only player source reader: exact selected saved card, never a Run mutation. */
export async function resolveSceanFrontendSource(loader,sessionId,expectedScope){
  const before=await resolveSceanCardContext(loader,sessionId);
  if(!before||before.cardId!==expectedScope?.cardId||before.authoringSessionId!==expectedScope.authoringSessionId||before.generation!==expectedScope.generation)fail('PRESENTATION_SOURCE_CHANGED','目前對話或工作卡已變更，請重新讀取。');
  const saved=await loader.workspace.service.read(before.cardId);
  const after=await resolveSceanCardContext(loader,sessionId);
  if(!after||after.cardId!==before.cardId||after.generation!==before.generation||after.savedRevision!==saved.revision||after.savedSha256!==saved.sha256||saved.revision!==before.savedRevision)fail('PRESENTATION_SOURCE_CHANGED','工作卡已更新，請重新讀取面板。');
  const frontend=saved.card?.data?.extensions?.scean?.frontend;
  if(!frontend)fail('PRESENTATION_SOURCE_UNAVAILABLE','請先讓 Card Studio Agent 製作並保存工作卡面板。');
  return {frontend:copy(frontend),source:{documentId:before.cardId,revision:saved.revision,label:before.title.slice(0,160)}};
}
/** A card title or natural-language description cannot prove a single actor. */
export {resolveRoster} from './work-readiness.js';
import {publishedAuthorBaseline} from './architect-workspace.js';

/** Only an already-authorized saved read result may enter this pure conversion. */
export function buildSavedSnapshot(saved,{preset=DEFAULT_PRESET,presetSource,worldbook,characters,authorBaseline,characterCognitionSeeds}={}) {
  if (!saved || saved.type!=='card' || !Number.isSafeInteger(saved.revision) || !saved.card?.data) fail('SCEAN_SNAPSHOT','Select a saved character card.');
  if (!preset || typeof preset!=='object' || Array.isArray(preset)) fail('SCEAN_PRESET','Preset must be a JSON object.');
  const embedded=saved.card.data.character_book??{entries:[]};
  if(worldbook && !worldbook.card?.data?.character_book)fail('SCEAN_WORLDBOOK','Selected saved worldbook has no supported book payload; no fallback is applied.');
  const book=worldbook?worldbook.card.data.character_book:embedded;
  if(worldbook && worldbook.type!=='worldbook')fail('SCEAN_WORLDBOOK','Select a saved worldbook document.');
  const roster=resolveRoster(saved.card,characters??saved.portableBaseline?.characters);
  if(saved.character_cognition?.required&&characterCognitionSeeds==null)fail('CHARACTER_COGNITION_REQUIRED','請先使用角色初始認知工具，為此工作卡的每位角色儲存初始認知，再準備或發布到舞台。');
  for(const actor of roster)validateCharacterSources(actor,{card:saved.card,worldbook:book});
  const snapshot={schemaVersion:1,cardId:saved.id,revision:saved.revision,card:copy(saved.card),worldbook:copy(book),preset:copy(preset),characters:copy(roster),
    source:{provider:'@local/dsh-card-studio-scean-test',card:{id:saved.id,revision:saved.revision,sha256:saved.sha256},worldbook:{kind:worldbook?'saved_document':'embedded',id:worldbook?.id??saved.id,revision:worldbook?.revision??saved.revision,hash:digest(book)},preset:{...presetSource??{kind:'explicit_fixed_payload'},hash:digest(preset)}},
    limitations:['Card JavaScript, MVU, EJS and executable extensions are not executed.','Natural-language worldbook rules are model context, not verified executable predicates.','Saving a new revision requires a new run; live reload is unsupported.']};
  if(authorBaseline){
    snapshot.authorBaseline=copy(authorBaseline);
    snapshot.source.authorBaseline={cardId:saved.id,revision:saved.revision,hash:digest(authorBaseline)};
  }
  if(characterCognitionSeeds!=null){
    snapshot.characterCognitionSeeds=validateCharacterCognitionSeeds(characterCognitionSeeds,roster);
    snapshot.source.characterCognition={cardId:saved.id,revision:saved.revision,hash:digest(snapshot.characterCognitionSeeds)};
  }
  const native=saved.card.data.extensions?.scean;
  // Pin the default in newly built script snapshots, never when loading old Runs.
  snapshot.worldRoutineDefinition=copy(effectiveStudioRoutineDefinition(saved));
  if(native?.storyTimeDefinition!==undefined)snapshot.storyTimeDefinition=storyTimeDefinition(native.storyTimeDefinition);
  if(native?.publicEvents!==undefined)snapshot.publicEvents=validatePublicEvents(native.publicEvents,storyTimeDefinition(snapshot.storyTimeDefinition));
  if(native?.frontend||native?.derivedFacts||authorBaseline&&native?.stateBlueprint){
    snapshot.stateBlueprint=copy(native.stateBlueprint);if(native.initialState!==undefined)snapshot.initialState=copy(native.initialState);
    if(native.derivedFacts){snapshot.derivedFacts=derivedFactsPackage(native.derivedFacts,snapshot.stateBlueprint,roster);snapshot.source.derivedFacts={id:snapshot.derivedFacts.id,version:snapshot.derivedFacts.version,hash:snapshot.derivedFacts.hash,storage:'embedded-in-saved-card-and-fixed-snapshot'};}
    if(native.frontend)snapshot.frontend=frontendPackage(native.frontend,snapshot.stateBlueprint,roster,snapshot.derivedFacts);
    if(snapshot.frontend)snapshot.source.frontend={profile:snapshot.frontend.runtime.profile,hash:snapshot.frontend.hash,storage:'embedded-in-saved-card-and-fixed-snapshot'};
  }
  // Imported effective fields are only retained when the native card has not
  // superseded them. The service computes the unchanged-field overlay.
  const lineage=saved.portableBaseline?.bookLineage;
  if(lineage?.card)snapshot.source.card.documentId=lineage.card;
  if(lineage?.worldbook)snapshot.source.worldbook.documentId=lineage.worldbook;
  if(lineage?.differentRevision&&snapshot.source.worldbook.revision===saved.revision)snapshot.source.worldbook.revision=saved.revision===0?1:0;
  if(saved.portableBaseline?.effective){
    for(const key of ['worldbooks','worldbookSelection','chapterSummary','storyTimeDefinition','publicEvents','stateBlueprint','initialState','derivedFacts','frontend']){
      if(Object.hasOwn(saved.portableBaseline.effective,key))snapshot[key]=copy(saved.portableBaseline.effective[key]);
    }
  }
  if(Buffer.byteLength(canonical(snapshot))>8*1024*1024)fail('SCEAN_SNAPSHOT_SIZE','Saved snapshot exceeds the 8 MiB handoff limit.');
  assertCharacterPerformanceSnapshotIsolation(snapshot);
  snapshot.hash=digest(snapshot);return snapshot;
}

// Only the trusted portable-import lineage can resolve this attached source.
// Keep the caller's existing binding/lease check at the read boundary.
async function readPortableWorldbook(saved,service,check){
  const id=saved.portableBaseline?.worldbookDocumentId;
  if(!id)return {};
  await check();
  let worldbook;
  try{worldbook=await service.read(id);}
  catch(error){if(error?.code!=='ENOENT')throw error;}
  await check();
  return worldbook?.type==='worldbook'&&worldbook.card?.data?.character_book?{worldbook}:{sourceMissing:true};
}

/** Human-only bridge. Keeps all original workspace/session/lease checks. */
export function createSceanControl(loader,getService,workReview=createWorkReview(loader),getArtwork=()=>null) {
  const presets=createPresetStore({root:loader.root,defaultPreset:DEFAULT_PRESET});
  return async (agent,request,signal)=>{
    const r=loader.records.get(agent?.id);
    if(!request?.claim)fail('STALE_LEASE','SCEAN handoff requires a current human page lease.');
    await loader.validate(agent,r,request.claim);
    const identity={authoringSessionId:agent.id,generation:r.generation};
    if(request.mode==='worksIndex'){
      // R2: shelf of every conversation-bound work and its runs/scripts. Human
      // page only (current lease), read-only, summaries only; works in any
      // conversation of this workspace, including one with no card yet.
      const works=await loader.workspace.service.worksIndex();
      const summarize=getService()?.worksSummaryFromStudio;
      const details=summarize?await summarize({cardIds:works.map(w=>w.documentId),signal}).catch(()=>null):null;
      await loader.validate(agent,r,request.claim);
      return {currentSessionId:agent.id,stageAvailable:!!details,works:works.map(w=>{const d=details?.find(x=>x.cardId===w.documentId);return {...w,runs:d?.runs??[],scripts:d?.scripts??[]};})};
    }
    if(['portableImport','portableLibrary'].includes(request.mode)){
      const service=loader.workspace.service,stage=getService();
      const combined=AbortSignal.any([r.controller.signal,r.pages.get(request.claim.page_id).controller.signal,...signal?[signal]:[]]);
      const check=async()=>{combined.throwIfAborted();await loader.validate(agent,r,request.claim);};
      await check();
      if(request.mode==='portableLibrary')return {assets:await service.listPortableAssets({signal:combined})};
      if(!stage?.validatePortableFromStudio||!stage?.publishPortableFromStudio)fail('PORTABLE_UNAVAILABLE','請啟用新版舞台 Suite。');
      if(!['library','working'].includes(request.destination)||Number(request.bytes_base64!==undefined)+Number(request.asset_id!==undefined)!==1)fail('PORTABLE_IMPORT','請指定檔案或素材庫項目。');
      const requestId=request.request_id??randomUUID();
      if(typeof requestId!=='string'||!/^[\w-]{16,100}$/.test(requestId))fail('PORTABLE_REQUEST','請從匯入介面重新開始。');
      const archiveBytes=request.asset_id!==undefined?await service.readPortableAsset(request.asset_id,{signal:combined}):portableBytes(request.bytes_base64,PORTABLE_SCRIPT_LIMITS.fileBytes);
      const decoded=decodePortableScript(archiveBytes);
      const payload=await stage.validatePortableFromStudio({...identity,payload:decoded.payload,signal:combined});
      await check();
      const imported=await service.importPortable({payload,coverPng:decoded.coverPng,archiveBytes,filename:request.name,hash:decoded.hash,sessionId:agent.id,requestId,mode:request.destination==='working'?'edit':'collect',signal:combined,check,validate:body=>stage.validatePortableFromStudio({...identity,payload:body,signal:combined})});
      await check();
      if(request.destination==='library')return imported;
      const documentId=imported.documentId??imported.document_id??imported.id;
      if(typeof documentId!=='string'||(await service.selectedDocument(agent.id))?.document_id!==documentId)fail('PORTABLE_BINDING','工作副本已保存，但目前對話沒有選取它；請從書架重新開啟。');
      const saved=await service.read(documentId);
      const selectionStatus=await loader.selectionStatus(r,request.claim);
      await check();
      const script=await stage.publishPortableFromStudio({...identity,payload,documentId,revision:saved.revision,cardSha256:saved.sha256,requestId,signal:combined});
      return {...imported,...script,documentId,selection_status:selectionStatus,status:'working'};
    }
    const selected=await loader.workspace.service.selectedDocument(agent.id);
    if(selected?.type!=='card')fail('SCEAN_SELECTION','請先在目前對話選取角色卡。');
    const cardScope={provider:'@local/dsh-card-studio-scean-test',cardId:selected.document_id};
    const combined=AbortSignal.any([r.controller.signal,r.scopeController.signal,r.pages.get(request.claim.page_id).controller.signal,...signal?[signal]:[]]);
    const scopeEpoch=r.scope.epoch;
    const presetCheck=async()=>{
      combined.throwIfAborted();await loader.validate(agent,r,request.claim);
      if(r.scopeChanging||r.scope.epoch!==scopeEpoch)fail('AUTHORING_SCOPE_CHANGED','編輯授權已變更，請重新讀取。');
      const bound=await loader.workspace.service.selectedDocument(agent.id);
      if(bound?.document_id!==selected.document_id||request.document_id!==selected.document_id||r.selected?.document_id!==selected.document_id)fail('SESSION_CARD_MISMATCH','Preset 只屬於本對話固定的工作卡。');
      if(request.mode==='presetSave'){
        if(r.scope.mode!=='full')fail('AUTHORING_SCOPE','保存完整 Preset 需要目前對話的完整編輯模式；請使用既有的人類授權控制。');
        const saved=await loader.workspace.service.read(selected.document_id);
        if(saved.revision!==request.expected_revision)fail('SCEAN_REVISION','工作卡已更新；請重新讀取後比較 Preset。');
      }
      combined.throwIfAborted();await loader.validate(agent,r,request.claim);
    };
    const job=(async()=>{
      combined.throwIfAborted();
      if(['presetRead','presetSave','presetStatus'].includes(request.mode)){
        const args={documentId:request.document_id,signal:combined,check:presetCheck};
        if(request.mode==='presetRead')return presets.read(args);
        if(request.mode==='presetStatus')return presets.status({...args,operationId:request.operation_id});
        return presets.save({...args,preset:request.preset,expectedRevision:request.expected_preset_revision,operationId:request.operation_id});
      }
      if(request.mode==='architectRead'||request.mode==='architectSave'){
        await presetCheck();
        const args={action:request.mode==='architectRead'?'read':'save',document_id:request.document_id,expected_revision:request.expected_revision};
        if(args.action==='save')args.changes=request.changes;
        const result=await loader.call(agent,r,request.claim,'architect_owner',args,combined);
        if(!result.ok)fail(result.error.code,result.error.message);
        return result.value;
      }
      if(request.mode==='readiness'){
        // R1: read-only readiness of the newest saved version for the 開演 checklist.
        // No preparation is recorded, nothing is published and no model is called.
        await presetCheck();
        const read=await loader.call(agent,r,request.claim,'read',{document_id:request.document_id},combined);
        if(!read.ok)fail(read.error.code,read.error.message);
        let seeds=null;
        if(read.value.character_cognition?.present){
          const cognition=await loader.call(agent,r,request.claim,'character_cognition',{action:'read',document_id:read.value.id,expected_revision:read.value.revision},combined);
          if(!cognition.ok)fail(cognition.error.code,cognition.error.message);
          seeds=cognition.value.seeds??null;
        }
        const source=await readPortableWorldbook(read.value,loader.workspace.service,presetCheck);
        await loader.validate(agent,r,request.claim);
        return {documentId:read.value.id,revision:read.value.revision,readiness:workReadiness(read.value,{seeds,...source})};
      }
      const service=getService();
      if(!service?.startFromStudio||!service?.inspectFromStudio)fail('SCEAN_UNAVAILABLE','SCEAN is not enabled. Card Studio authoring, save and export remain available.');
      if(request.mode==='inspect'){
        const value=await service.inspectFromStudio({...identity,cardScope,runId:request.runId,binding:request.binding,signal:combined});
        await loader.validate(agent,r,request.claim);return value;
      }
      if(request.mode==='attach'){
        if(!service.attachInspection)fail('SCEAN_UNSUPPORTED','SCEAN does not support renewed inspection bindings.');
        const value=await service.attachInspection({...identity,cardScope,runId:request.runId,priorBinding:request.binding,signal:combined});
        await loader.validate(agent,r,request.claim);return value;
      }
      if(request.mode==='portableExport'){
        if(request.acknowledgement!=='export-private-script-asset')fail('PORTABLE_AUTHORIZATION_REQUIRED','完整劇本可能含作者幕後設定；請確認後再匯出。');
        if(request.document_id!==undefined&&request.document_id!==selected.document_id)fail('SESSION_CARD_MISMATCH','只能匯出目前工作卡的固定劇本。');
        if(!service.portablePayloadFromStudio)fail('PORTABLE_UNAVAILABLE','請啟用新版舞台 Suite。');
        const source=await service.portablePayloadFromStudio({...identity,cardScope,scriptId:request.script_id,scriptHash:request.script_hash,signal:combined});
        await loader.validate(agent,r,request.claim);combined.throwIfAborted();
        if((await loader.workspace.service.selectedDocument(agent.id))?.document_id!==selected.document_id)fail('SESSION_CARD_MISMATCH','工作卡已變更，請重新選擇。');
        return portableScriptDownload(loader.workspace.service,{...source,format:request.format,coverBase64:request.cover_base64});
      }
      if(request.mode==='prepareStatus'){
        if(!service.scriptStatusFromStudio)fail('SCEAN_UNSUPPORTED','Saved script receipts are unavailable.');
        const value=await service.scriptStatusFromStudio({...identity,cardScope,requestId:request.request_id,signal:combined});
        await loader.validate(agent,r,request.claim);return value;
      }
      if(request.mode==='startScript'){
        if(!service.startScriptFromStudio)fail('SCEAN_UNSUPPORTED','Saved script start is unavailable.');
        const value=await service.startScriptFromStudio({...identity,cardScope,scriptId:request.script_id,scriptHash:request.script_hash,expectedRevision:request.expected_revision,operationId:request.request_id,signal:combined});
        await loader.validate(agent,r,request.claim);return value;
      }
      if(!['start','prepare','publish','inspectPreparation'].includes(request.mode))fail('SCEAN_ACTION','Choose prepare, publish, prepareStatus, startScript, start, inspect or attach.');
      if(selected.document_id!==request.document_id||r.selected?.document_id!==request.document_id)fail('SCEAN_SELECTION','Only the selected saved working copy can be sent to SCEAN.');
      const read=await loader.call(agent,r,request.claim,'read',{document_id:request.document_id},combined);
      if(!read.ok)fail(read.error.code,read.error.message);
      if(read.value.revision!==request.expected_revision)fail('SCEAN_REVISION','Saved card changed. Refresh before sending it to SCEAN.');
      if(request.characters!==undefined&&request.characters_revision!==read.value.revision)fail('SCEAN_ROSTER_REVISION','角色名冊的來源版本已改變；請重新確認名冊，再送往舞臺。');
      let worldbook;
      if(request.worldbook_document_id){
        // Retain the existing human-only explicit worldbook dependency. It does
        // not select another document, grant tools cross-card reads, or accept
        // another card as a dependency. Edits require its own bound Session.
        await loader.validate(agent,r,request.claim);combined.throwIfAborted();
        worldbook=await loader.workspace.service.read(request.worldbook_document_id);
        if(worldbook.type!=='worldbook')fail('SCEAN_WORLDBOOK','只能明確引用已保存的獨立世界書；其他工作卡不可作為此對話來源。');
        await loader.validate(agent,r,request.claim);combined.throwIfAborted();
        if(worldbook.revision!==request.worldbook_revision)fail('SCEAN_REVISION','Saved worldbook changed. Refresh its selected revision.');
      }
      const source=worldbook?{worldbook}:await readPortableWorldbook(read.value,loader.workspace.service,presetCheck);
      worldbook=source.worldbook;
      const storedPreset=await presets.read({documentId:request.document_id,signal:combined,check:presetCheck});
      if(request.expected_preset_revision!==undefined&&request.expected_preset_revision!==storedPreset.revision)fail('PRESET_REVISION','Preset 已在另一對話更新，請讀取並比較已保存版本。');
      if(request.preset!==undefined&&digest(request.preset)!==digest(storedPreset.preset))fail('PRESET_UNSAVED','請先獨立保存完整 Preset，再檢查與送往舞台。');
      let authorBaseline;
      if(read.value.architect?.enabled){
        const source=await loader.call(agent,r,request.claim,'architect_owner',{action:'read',document_id:read.value.id,expected_revision:read.value.revision},combined);
        if(!source.ok)fail(source.error.code,source.error.message);
        authorBaseline=publishedAuthorBaseline(source.value.workspace);
      }
      let characterCognitionSeeds;
      if(read.value.character_cognition?.present){
        const cognition=await loader.call(agent,r,request.claim,'character_cognition',{action:'read',document_id:read.value.id,expected_revision:read.value.revision},combined);
        if(!cognition.ok)fail(cognition.error.code,cognition.error.message);
        characterCognitionSeeds=cognition.value.seeds;
      }
      // R1: the same deterministic readiness contract the Agent tool reads. A
      // preparation with gaps reports them instead of failing on the first one;
      // publishing still runs every original validation below.
      const readiness=['prepare','inspectPreparation'].includes(request.mode)?
        workReadiness(read.value,{seeds:characterCognitionSeeds??null,characters:request.characters,...source}):undefined;
      if(readiness?.workflow.trial==='blocked')return {prepared:false,documentId:read.value.id,revision:read.value.revision,readiness};
      if(source.sourceMissing)fail('SCEAN_WORLDBOOK','劇本的附屬世界書無法讀取，沒有使用空白資料替代。');
      const snapshot=buildSavedSnapshot(read.value,{authorBaseline,characterCognitionSeeds,preset:storedPreset.preset,presetSource:{kind:'working_card_preset',documentId:read.value.id,revision:storedPreset.revision},worldbook,characters:request.characters});
      await loader.validate(agent,r,request.claim);combined.throwIfAborted();
      if((await loader.workspace.service.selectedDocument(agent.id))?.document_id!==request.document_id)fail('SCEAN_SELECTION','Selected card changed during handoff. Refresh before opening a Run.');
      const artService=getArtwork();
      const currentArt=artService?.preview(snapshot.cardId,snapshot.hash);
      const artPreview=currentArt?{hash:currentArt.hash,count:Object.values(currentArt.manifest?.bindings??{}).length}:null;
      const artPreviews=r.artworkPreviews??=new Map();
      const priorArt=artPreviews.get(request.illustration_manifest_hash);
      if(currentArt){artPreviews.set(currentArt.hash,currentArt.manifest);if(artPreviews.size>8)artPreviews.delete(artPreviews.keys().next().value);}
      let artwork;
      if(currentArt&&(request.mode==='publish'||request.mode==='start')){
        if(request.illustration_manifest_hash!==currentArt.hash){
          let changed=[];
          if(priorArt?.workId===snapshot.cardId&&priorArt.storyHash===snapshot.hash){
            const key=row=>JSON.stringify([row.subjectId,row.appearanceId]),by=rows=>new Map(rows.map(row=>[key(row),row]));
            const previous=by(priorArt.bindings),next=by(currentArt.manifest.bindings);
            changed=[...new Set([...previous.keys(),...next.keys()])].filter(k=>JSON.stringify(previous.get(k))!==JSON.stringify(next.get(k))).slice(0,10).map(k=>{
              const row=next.get(k)??previous.get(k);
              return row.publicLabel??snapshot.characters.find(actor=>actor.id===row.subjectId)?.name??'玩家主角';
            });
            if(priorArt.style!==currentArt.manifest.style)changed.unshift('作品美術風格');
          }
          const message=!request.illustration_manifest_hash?'此作品的素材發布清單已準備好。請核對 '+artPreview.count+' 張參考圖後，再確認一次。':
            '預覽後的素材有變更'+(changed.length?'：'+changed.join('、'):'')+'。已更新資料；重按即可用新的素材發布，不需要重做故事審閱。';
          return {published:false,artworkChanged:true,artworkPreview:artPreview,message};
        }
        artwork={workId:snapshot.cardId,expectedHash:currentArt.hash};
      }
      if(request.mode==='inspectPreparation'){
        const previous=await workReview.inspect(agent,r,{snapshot},request.claim,combined);
        const published=previous&&service.publishedSnapshotFromStudio?await service.publishedSnapshotFromStudio({...identity,cardScope,snapshotHash:snapshot.hash,artworkHash:currentArt?.hash,signal:combined}):null;
        await presetCheck();
        const review=previous?.review;
        return {documentId:snapshot.cardId,revision:snapshot.revision,snapshotHash:snapshot.hash,artworkPreview:artPreview,readiness,...previous,reviewBlockers:reviewBlockers(previous?.checks?.audit),worldbookWarning:worldbookPublicationWarning(snapshot,previous?.checks?.audit),prepared:!reviewBlockers(previous?.checks?.audit).length&&review?.status==='completed'&&review.verdict==='pass'&&review.coverage==='complete',published};
      }
      if(request.mode==='prepare'||request.mode==='publish'){
        if(!service.auditSavedSnapshot||!service.publishFromStudio)fail('SCEAN_UNSUPPORTED','Work preparation requires saved script and compatibility audit services.');
        const data=snapshot.card.data;
        if(![data.first_mes,...(Array.isArray(data.alternate_greetings)?data.alternate_greetings:[])].some(text=>typeof text==='string'&&text.trim()))fail('OPENING_EMPTY','Save at least one nonempty opening before preparing this work.');
        // Backup preflight checks source structure without claiming tavern export
        // compatibility. SCEAN audit separately records Runtime-specific limits.
        const checked=await loader.call(agent,r,request.claim,'check',{document_id:read.value.id,expected_revision:read.value.revision,export_action:'export_backup'},combined);
        if(!checked.ok)fail(checked.error.code,checked.error.message);
        const audit=await service.auditSavedSnapshot({snapshot,saved:{id:read.value.id,revision:read.value.revision,sha256:read.value.sha256,format:read.value.format},entryIds:read.value.entryIds,frontend:inspectFrontend(read.value.card,[],read.value.entryIds),cases:[]});
        const checks={preflight:checked.value,audit};
        if(checked.value.overall==='FAIL'||hasOtherHardFailures(audit))fail('SCEAN_PREPARATION_BLOCKED','Saved source checks failed; review the check details.',{check:checked.value,audit});
        const review=await workReview.prepare(agent,r,{snapshot,checks},request.claim,combined);
        const blockers=reviewBlockers(audit);
        const prepared=!blockers.length&&review.status==='completed'&&review.verdict==='pass'&&review.coverage==='complete';
        const worldbookWarning=worldbookPublicationWarning(snapshot,audit);
        if(request.mode==='prepare')return {prepared,documentId:snapshot.cardId,revision:snapshot.revision,snapshotHash:snapshot.hash,artworkPreview:artPreview,review,checks,readiness,worldbookWarning,reviewBlockers:blockers};
        if(blockers.length)fail('SCEAN_FORMAL_READINESS_BLOCKED',blockers[0].message,{reviewBlockers:blockers});
        if(!prepared)fail('SCEAN_REVIEW_PENDING','Current Agent semantic review is incomplete or requests changes. Return to the conversation to finish this exact review.');
        // Recompute against the effective saved snapshot on every publish. A semantic pass is not acknowledgement.
        if(worldbookWarning&&request.worldbook_acknowledgement!==worldbookWarning.acknowledgement)return {published:false,worldbookWarning};
        // The persisted receipt is looked up by the Host; no UI review claim is trusted.
        return service.publishFromStudio({...identity,snapshot,...artwork?{artwork}:{},requestId:request.request_id,review,signal:combined});
      }
      // RP ownership is SCEAN's. This signal covers only handoff, never later RP turns.
      return service.startFromStudio({...identity,snapshot,...artwork?{artwork}:{},requestId:request.request_id,signal:combined});
    })();
    r.jobs.add(job);try{return await job;}finally{r.jobs.delete(job);}
  };
}

/**
 * R1: the creation Agent prepares the exact saved work for semantic review
 * itself, with the same checks the human preparation page runs (readiness,
 * saved Preset, initial cognition, structure check, compatibility audit). It
 * never publishes: saving a fixed script and opening a performance stay the
 * author's explicit action. The prepared target is keyed by the same snapshot
 * fingerprint, so the author's 準備開演 reuses this review instead of asking
 * for another one.
 */
export function createAgentStagePrepare(loader,getService,workReview=createWorkReview(loader),getArtwork=()=>null){
  const presets=createPresetStore({root:loader.root,defaultPreset:DEFAULT_PRESET});
  return async (agent,r,args,signal)=>{
    if(!args||typeof args.document_id!=='string'||!Number.isSafeInteger(args.expected_revision)||Object.keys(args).some(k=>!['document_id','expected_revision'].includes(k)))fail('STAGE_PREPARE_ARGUMENT','Provide the selected card document_id and its exact saved expected_revision.');
    await loader.validate(agent,r,null);
    const combined=AbortSignal.any([r.controller.signal,r.scopeController.signal,...signal?[signal]:[]]);
    const selected=await loader.workspace.service.selectedDocument(agent.id);
    if(selected?.type!=='card'||selected.document_id!==args.document_id||r.selected?.document_id!==args.document_id)fail('SCEAN_SELECTION','Only this conversation\'s selected working card can be prepared.');
    const read=await loader.call(agent,r,null,'read',{document_id:args.document_id},combined);
    if(!read.ok)fail(read.error.code,read.error.message);
    if(read.value.revision!==args.expected_revision)fail('SCEAN_REVISION','The saved card changed. Read it again and prepare the newest revision.');
    const check=()=>loader.validate(agent,r,null);
    const checkAttachment=async()=>{
      combined.throwIfAborted();await check();
      if((await loader.workspace.service.selectedDocument(agent.id))?.document_id!==args.document_id||r.selected?.document_id!==args.document_id)fail('SCEAN_SELECTION','Selected card changed during preparation.');
      combined.throwIfAborted();
    };
    const storedPreset=await presets.read({documentId:args.document_id,signal:combined,check});
    let authorBaseline;
    if(read.value.architect?.enabled){
      const source=await loader.call(agent,r,null,'architect_owner',{action:'read',document_id:read.value.id,expected_revision:read.value.revision},combined);
      if(!source.ok)return {prepared:false,documentId:read.value.id,revision:read.value.revision,author:'required',reason:'這部作品啟用了故事架構師；請作者在創作頁按「準備開演」。'};
      authorBaseline=publishedAuthorBaseline(source.value.workspace);
    }
    let characterCognitionSeeds;
    if(read.value.character_cognition?.present){
      const cognition=await loader.call(agent,r,null,'character_cognition',{action:'read',document_id:read.value.id,expected_revision:read.value.revision},combined);
      if(!cognition.ok)fail(cognition.error.code,cognition.error.message);
      characterCognitionSeeds=cognition.value.seeds;
    }
    const source=await readPortableWorldbook(read.value,loader.workspace.service,checkAttachment);
    const readiness=workReadiness(read.value,{seeds:characterCognitionSeeds??null,...source});
    if(readiness.workflow.trial==='blocked')return {prepared:false,documentId:read.value.id,revision:read.value.revision,readiness};
    const {worldbook}=source;
    const snapshot=buildSavedSnapshot(read.value,{worldbook,authorBaseline,characterCognitionSeeds,preset:storedPreset.preset,presetSource:{kind:'working_card_preset',documentId:read.value.id,revision:storedPreset.revision}});
    const service=getService();
    if(!service?.auditSavedSnapshot)fail('SCEAN_UNAVAILABLE','The stage is not available; Card Studio authoring still works.');
    const checked=await loader.call(agent,r,null,'check',{document_id:read.value.id,expected_revision:read.value.revision,export_action:'export_backup'},combined);
    if(!checked.ok)fail(checked.error.code,checked.error.message);
    const audit=await service.auditSavedSnapshot({snapshot,saved:{id:read.value.id,revision:read.value.revision,sha256:read.value.sha256,format:read.value.format},entryIds:read.value.entryIds,frontend:inspectFrontend(read.value.card,[],read.value.entryIds),cases:[]});
    const checks={preflight:checked.value,audit};
    if(checked.value.overall==='FAIL'||hasOtherHardFailures(audit))return {prepared:false,documentId:read.value.id,revision:read.value.revision,readiness,blocked:{preflight:checked.value.overall,auditFailures:(audit.items??[]).filter(i=>i.status==='FAIL').map(i=>i.code).slice(0,20)}};
    const review=await workReview.prepare(agent,r,{snapshot,checks},null,combined);
    const blockers=reviewBlockers(audit);
    if(blockers.length)return {prepared:false,documentId:snapshot.cardId,revision:snapshot.revision,snapshotHash:snapshot.hash,review,readiness,reviewBlockers:blockers,next:'說明阻擋原因與修正選項。使用 cardstudio_scean_work_review begin/complete 記錄 needs_changes；不要給 PASS。'};
    return {prepared:true,documentId:snapshot.cardId,revision:snapshot.revision,snapshotHash:snapshot.hash,review,readiness,next:review.status==='completed'&&review.verdict==='pass'?'Review already passed for this exact version. Tell the author the work is ready: they press 準備開演.':'Now run cardstudio_scean_work_review begin/read/complete on this exact revision.'};
  };
}
