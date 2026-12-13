const ALL=Object.freeze(['director','writer','character']);
export const CURRENT_COGNITION_LIMIT=Object.freeze({rows:24,totalChars:6500,text:2200,intentions:4000,edits:12,refs:8,label:120});
const K=CURRENT_COGNITION_LIMIT;
const own=(o,k)=>Object.hasOwn(o,k);
const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const shape=(o,required,optional=[])=>obj(o)&&required.every(k=>own(o,k))&&Object.keys(o).every(k=>required.includes(k)||optional.includes(k));
const text=(x,n,{blank=false}={})=>typeof x==='string'&&x.isWellFormed()&&x.length<=n&&(blank||!!x.trim());
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(x)&&!/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9]|constructor|prototype)$/i.test(x);
const audience=x=>Array.isArray(x)&&x.length>=1&&x.length<=ALL.length&&new Set(x).size===x.length&&x.every(v=>ALL.includes(v));
function fail(code){const error=new Error(code);error.code=code;throw error;}
function keyAllowed(area,key,snapshot){
 if(typeof key!=='string')return false;
 const parts=key.split(':');if(parts.length!==2||!validId(parts[1]))return false;
 const [kind,id]=parts;
 if(area==='world')return ['topic','local'].includes(kind);
 if(area!=='social')return false;
 if(kind==='actor')return id==='player'||snapshot?.characters?.some(c=>c.id===id)===true;
 return ['group','local'].includes(kind);
}
function checkSize(state){
 const rows=['social','world'].flatMap(a=>[...state[a].values()].filter(r=>r.text!==undefined));
 if(['social','world'].some(a=>state[a].size>K.rows*4)||['social','world'].some(a=>[...state[a].values()].filter(r=>r.text!==undefined).length>K.rows)||
  rows.reduce((n,r)=>n+r.text.length+r.label.length+r.key.length,0)+(state.intentions?.length??0)>K.totalChars)fail('CHARACTER_COGNITION_CAPACITY');
}
export function assertCurrentCognitionSeed(value,snapshot){
 if(!shape(value,[],['social','world','intentions','intentionsAudience']))fail('CHARACTER_COGNITION_SEED_INVALID');
 for(const area of ['social','world']){
  if(!own(value,area))continue;
  const list=value[area];if(!Array.isArray(list)||list.length>K.rows)fail('CHARACTER_COGNITION_SEED_INVALID');
  const seen=new Set();
  for(const row of list){
   if(!shape(row,['key','label','text'],['audience'])||!keyAllowed(area,row.key,snapshot)||seen.has(row.key)||
    !text(row.label,K.label)||!text(row.text,K.text)||(own(row,'audience')&&!audience(row.audience)))fail('CHARACTER_COGNITION_SEED_INVALID');
   seen.add(row.key);
  }
 }
 if((own(value,'intentions')&&value.intentions!==null&&!text(value.intentions,K.intentions))||
  (own(value,'intentionsAudience')&&!audience(value.intentionsAudience)))fail('CHARACTER_COGNITION_SEED_INVALID');
 checkSize(cognitionState(value));
 return value;
}
export function cognitionState(seed={}){
 const result={intentions:seed.intentions??null,intentionsAudience:[...(seed.intentionsAudience??ALL)]};
 for(const area of ['social','world'])result[area]=new Map((seed[area]??[]).map(r=>[r.key,{...r,audience:[...(r.audience??ALL)]}]));
 return result;
}
export function currentCognition(state){
 return structuredClone({social:[...state.social.values()].filter(r=>r.text!==undefined),world:[...state.world.values()].filter(r=>r.text!==undefined),
  intentions:state.intentions,intentionsAudience:state.intentionsAudience});
}
export function projectCurrentCognition(value,role){
 const allows=r=>(r??ALL).includes(role);
 return {social:(value?.social??[]).filter(r=>allows(r.audience)).map(({key,label,text})=>({key,label,text})),
  world:(value?.world??[]).filter(r=>allows(r.audience)).map(({key,label,text})=>({key,label,text})),
  intentions:allows(value?.intentionsAudience)?value?.intentions??null:null};
}
export function assertCognitionDelta(delta,{snapshot,scope,state,allowRepeated=false,maxEdits=K.edits}){
 const refs=(a,required)=>Array.isArray(a)&&a.length>=Number(required)&&a.length<=K.refs&&new Set(a).size===a.length&&a.every(v=>scope.has(v));
 if(!shape(delta,['cognitionEdits','intentions','intentionSourceRefs','selfSourceRefs'])||!Array.isArray(delta.cognitionEdits)||
  delta.cognitionEdits.length>maxEdits||
  !(delta.intentions===null||delta.intentions===''||text(delta.intentions,K.intentions))||
  !refs(delta.intentionSourceRefs,delta.intentions!==null)||(delta.intentions===null&&delta.intentionSourceRefs.length)||
  !refs(delta.selfSourceRefs,false)||(delta.intentions!==null&&!state.intentionsAudience.includes('character')))fail('CHARACTER_COGNITION_DELTA_INVALID');
 const seen=new Set();
 for(const e of delta.cognitionEdits){
  if(!shape(e,['area','key','op','label','text','sourceRefs'])||!keyAllowed(e.area,e.key,snapshot)||!['set','clear'].includes(e.op)||
   !refs(e.sourceRefs,true)||(e.op==='clear'?e.text!==null||e.label!==null:!text(e.text,K.text)||!text(e.label,K.label)))fail('CHARACTER_COGNITION_DELTA_INVALID');
  const id=e.area+'|'+e.key;
  if((!allowRepeated&&seen.has(id))||(e.key.startsWith('group:')&&!state[e.area].has(e.key))||(state[e.area].has(e.key)&&!state[e.area].get(e.key).audience.includes('character')))fail('CHARACTER_COGNITION_DELTA_INVALID');
  seen.add(id);
 }
 return delta;
}
/** Keep tombstones, including old ACLs, so neither seeds nor permissions
 * reappear when a key is cleared and later set again. */
export function applyCognitionDelta(state,delta){
 for(const e of delta.cognitionEdits){
  const scope=state[e.area];const acl=scope.get(e.key)?.audience??ALL;
  scope.set(e.key,e.op==='clear'?{key:e.key,audience:[...acl]}:{key:e.key,label:e.label,text:e.text,audience:[...acl]});
 }
 if(delta.intentions!==null)state.intentions=delta.intentions||null;
 checkSize(state);
 return state;
}
export const emptyCognitionDelta=()=>({cognitionEdits:[],intentions:null,intentionSourceRefs:[],selfSourceRefs:[]});
export const cognitionDeltaChanged=x=>x.cognitionEdits.length>0||x.intentions!==null;
