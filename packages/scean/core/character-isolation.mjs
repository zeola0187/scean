// Direct access boundary for explicitly isolated author material.
// Authorization is based on its authored scope, never on downstream prose.
export const characterPerformanceEnabled = run => run?.snapshot?.characterCognitionSeeds?.performanceVersion === 1;
const seats = new Set(['director','writer','character']);
export function isolatedPerformanceBlocksFor(run, recipient, actorId) {
 if(!characterPerformanceEnabled(run)||!seats.has(recipient)||(recipient==='character'&&!actorId))return [];
 return (run.snapshot.characterCognitionSeeds.characters??[]).flatMap(seed => {
  if(recipient==='character'&&seed.characterId!==actorId)return [];
  // Check owner and audience before retrieving any text for this reader.
  return (seed.isolatedBlocks??[]).filter(block=>block.audience.includes(recipient))
   .map(({id,text})=>({actorId:seed.characterId,id,text}));
 });
}
