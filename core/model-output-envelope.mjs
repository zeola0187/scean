import {parseObject} from './contracts.mjs';

// Fresh outbound model replies only. Never sanitize stored evidence or supply a missing value.
// Normalization audit contains fixed tags, never model-provided text or private fields.
export function normalizeModelEnvelope(role,raw){
  let value;try{value=parseObject(raw);}catch{return {raw};}
  if(role==='post_body_director'&&Object.hasOwn(value,'sceneIntent')&&value.schemaVersion===1){
    const {schemaVersion,...rest}=value;
    return {raw:JSON.stringify(rest),normalization:'redundant_post_body_schema_version_1'};
  }
  if(role==='character'&&Array.isArray(value.intendedDisclosures)&&Array.isArray(value.internal?.intendedDisclosures)&&value.internal.intendedDisclosures.length===0){
    const {intendedDisclosures,...internal}=value.internal;
    return {raw:JSON.stringify({...value,internal}),normalization:'empty_private_disclosure_placeholder'};
  }
  return {raw};
}
