import {SceanError,text} from './contracts.mjs';

// Parse at most one terminal object. Match JSON delimiters and quoted strings
// backwards so literal braces in strings and earlier prose cannot mask a suffix.
function terminalObject(value){
  if(!value.endsWith('}'))return null;
  let depth=0,quoted=false;
  for(let i=value.length-1;i>=0;i--){
    const char=value[i];
    if(char==='"'){
      let j=i-1;
      while(j>=0&&value[j]==='\\')j--;
      if((i-1-j)%2===0)quoted=!quoted;
      i=j+1;
    }else if(!quoted){
      if(char==='}')depth++;
      else if(char==='{'&&--depth===0){
        try{return {record:JSON.parse(value.slice(i)),start:i};}
        catch{return null;}
      }
    }
  }
  return null;
}

// Ignore code inside the story. Only a fence enclosing the very last block
// needs inspection; unrelated fenced blocks are not Writer envelopes.
function terminalFence(value){
  let fence=null,closing=null;
  for(const line of value.matchAll(/[^\r\n]*(?:\r\n|\n|\r|$)/gu)){
    if(!line[0])continue;
    const match=/^ {0,3}(\x60{3,}|~{3,})([^\r\n]*)/u.exec(line[0]);
    if(!match)continue;
    const [,marker,info]=match;
    if(fence){
      if(marker[0]===fence.marker[0]&&marker.length>=fence.marker.length&&!info.trim()){
        closing=line.index+line[0].length===value.length?{...fence,end:line.index}:null;
        fence=null;
      }
    }else if(marker[0]!=='\x60'||!info.includes('\x60')){
      fence={marker,start:line.index,content:line.index+line[0].length,language:info.trim().toLowerCase()};
    }
  }
  return {open:fence,closing};
}

function writerFormat(value){
  const exterior=value.trimEnd();
  if(!/[}\x60~]$/u.test(exterior))return null;
  const fence=terminalFence(exterior);
  if(fence.open)return null;
  const closed=fence.closing;
  if(closed&&closed.language&&closed.language!=='json')return null;
  const candidate=terminalObject(closed?exterior.slice(closed.content,closed.end).trimEnd():exterior);
  if(!candidate)return null;
  const {record,start}=candidate;
  if(typeof record.finalBody!=='string')return null;
  if(closed&&exterior.slice(closed.content,closed.content+start).trim())return null;
  const prefix=exterior.slice(0,closed?.start??start);
  if(!closed&&/^ {0,3}>/u.test(prefix.slice(Math.max(prefix.lastIndexOf('\n'),prefix.lastIndexOf('\r'))+1)))return null;
  const whole=!prefix.trim();
  const marked=record.sceanWriter===1||Array.isArray(record.dialogue)||typeof record.candidateRef==='string';
  const keys=Object.keys(record);
  const alternate=keys.length===2&&typeof record.id==='string'&&record.id.trim();
  if(marked||alternate||whole&&keys.length===1)return whole?'legacy_envelope':'mixed_envelope';
  // A partial resemblance is not enough to reject in-world JSON.
  return 'ambiguous_terminal_object';
}

export function acceptWriterBody(value,{onAmbiguous}={}){
  text(value,200000);
  if(!value.isWellFormed())throw new SceanError('WRITER_BODY_FORMAT');
  const signal=writerFormat(value);
  if(signal==='legacy_envelope'||signal==='mixed_envelope'){
    const message=signal==='legacy_envelope'
      ?'Writer returned a former transport envelope instead of pure prose.'
      :'Writer returned prose followed by a separate transport draft.';
    throw Object.assign(new SceanError('WRITER_BODY_FORMAT',message),{writerFormatSignal:signal});
  }
  if(signal)onAmbiguous?.(signal);
  return value;
}

// Find unchanged islands in edited prose. Reject ambiguous alignments.
export function editionWithinRanges(original,revision,ranges){
  const edits=[];
  let start=ranges[0].start;
  if(!revision.startsWith(original.slice(0,start)))throw new SceanError('NONLOCAL_PROSE_PATCH');
  for(let i=0;i<ranges.length;i++){
    const range=ranges[i],last=i===ranges.length-1;
    const anchor=original.slice(range.end,last?original.length:ranges[i+1].start);
    const end=last?revision.length-anchor.length:revision.indexOf(anchor,start);
    if(end<start || !revision.startsWith(anchor,end) || (!last && (!anchor || revision.indexOf(anchor,end+1)!==-1)))
      throw new SceanError('NONLOCAL_PROSE_PATCH');
    edits.push({start:range.start,end:range.end,replacement:revision.slice(start,end)});
    start=end+anchor.length;
  }
  return edits;
}
