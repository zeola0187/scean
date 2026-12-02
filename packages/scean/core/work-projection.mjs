import {clone, hash, json} from './contracts.mjs';

export const WORK_PROJECTION_POLICY='effective-work-v1';
const key=({id,revision,contentHash})=>json([id,revision,contentHash]);

// Source identity, revision and exact projected content, not semantic similarity.
export function extraRules(rules, selected=[]) {
  const seen=new Set(selected.map(e=>key({id:e.stableId??e.id??e.ref,revision:e.revision??1,contentHash:hash(e.content)})));
  return rules.filter(r=>{const k=key(r);if(seen.has(k))return false;seen.add(k);return true;});
}

const encode=x=>JSON.stringify(x);
const exactEntry = (left,right) => left.stableId!=null && left.stableId===right.stableId &&
  left.revision===right.revision && left.content===right.content && json(left)===json(right);

export function projectWorkConversation(stage,input,describe) {
  if(!['director','architect'].includes(stage)||!Array.isArray(input.conversation))return {input,replacements:[]};
  const entries=input.assembly?.sources?.worldbook?.entries??[];
  const authorEntries=input.authorContext?.selectedWorldbook?.entries??[];
  const replaces=[];
  const reference=ref=>describe?.lookup?.(ref);
  const conversation=input.conversation.map((m,i)=>{
    if(m.role!=='tool'||typeof m.result?.text!=='string')return m;
    let data;try{data=JSON.parse(m.result.text);}catch{return m;}
    if(!data||typeof data!=='object')return m;
    if(m.name==='lookup_worldbook'&&data.status==='reference') {
      const source=reference(data.ref);
      if(source?.active===false){
        replaces.push({callId:m.toolCallId,reason:source.reason,source});
        data={status:'historical_reference_expired',source};
      }else if(source?.active){
        const at=entries.findIndex(e=>(e.stableId??e.ref)===source.id&&(e.revision??1)===source.revision&&hash(e.content)===source.contentHash);
        if(at>=0){
          replaces.push({callId:m.toolCallId,reason:'same_effective_source',source});
          data={status:'reference_in_packet',ref:data.ref,at:'/assembly/sources/worldbook/entries/'+at};
        }
      }
    } else if(m.name==='lookup_worldbook'&&data.status==='matches'){
      data.hits=data.hits.map(h=>{
        const source=reference(h.ref);
        if(source?.active!==false)return h;
        replaces.push({callId:m.toolCallId,reason:source.reason,source});
        return {status:'historical_reference_expired',source};
      });
    } else if(m.name==='consult_architect'&&data.status==='staged'&&Array.isArray(data.publicRefs)){
      data.publicRefs=data.publicRefs.map(r=>{
        const current=describe?.author?.(r.id);
        if(current&&(current.revision!==r.revision||current.contentHash!==r.contentHash||current.inactiveReason||current.status!=='active')){
          const reason=current.inactiveReason??(current.status==='active'?'superseded':'revision_'+current.status);
          const source={id:r.id,revision:r.revision,contentHash:r.contentHash,current};
          replaces.push({callId:m.toolCallId,reason,source});
          return {...r,status:'historical_reference_expired',reason,current};
        }
        return r;
      });
    } else if(m.name==='author_read'&&data.status==='found'&&Array.isArray(data.entries)){
      data.entries=data.entries.map(entry=>{
        const at=authorEntries.findIndex(e=>exactEntry(e,entry));
        if(at<0)return entry;
        const pointer={status:'reference_in_packet',id:entry.stableId,revision:entry.revision,at:'/authorContext/selectedWorldbook/entries/'+at};
        if(encode(pointer).length>=encode(entry).length)return entry;
        replaces.push({callId:m.toolCallId,reason:'same_effective_source',source:{id:entry.stableId,revision:entry.revision,contentHash:hash(entry.content)}});
        return pointer;
      });
    }
    const rendered=encode(data);
    return rendered===m.result.text?m:{...m,result:{...m.result,text:rendered}};
  });
  return {input:{...input,conversation},replacements:replaces};
}
