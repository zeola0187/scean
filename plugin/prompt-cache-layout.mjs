import {createHash} from 'node:crypto';

export const PROMPT_CACHE_LAYOUT = 'stable-authorized-json-prefix-v1';

// Only Host-authored container keys move. Everything inside a value (including
// authored prose, rules, knowledge, contracts, opaque objects and array order)
// keeps its normal representation, except the explicitly listed containers.
const plans = {
  director: ['writingSkill','proseStyle','creativeBrief','playerIdentity','handoffContract','assembly'],
  writer: ['writingSkill','proseStyle','preset','playerIdentity','outputContract','context'],
  post_stat: ['stateBlueprint','legalTargets','characters','playerIdentity','outputContract','timeDefinition','worldRules','applicableWorldRules'],
};
const assemblyPlan = ['characterIdentities','characters','stateBlueprint','writingGuidance','sources','chapterSummary','recentDialogue'];
const sourcePlan = ['snapshot','card','preset','selectedOpening','worldbook'];
const plain = v => v!==null && typeof v==='object' && Object.getPrototypeOf(v)===Object.prototype;
const eligible = (v, route) => route && v?.provider===route.provider && v.model===route.model;

/** An absent/false setting preserves the historical serialization exactly.
 * Enrollment is one exact operator-qualified DSH route, not a wildcard/model
 * family or a claim that the provider is always the same behind a gateway. */
export function parsePromptCachePrefixRoute(value) {
  if (value==null || value===false) return null;
  if (!plain(value) || Object.keys(value).length!==2 || !Object.hasOwn(value,'provider') || !Object.hasOwn(value,'model')
      || ![value.provider,value.model].every(s=>typeof s==='string' && s===s.trim() && s.length>0 && s.length<=160 && !s.includes('*'))) {
    throw new TypeError('promptCachePrefixRoute must be false or one exact {provider, model}.');
  }
  return Object.freeze({provider:value.provider,model:value.model});
}

function ordered(obj, keys, projections={}) {
  if (!plain(obj)) return obj;
  // A custom serializer must not be called on a replacement object: make the
  // helper conservative even for callers outside the normal JSON projection.
  if (typeof obj.toJSON==='function' || Object.keys(obj).some(k=>Object.getOwnPropertyDescriptor(obj,k).get)) return obj;
  return Object.fromEntries([
    ...keys.filter(k=>Object.hasOwn(obj,k) && Object.propertyIsEnumerable.call(obj,k))
      .map(k=>[k,Object.hasOwn(projections,k)?projections[k](obj[k]):obj[k]]),
    ...Object.entries(obj).filter(([k])=>!keys.includes(k)),
  ]);
}

/** Transport-only layout of a packet already sanitized/authorized by Core. */
export function serializeAuthorizedPrompt(stage,input,{route,requested,effective,normalText}={}) {
  const normal = () => normalText??(typeof input==='string'?input:JSON.stringify(input));
  if (!Object.hasOwn(plans,stage) || !plain(input) || !eligible(requested,route) || !eligible(effective,route)) return {text:normal(),layout:null};
  const context=v=>ordered(v,assemblyPlan,{sources:s=>ordered(s,sourcePlan)});
  const text=JSON.stringify(ordered(input,plans[stage],{assembly:context,context}));
  if (text===normal()) return {text,layout:null};
  return {text,layout:{policy:PROMPT_CACHE_LAYOUT,userTextSha256:createHash('sha256').update(text).digest('hex')}};
}
