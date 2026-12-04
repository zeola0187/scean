// Canonical generation schemas, distinct from the authoritative Stage validators.
// This registry consumes Host-produced packets, never a caller-supplied schema
// instruction. Provider-side success does not authorize a committed state change.
import { chapterSummaryWorkSchema, chapterAnalysisWorkSchema } from './chapter-summary.mjs';
import { authorChangeWorkSchema } from './author-workspace.mjs';
import { IDEA_CATEGORIES } from './player-ideas.mjs';
import { characterRememberWorkSchema, characterCompactionWorkSchema } from './character-workspace.mjs';

// UI affordance only: availability is still resolved on the exact endpoint
// and actual work packet, not by this list or a model family name.
export const STRUCTURED_WORK_KINDS=Object.freeze([
  'director','writer','prose_repair','post_stat','architect','character','character_remember',
  'character_compaction','chapter_analysis','chapter_summary','chapter_rerank','calendar_plan',
  'forum_post','forum_reply','diary','inspiration_plan','ideas','plot_compass'
]);
const version = 1;
const own = (value,key) => Object.hasOwn(value,key);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const closed = (properties, required=Object.keys(properties)) => ({type:'object', additionalProperties:false, properties, required});
const boundedText = n => ({type:'string', minLength:1, maxLength:n});
const generation = (id,schema,projections) => object(schema) ? {
  id, version, schema:structuredClone(schema),
  ...(projections?.length ? {projections:structuredClone(projections)} : {})
} : null;

const fixedArray = (count,items) => ({type:'array',minItems:count,maxItems:count,items});
const knownChoices = values => Array.isArray(values)&&values.length===3&&values.every(v=>typeof v==='string'&&v.length>0)&&new Set(values).size===values.length;
function inspirationPlan(choices){
  if(!knownChoices(choices))return null;
  const selection=closed({selected:{enum:choices},candidates:fixedArray(choices.length,closed({direction:{enum:choices},query:{...boundedText(180),minLength:6}}))});
  const skip=closed({selected:{type:'null'},candidates:{type:'array',maxItems:0}});
  return generation('inspiration-plan',{anyOf:[selection,skip]});
}
function plotCompass(spans){
  if(!knownChoices(spans))return null;
  return generation('plot-compass',closed({routes:fixedArray(spans.length,closed({
    span:{enum:spans},tag:boundedText(24),preview:boundedText(180),detail:boundedText(650)
  }))}));
}

export function stageWorkOutputContract({stage,input,context={}}={}) {
  if(!object(input))return null;
  const schema=input.outputContract?.schema;
  switch(stage){
    case 'director': {
      const handoff=input.handoffContract?.schema;
      if(object(handoff)&&input.creativeBrief&&!input.handoffContract.repair){
        // The Director can stop for an unresolved Architect conflict instead of
        // risking a contradictory handoff. This is not a malformed handoff.
        const blocked=closed({status:{const:'blocked'},reason:{const:'architect_context_required'}});
        return generation('director-handoff-or-blocked',{anyOf:[handoff,blocked]});
      }
      return generation('director-handoff',handoff);
    }
    case 'architect':
      return object(input.authorContext)?generation('architect',closed({
        advice:boundedText(9000),changes:{type:'array',maxItems:16,items:authorChangeWorkSchema()}
      })):null;
    case 'writer':
      if(!object(schema)||!Array.isArray(schema.required))return null;
      // Display metadata stays requested in the prompt. Its absence is not a
      // story failure; decodeWriterDialogue preserves complete canonical prose.
      return generation('writer',{...schema,required:schema.required.filter(key=>key!=='dialogue')});
    case 'post_stat': {
      if(!object(schema))return null;
      // Optimized settlement can ask for public history once *instead of*
      // making a proposal. Do not accidentally disable that action with a
      // proposal-only grammar. Endpoints that cannot enforce root unions must
      // not claim this contract without the corresponding capability.
      if(input.evidencePolicy&&!input.historicalEvidence&&!input.correction){
        return generation('post-stat-or-evidence',{anyOf:[schema,closed({evidenceQuery:boundedText(512)})]});
      }
      return generation('post-stat',schema);
    }
    case 'character':
      if(context.characterWorkKind==='remember')return generation('character-remember',characterRememberWorkSchema(input.outputContract));
      if(context.characterWorkKind==='compaction')return generation('character-compaction',characterCompactionWorkSchema(input.candidates));
      if(!context.characterWorkKind||context.characterWorkKind==='consultation')return generation('character-advice',schema);
      return null;
    case 'chapter_analysis':
      return generation('chapter-analysis',chapterAnalysisWorkSchema(input.range,{allowNoEndpoint:context.chapterAnalysisAllowsNoEndpoint===true}));
    case 'chapter_rerank': {
      const count=input.candidates?.length;
      if(!Array.isArray(input.candidates)||count<1)return null;
      return generation('chapter-rerank',closed({rankings:fixedArray(count,closed({index:{type:'integer',minimum:0,maximum:count-1},score:{type:'number'}}))}));
    }
    case 'inspiration':
      return context.outputWorkKind==='inspiration_plan'?inspirationPlan(context.outputWorkChoices):null;
    case 'ideas':
      return context.outputWorkKind==='plot_compass'?plotCompass(context.outputWorkChoices):generation('player-ideas',closed({
        ideas:fixedArray(IDEA_CATEGORIES.length,closed({category:{enum:[...IDEA_CATEGORIES]},text:boundedText(1000)}))
      }));
    case 'writer_repair': case 'prose_repair': {
      if(typeof input.bodyHash!=='string'||!Array.isArray(input.ranges)||!input.ranges.length)return null;
      const items=input.ranges.map(range=>closed({
        start:{const:range.start},end:{const:range.end},replacement:boundedText(50000)
      }));
      return generation('prose-local-repair',closed({bodyHash:{const:input.bodyHash},edits:fixedArray(items.length,items.length===1?items[0]:{oneOf:items})}));
    }
    case 'chapter_summary': {
      const chapter=chapterSummaryWorkSchema();
      // Validated route-specific projection only. The Host always normalizes
      // exact duplicate list entries and validates the canonical schema.
      const projections=Object.entries(chapter.properties).filter(([,rule])=>rule.uniqueItems===true)
        .map(([key])=>({pointer:'/properties/'+key,keyword:'uniqueItems'}));
      return generation('chapter-summary',chapter,projections);
    }
    case 'calendar_plan': case 'forum_post': case 'forum_reply': case 'diary':
      return generation(stage.replaceAll('_','-'),schema);
    default: return null; // Includes intentionally plain Draft/Prose and legacy Summary.
  }
}

const attributes = new Set(['$schema','title','description','type','properties','required','additionalProperties','items','enum','const',
  'oneOf','anyOf','allOf','not','minLength','maxLength','pattern','minItems','maxItems','uniqueItems','minProperties','maxProperties',
  'minimum','maximum','exclusiveMinimum','exclusiveMaximum','multipleOf']);
const path = (at,key) => at+'/'+String(key).replaceAll('~','~0').replaceAll('/','~1');
const equal = (a,b) => {
  if(a===b)return true;
  if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((unit,i)=>equal(unit,b[i]));
  if(!object(a)||!object(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(key=>own(b,key)&&equal(a[key],b[key]));
};
const canonicalKey = value => {
  if(Array.isArray(value))return '['+value.map(canonicalKey).join(',')+']';
  if(object(value))return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonicalKey(value[key])).join(',')+'}';
  return JSON.stringify(value);
};
const fitsType = (type,value) => {
  if(type==='null')return value===null;
  if(type==='object')return object(value);
  if(type==='array')return Array.isArray(value);
  if(type==='number')return typeof value==='number'&&Number.isFinite(value);
  if(type==='integer')return Number.isInteger(value);
  return ['boolean','string'].includes(type)&&typeof value===type;
};

// Diagnostic validation of the exact original work schema, including any
// explicitly projected local-only checks. This neither replaces nor weakens
// parsing, repair, authoritative domain validation, or publication. It does
// not include input/model data in diagnostics.
export function checkStageWorkOutputStructure(contract,value) {
  const errors=[];
  function inspect(rule,unit,at,pathAt,sink){
    if(sink.length>=16)return;
    function issue(keyword,instancePath=at){if(sink.length<16)sink.push({instancePath,schemaPath:path(pathAt,keyword),keyword});}
    if(rule===true)return;
    if(rule===false||!object(rule)){issue('invalid-schema');return;}
    for(const key of Object.keys(rule))if(!attributes.has(key))issue('unsupported-keyword');
    if(rule.type&&!(Array.isArray(rule.type)?rule.type:[rule.type]).some(type=>fitsType(type,unit))){issue('type');return;}
    if(own(rule,'const')&&!equal(rule.const,unit))issue('const');
    if(rule.enum&&!rule.enum.some(example=>equal(example,unit)))issue('enum');
    for(const key of ['oneOf','anyOf','allOf']){
      if(!rule[key])continue;
      const matched=rule[key].filter((each,i)=>{const local=[];inspect(each,unit,at,path(path(pathAt,key),i),local);return local.length===0;}).length;
      if(key==='oneOf'?matched!==1:key==='anyOf'?matched<1:matched!==rule[key].length)issue(key);
    }
    if(rule.not!==undefined){
      const local=[];inspect(rule.not,unit,at,path(pathAt,'not'),local);
      if(local.length===0)issue('not');
    }
    if(object(unit)){
      const keys=Object.keys(unit),properties=rule.properties??{};
      if(rule.minProperties!==undefined&&keys.length<rule.minProperties)issue('minProperties');
      if(rule.maxProperties!==undefined&&keys.length>rule.maxProperties)issue('maxProperties');
      for(const key of rule.required??[])if(!own(unit,key))issue('required',path(at,key));
      for(const key of keys){
        if(own(properties,key))inspect(properties[key],unit[key],path(at,key),path(path(pathAt,'properties'),key),sink);
        else if(rule.additionalProperties===false)issue('additionalProperties'); // no dynamic names exposed
        else if(object(rule.additionalProperties))inspect(rule.additionalProperties,unit[key],at,path(pathAt,'additionalProperties'),sink);
      }
    }
    if(Array.isArray(unit)){
      if(rule.minItems!==undefined&&unit.length<rule.minItems)issue('minItems');
      if(rule.maxItems!==undefined&&unit.length>rule.maxItems)issue('maxItems');
      if(rule.uniqueItems===true&&(rule.maxItems===undefined||unit.length<=rule.maxItems)){
        const keys=unit.map(item=>canonicalKey(item));
        if(new Set(keys).size!==keys.length)issue('uniqueItems');
      }
      if(rule.items!==undefined)for(let i=0;i<unit.length&&sink.length<16;i++)inspect(rule.items,unit[i],path(at,i),path(pathAt,'items'),sink);
    }
    if(typeof unit==='string'){
      const length=[...unit].length;
      if(rule.minLength!==undefined&&length<rule.minLength)issue('minLength');
      if(rule.maxLength!==undefined&&length>rule.maxLength)issue('maxLength');
      if(rule.pattern!==undefined&&!new RegExp(rule.pattern,'u').test(unit))issue('pattern');
    }
    if(typeof unit==='number'){
      if(rule.minimum!==undefined&&unit<rule.minimum)issue('minimum');
      if(rule.maximum!==undefined&&unit>rule.maximum)issue('maximum');
      if(rule.exclusiveMinimum!==undefined&&unit<=rule.exclusiveMinimum)issue('exclusiveMinimum');
      if(rule.exclusiveMaximum!==undefined&&unit>=rule.exclusiveMaximum)issue('exclusiveMaximum');
      if(rule.multipleOf!==undefined&&!Number.isInteger(unit/rule.multipleOf))issue('multipleOf');
    }
  }
  inspect(contract?.schema,value,'','',errors);
  return {valid:errors.length===0,errors};
}

