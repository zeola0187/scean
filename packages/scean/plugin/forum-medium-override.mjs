// Operator-local compatibility setting for immutable, v1 active Runs.
// Only real runtime consumers project this value: never write it into canonical Run data.
import {readFileSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {routinePolicy} from '../core/world-routine.mjs';
let file;
export function configureForumMediumOverride(hostRoot){file=hostRoot?join(hostRoot,'forum-medium-override.json'):undefined;}
function config(run){
 const policy=run?.worldRoutine?.policy;
 if(!file||policy?.schemaVersion!==1||policy.forum!==true||policy.medium!==null)return null;
 try{
  const st=lstatSync(file);
  if(!st.isFile()||st.size>4096)return null;
  const v=JSON.parse(readFileSync(file,'utf8'));
  if(v?.schemaVersion!==1||v.runId!==run.runId||v.snapshotHash!==run.snapshot.hash||!Number.isSafeInteger(v.startDay)||v.startDay<1||typeof v.startHead!=='string'||!run.turns.some(t=>t.commitId===v.startHead))return null;
  const effective=routinePolicy({...run.snapshot.worldRoutineDefinition,medium:v.medium},run.snapshot.characters);
  if(!effective.medium)return null;
  return {policy:effective,startDay:v.startDay};
 }catch{return null;}
}
export function skipEarlierForumDay(run,day){const v=config(run);return !!v&&day<v.startDay;}
export function effectiveForumRun(run,day=run?.storyClock?.position?.earliest?.dayOrdinal){
 const v=config(run);
 return v&&Number.isSafeInteger(day)&&day>=v.startDay?{...run,worldRoutine:{...run.worldRoutine,policy:v.policy}}:run;
}

