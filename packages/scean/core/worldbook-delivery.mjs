import {hash, SceanError} from './contracts.mjs';

const slots = Object.freeze({
  director: [['assembly','sources','worldbook','entries']],
  writer: [['context','sources','worldbook','entries']],
  character: [['worldbook','entries']],
  adjudicate: [['worldbook','entries']],
  architect: [['authorContext','selectedWorldbook','entries']],
  post_stat: [['worldRules','worldbook','entries'], ['applicableWorldRules']]
});

const actor = (stage,input) => stage==='character' ? input?.character?.id??null : null;
function rows(stage,input) {
  return (slots[stage]??[]).flatMap(path=>{
    const entries=path.reduce((value,key)=>value?.[key],input);
    const rule=path[0]==='applicableWorldRules';
    return Array.isArray(entries)?entries.flatMap(entry=>{
      if(!entry||typeof entry.ref!=='string'||typeof entry.content!=='string')return [];
      return [{ref:entry.ref,id:entry.stableId??entry.id??entry.ref,
        source:entry.sourceId??null,book:entry.bookId??null,bookVersion:entry.bookVersion??null,
        revision:entry.revision??1,sourceHash:entry.contentHash??null,sourceKind:entry.kind??null,
        contentHash:hash(entry.content),lane:path.join('.'),scope:entry.visibility??null,
        required:entry.requiredDelivery===true||rule&&entry.kind==='worldbook_reference'}];
    }):[];
  });
}
const signature=({required,...row})=>JSON.stringify(row);
const permitted=row=>row.scope==='public'||row.scope===null&&row.sourceKind==='worldbook_reference'
  &&['applicableWorldRules','context.sources.worldbook.entries'].includes(row.lane)&&row.sourceHash===row.contentHash;

export function planWorldbookDelivery(stage,authorizedInput) {
  if(!Object.hasOwn(slots,stage))return null;
  return {stage,actor:actor(stage,authorizedInput),selected:rows(stage,authorizedInput)};
}

// "assembled" refers to the Host model input; "sdk_request" to the immutable
// SDK options, never to a provider receipt or proof of model understanding.
export function inspectWorldbookDelivery(plan,stage,input,boundary) {
  const actual=rows(stage,input);
  const byRef=new Map();
  const authorized=new Set(plan.selected.filter(permitted).map(signature));
  for(const row of actual) {
    if(!byRef.has(row.ref))byRef.set(row.ref,new Set());
    byRef.get(row.ref).add(signature(row));
  }
  const correctRecipient=stage===plan.stage&&actor(stage,input)===plan.actor;
  // Do not persist IDs or hashes of sources that weren't authorized for this actor.
  const unplannedCount=actual.filter(row=>!authorized.has(signature(row))).length;
  const entries=plan.selected.filter(permitted).map(row=>({...row,status:!correctRecipient?'wrong_recipient':
    byRef.get(row.ref)?.has(signature(row))?'present':byRef.has(row.ref)?'changed_source_or_content':row.required?'missing_required':'optional_not_present'}));
  return {schemaVersion:1,boundary,stage,selectedCount:entries.length,actualCount:actual.length,
    requiredCount:entries.filter(row=>row.required).length,
    excludedUnauthorizedCount:plan.selected.length-entries.length,unplannedCount,entries,
    blocked:unplannedCount>0||!correctRecipient&&actual.length>0||plan.selected.some(row=>row.required&&!permitted(row))
      ||entries.some(row=>row.required&&row.status!=='present')};
}
export function assertWorldbookDelivery(receipt) {
  if(receipt.blocked)throw Object.assign(new SceanError('REQUIRED_WORLDBOOK_DELIVERY_FAILED'),
    {safeMessage:'Required authorized worldbook material is missing or altered; the stage was not dispatched.',category:'source'});
}
export function inspectWorldbookSdk(plan,stage,options) {
  let input;
  try {
    const part=options.messages?.[0]?.content?.[0];
    if(part?.type==='text')input=JSON.parse(part.text);
  }catch{/* No final packet evidence. Required items remain blocked. */}
  return inspectWorldbookDelivery(plan,stage,input,'sdk_request');
}
