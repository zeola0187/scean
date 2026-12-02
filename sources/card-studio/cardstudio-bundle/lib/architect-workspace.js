import {canonical,clone,fail,sha} from './codec.js';

const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const kinds=new Set(['worldbook','rule','knowledge','truth','possibility','note']);
const properties=['enabled','commission','locks','brief','records','conditionGroups','briefLimit'];
const writable=new Set(['brief','records','conditionGroups']);
export const emptyArchitectWorkspace=()=>({enabled:false,schemaVersion:1,commission:'',locks:[],brief:'',records:[],conditionGroups:[]});
export const workspaceDigest=workspace=>sha(Buffer.from(canonical(workspace)));

export function checkArchitectWorkspace(workspace){
  if(!object(workspace)||workspace.schemaVersion!==1||typeof workspace.enabled!=='boolean'||Object.keys(workspace).some(k=>k!=='schemaVersion'&&!properties.includes(k)))fail('ARCHITECT_WORKSPACE','無效的作者工作區。');
  const {commission,locks,brief,records,conditionGroups,briefLimit=4000}=workspace;
  if(!Number.isSafeInteger(briefLimit)||briefLimit<1||briefLimit>16000)fail('ARCHITECT_BRIEF_LIMIT','綱領上限須為 1 至 16000 個 Unicode 碼點。');
  if(typeof brief!=='string'||Array.from(brief).length>briefLimit)fail('ARCHITECT_BRIEF_LIMIT','創作綱領超出此作品的碼點上限，請縮短或調整上限後保存。');
  if(typeof commission!=='string'||!Array.isArray(locks)||locks.some(v=>typeof v!=='string'||!v.trim())||!Array.isArray(records)||!Array.isArray(conditionGroups))fail('ARCHITECT_WORKSPACE','請提供文字委託、逐項鎖定要求、作者條目與現況群組。');
  const ids=new Set();
  for(const row of records){
    if(!object(row)||typeof row.id!=='string'||!row.id.trim()||ids.has(row.id)||!kinds.has(row.kind)||typeof row.title!=='string'||!row.title.trim()||typeof row.text!=='string'||!row.text.trim())fail('ARCHITECT_RECORD','作者條目需要唯一 ID、類型、標題及內文。');
    if(row.kind==='knowledge'&&(!row.characterId||typeof row.characterId!=='string'))fail('ARCHITECT_RECORD','角色知情條目需要角色 ID。');
    ids.add(row.id);
  }
  if(conditionGroups.some(g=>!object(g)||typeof g.id!=='string'||!Array.isArray(g.variants)))fail('ARCHITECT_GROUP','現況群組需要 ID 及 variants。');
  if(Buffer.byteLength(canonical(workspace))>1024*1024)fail('ARCHITECT_WORKSPACE_SIZE','作者工作區超出 1 MiB。');
  return workspace;
}

// Editable by the authenticated Studio owner only, including through history restoration.
export function ownerTerms(workspace){
  const {enabled,commission,locks,briefLimit=4000,records}=workspace??emptyArchitectWorkspace();
  return {enabled,commission,locks,briefLimit,lockedRecords:records.filter(row=>row.locked).slice().sort((a,b)=>a.id.localeCompare(b.id))};
}

export function editArchitectWorkspace(current,changes,human){
  if(!object(changes)||!Object.keys(changes).length||Object.keys(changes).some(k=>!properties.includes(k)||!human&&!writable.has(k)))fail('ARCHITECT_AUTHORITY','此操作只接受該職責可編輯的作者欄位。');
  if(!human&&!current.enabled)fail('ARCHITECT_DISABLED','這張工作卡尚未啟用故事架構師。');
  const next=checkArchitectWorkspace({...clone(current),...clone(changes)});
  if(!human&&canonical(ownerTerms(current))!==canonical(ownerTerms(next)))fail('ARCHITECT_LOCK','鎖定要求及鎖定條目只可由製卡使用者修改。');
  return next;
}

export function publishedAuthorBaseline(workspace){
  if(!workspace?.enabled)return undefined;
  checkArchitectWorkspace(workspace);
  const {enabled,...baseline}=workspace;
  if(!baseline.brief.trim()||!baseline.commission.trim())fail('ARCHITECT_INCOMPLETE','請保存作品委託與創作綱領，再發布已啟用故事架構師的劇本。');
  return clone(baseline);
}
