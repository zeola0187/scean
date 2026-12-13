// Separate editorial readability from in-world knowledge and public disclosure.
import { clone } from './contracts.mjs';
import { ownerData, publicData } from './memory-policy.mjs';
import { projectPlayerCharacter } from './player-text.mjs';
import { projectCurrentCognition } from './character-cognition.mjs';
import { characterWorkspaceFor } from './character-workspace.mjs';
import { estimateContextTokens } from './context-budget.mjs';
import { characterPerformanceEnabled, isolatedPerformanceBlocksFor } from './character-isolation.mjs';

export {characterPerformanceEnabled} from './character-isolation.mjs';
const seats = new Set(['director', 'writer', 'character']);
/**
 * One projection for dispatch and authorized author preview. Isolated
 * author material never enters a public source or another actor's workspace.
 */
export function actorPerformancePacket(run, recipient, actorId) {
 if (!characterPerformanceEnabled(run) || !seats.has(recipient)) return null;
 const authorized = isolatedPerformanceBlocksFor(run,recipient,actorId);
 return {
  version:1, meaning:'Editorial role portrayal only. Reading this material grants neither in-world knowledge nor permission to reveal it.',
  isolatedBlockUse:'Restricted source for this seat only. Do not quote or restate it in downstream handoffs, tool questions or advice; communicate playable consequences without exposing the source, unless the established scene intentionally reveals the information.',
  characters:run.snapshot.characters.filter(actor => recipient !== 'character' || actor.id === actorId).map(actor => {
   const owner = characterWorkspaceFor(run,actor.id);
   const fields = Object.fromEntries(['id','name','identity','description','relationships','publicDescription','portrayal']
    .filter(k=>Object.hasOwn(actor,k)).map(k=>[k,clone(actor[k])]));
   const blocks=authorized.filter(row=>row.actorId===actor.id).map(({id,text})=>({id,text}));
   return { authoredProfile:projectPlayerCharacter(recipient==='character'?ownerData(fields,actorId):publicData(fields),run.playerIdentity?.name), selfDescription:owner.selfDescription,
    currentCognition:projectCurrentCognition(owner.currentCognition,recipient),
    ...(blocks.length?{isolatedBlocks:blocks}:{}) };
  }),
 };
}

export function performanceReceipt(packet) {
 if(!packet)return null;
 return {policy:'full_authorized_performance_v1',actors:packet.characters.map(row=>({
  id:row.authoredProfile.id, fields:Object.keys(row.authoredProfile), selfDescription:!!row.selfDescription,
  social:row.currentCognition.social.length,world:row.currentCognition.world.length,
  intentions:!!row.currentCognition.intentions,
 })),bytes:Buffer.byteLength(JSON.stringify(packet)),estimate:estimateContextTokens(packet),
  isolatedBlocks:{delivered:packet.characters.reduce((n,row)=>n+(row.isolatedBlocks?.length??0),0),policy:'authorized_direct_read'}};
}
