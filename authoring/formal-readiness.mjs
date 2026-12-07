import {SceanError} from '../core/contracts.mjs';
import {routinePolicy} from '../core/world-routine.mjs';
export function formalReadiness(snapshot){
 const def=snapshot.worldRoutineDefinition??snapshot.card?.data?.extensions?.scean?.worldRoutineDefinition;
 if(def?.forum!==true)return [];
 const item=(reason,message)=>({itemID:'D.world-routine.forum-medium',reason,message,field:'worldRoutineDefinition.medium'});
 if(def.medium==null)return [item('FORUM_MEDIUM_REQUIRED','論壇已啟用，但沒有設定論壇媒介。請設定媒介（名稱和 ID），或在作品不需要論壇時關閉論壇。')];
 try{const policy=routinePolicy(def,snapshot.characters??[]);if(!policy?.medium?.label?.trim())throw new Error('blank medium');}catch{return [item('FORUM_MEDIUM_INVALID','論壇已啟用，但論壇設定不符合舞台規格。請檢查媒介名稱、ID 和適用條件，或關閉不需要的論壇。')];}
 return [];
}
export function assertFormalReadiness(snapshot){
 const first=formalReadiness(snapshot)[0];if(first)throw new SceanError(first.reason,first.message);
}
