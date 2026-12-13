import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { contained } from './card-service.js';

export const creativeEntry='先確認這部作品想讓玩家親自做什麼、欣賞什麼；委託清楚就開始，只有會改變體驗的分歧才問。新劇本或整體改編先用 skill(name="scean-creative-authoring-guide") 取得完整總綱。再按問題選既有方法：人物塑造、開場、對話、世界書、原生製卡與 State。局部修改不重讀全部；先決定哪些內容值得固定、哪些留給演出。想看案例才用 skill(name="scean-creative-casebook")。不為用工具增設機制或固定派送，不替玩家作重大決定。';

const resourceRoot=fileURLToPath(new URL('../skills/scean-native-authoring/',import.meta.url));
const provider='cardstudio-creative-references';
const invocation={modelInvocable:true,userInvocable:true};
const entries=new Map([
  ['scean-creative-authoring-guide',['creative-authoring-guide.zh-TW.md','舞台創作總綱：新劇本或整體改編先讀。以玩家體驗選擇人物席、State、世界書及必要的專業方法；局部修改不必重讀。']],
  ['scean-creative-casebook',['creative-casebook-index.zh-TW.md','舞台創作案例索引：按眼前設計問題挑一案。不是製卡必要流程。']],
  ['scean-creative-case-lamp',['creative-case-lamp.zh-TW.md','私用案例：吸菸燈。需要確定行動條件，但不想替人物下決定時讀取。']],
  ['scean-creative-case-rent',['creative-case-rent.zh-TW.md','私用案例：折租。需要管理客觀承諾，又想保留人物對它的主觀看法時讀取。']],
  ['scean-creative-case-address',['creative-case-address.zh-TW.md','私用案例：稱呼與場合。想將人物分寸、諮詢和正式經歷串接時讀取。']],
]);

// Use the existing DSH skill tool and Card Studio session fiber. No new tool,
// card field, agent, Architect dependency or model dispatch is introduced.
export function registerCreativeReferences(skills,loader,record) {
  skills.registerProvider(()=>{
    const resourceBase={kind:'directory',path:resourceRoot};
    const summary=(name,[filename,description])=>({name,description,source:'runtime',provider,rank:200,resourceBase,invocation,locator:{name}});
    return {name:provider,
      list:async()=>record.closing?[]:Array.from(entries,([name,entry])=>summary(name,entry)),
      get:async(candidate,options)=>{
        const name=candidate.locator?.name,entry=entries.get(name);
        if(!entry||record.closing)return undefined;
        await loader.validate(record.agent,record,null);
        options?.signal?.throwIfAborted();
        const path=await contained(resourceRoot,'references/'+entry[0],{existing:true});
        const content=(await readFile(path,'utf8')).trim();
        options?.signal?.throwIfAborted();
        await loader.validate(record.agent,record,null);
        if(!content)throw Error('Card Studio creative reference is empty.');
        loader.lifecycle(record,{event:'creative_reference_delivered',name,contentHash:createHash('sha256').update(content).digest('hex'),bytes:Buffer.byteLength(content)});
        return {...summary(name,entry),path,content};
      }
    };
  });
}
