// Public settlement progress only. Never render internal results, errors or receipts.
const SETTLEMENT_LABELS=Object.freeze({
  due:'待處理',pending:'待處理',queued:'待處理',planned:'待處理',running:'處理中',
  ready:'已完成',completed:'已完成',committed:'已完成',settled:'已完成',
  failed:'失敗',interrupted:'等待恢復',uncertain:'結果待確認',retry_required:'等待重試',
  waiting_boundary:'等待確認章界',no_change:'無變更',noop:'無需維護',skipped:'無需維護',
  not_required:'無需維護',stale:'來源已變更'
});
export function chapterSettlementPresentation(status,cast=[]){
  if(!status||status.blocked!==true)return null;
  const label=x=>SETTLEMENT_LABELS[x]??'尚未開始', chapter=status.chapter;
  const summaryLabel=status.summary?.status??status.summaryStatus;
  const heading=chapter?.startTurn!=null&&chapter?.endTurn!=null
    ?'章節結算 · 第 '+chapter.startTurn+'–'+chapter.endTurn+' 回合'
    :'章節結算 · 確認章界';
  const failure=status.failure?.code??status.failureCode??null;
  const reason=typeof failure==='string'&&/^[A-Z][A-Z0-9_]{1,80}$/.test(failure)?failure:null;
  const rows=(Array.isArray(status.characters)?status.characters:[]).slice(0,128)
    .filter(x=>x&&typeof x.characterId==='string')
    .map(x=>({name:cast.find(c=>c.id===x.characterId)?.name??x.characterId,
      memory:label(x.status??x.remember?.status),compaction:x.compactionStatus||x.compaction?.status?label(x.compactionStatus??x.compaction.status):null}));
  return {heading,progress:label(status.status),summary:label(summaryLabel),rows,reason,retryable:status.retryable===true};
}
export function mountChapterSettlement(element,{onRetry}={}){
  element.setAttribute('aria-live','polite');element.setAttribute('aria-label','章節結算進度');
  let serial=0,last=null,busy=false,retryError=null,current=null;
  function node(tag,value){const e=element.ownerDocument.createElement(tag);e.textContent=value;return e;}
  function render(){
    const display=current;
    element.hidden=!display;
    if(!display){element.replaceChildren();return;}
    const list=node('ul','');
    list.append(node('li','全局摘要：'+display.summary));
    for(const r of display.rows)list.append(node('li',r.name+'：記憶 '+r.memory+(r.compaction?' · 整理 '+r.compaction:'')));
    const button=node('button',busy?'正在查回結算…':'重試未完成項目');
    button.type='button';button.className='quiet';button.disabled=busy;
    button.addEventListener('click',async()=>{
      if(busy||!current?.retryable||!onRetry)return;
      const selected=serial;busy=true;retryError=null;render();
      try{await onRetry();}catch(e){if(selected===serial)retryError=e?.code==='CHAPTER_SETTLEMENT_BUSY'?'另一個結算操作正在處理。':'目前無法重試；請檢查章節工作狀態後再試。';}
      finally{busy=false;render();}
    });
    element.replaceChildren(node('strong',display.heading),node('p',display.progress+'。已完成的正文仍可閱讀；結算完成後會恢復送出。'),list,
      ...[display.reason&&node('p','阻塞原因：'+display.reason),display.retryable&&onRetry&&button,retryError&&node('p',retryError)].filter(Boolean));
  }
  return function update(status,cast,scope){
    const next=chapterSettlementPresentation(status,cast),key=JSON.stringify([scope,next]);
    if(last===key)return;
    last=key;serial++;retryError=null;current=next;render();
  };
}

