import {open} from 'node:fs/promises';
import path from 'node:path';
import {hash, json, safeId} from './contracts.mjs';

// Optional restart cache. Ownership and publication remain in the canonical Run.
// Bound each validated map/single/reduce slot to the settlement, plan and effective route.
export function chapterMapCheckpoint({store, run, settlement, plan, routePin, validate, contract, signal}) {
  if (!settlement || !store.runDir || !store.atomic) return null;
  const directory = path.join(store.runDir(run.runId), 'chapter-map-checkpoints', safeId(settlement.id));
  const mode = routePin?.outputModes?.chapter_summary ?? 'prompt_only';
  const source = {version:1, run:run.runId, snapshot:run.snapshot.hash, head:run.head, settlement:settlement.id,
    plan:plan.planHash, mode, contract, requested:routePin?.routes?.chapter_summary ?? routePin?.routes?.summary ?? null,
    settings:[routePin?.runRevision ?? null, routePin?.globalRevision ?? null]};
  return (index, description, input, budget) => {
    if (!(Number.isSafeInteger(index)&&index>0) && !['single','reduce'].includes(index)) return null;
    const route=description?.checkpointRoute;
    if (!route?.effective?.provider || !route.effective.model || (mode!=='prompt_only' && !route.outputControlVersion)) return null;
    const basis=hash({...source, route, requested:description.requested??source.requested, inputTextHash:hash(JSON.stringify(input)), budget, index});
    const file=path.join(directory, String(index)+'.json'), limit=typeof index==='number'?32768:128*1024;
    return {
      async read() {
        let handle,raw;
        try {
          handle=await open(file,'r');
          if((await handle.stat()).size>limit)return null;
          raw=await handle.readFile({encoding:'utf8',signal});
        } catch(error) { if(error.code==='ENOENT')return null;throw error; }
        finally { await handle?.close(); }
        try {
          const {checksum,...content}=JSON.parse(raw);
          if(content.basis!==basis || hash(content)!==checksum || (typeof index==='number'&&json(content.value).length>plan.mapOutputChars))return null;
          validate(content.value);
          safeId(content.operationId);
          if(typeof content.model!=='string'||! /^[A-Za-z0-9][A-Za-z0-9._/-]{0,159}$/.test(content.model))return null;
          return content;
        } catch { return null; }
      },
      async write(operationId,model,value,receipt) {
        if(!receipt && typeof index!=='number')return;
        if(receipt){
          const actual=receipt.effective;
          if(!actual||['provider','model','reasoningEffort','maxTokens'].some(key=>(actual[key]??null)!==(route.effective[key]??null))||receipt.outputControl?.effectiveMode!==mode)return;
          if(['schemaHash','protocol','endpoint'].some(key=>route.plan?.[key]&&route.plan[key]!==receipt.outputControl[key]))return;
        }
        const content={basis,operationId,model,value};
        await store.atomic(file,{...content,checksum:hash(content)},{signal,maxBytes:limit});
      }
    };
  };
}
