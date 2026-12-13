// Public settlement progress only. Never render internal results, errors or receipts.
const SETTLEMENT_LABELS=Object.freeze({
  due:'待處理',pending:'待處理',queued:'待處理',planned:'待處理',running:'處理中',
  ready:'已完成',completed:'已完成',committed:'已完成',settled:'已完成',
  failed:'失敗',interrupted:'等待恢復',uncertain:'結果待確認',retry_required:'等待重試',
  waiting_boundary:'等待確認章界',no_change:'無變更',noop:'無需維護',skipped:'無需維護',
  not_required:'無需維護',stale:'來源已變更'
});
// Player-language explanation for a blocking settlement. The raw code stays in
// `diagnostic` for the details disclosure; it is never the main message.
const SETTLEMENT_REASONS=Object.freeze({
  MODEL_TIMEOUT:'模型回應逾時',CHAPTER_DISPATCH_OUTCOME_UNKNOWN:'上次整理被中斷',CHAPTER_SETTLEMENT_INTERRUPTED:'上次整理被中斷',
  INVALID_CHAPTER_DATA:'模型回傳的章節資料格式不符',CHAPTER_MODELS_DISABLED:'章節整理模型尚未設定',
  CHAPTER_SETTLEMENT_RETRY_LIMIT:'這一章的重試次數已用完',HOST_BUSY:'舞台同時處理的工作太多',RUN_BUSY:'這場演出正在處理其他工作'
});
export function chapterSettlementPresentation(status,cast=[]){
  if(!status||status.blocked!==true)return null;
  const label=x=>SETTLEMENT_LABELS[x]??'尚未開始', chapter=status.chapter;
  const summaryLabel=status.summary?.status??status.summaryStatus;
  const heading=chapter?.startTurn!=null&&chapter?.endTurn!=null
    ?'章節整理 · 第 '+chapter.startTurn+'–'+chapter.endTurn+' 回合'
    :'章節整理 · 確認章界';
  const failure=status.failure?.code??status.failureCode??null;
  const reason=typeof failure==='string'&&/^[A-Z][A-Z0-9_]{1,80}$/.test(failure)?failure:null;
  const rows=(Array.isArray(status.characters)?status.characters:[]).slice(0,128)
    .filter(x=>x&&typeof x.characterId==='string')
    .map(x=>({name:cast.find(c=>c.id===x.characterId)?.name??x.characterId,
      memory:label(x.status??x.remember?.status),compaction:x.compactionStatus||x.compaction?.status?label(x.compactionStatus??x.compaction.status):null}));
  const auto=status.automation&&typeof status.automation==='object'?status.automation:{};
  const failed=['failed','interrupted','retry_required','uncertain'].includes(status.status);
  // Pending work with no scheduler behind it (older Hosts, or a stalled queue)
  // still offers the reader the retry action instead of waiting forever.
  const scheduled=status.status==='running'||auto.queued===true||auto.running===true;
  const phase=!failed&&scheduled?'working':failed&&(auto.willAutoRetry===true||auto.running===true)?'auto_retry':'needs_reader';
  const cause=reason?(SETTLEMENT_REASONS[reason]??'整理時發生問題'):null;
  const range=chapter?.startTurn!=null&&chapter?.endTurn!=null?'第 '+chapter.startTurn+'–'+chapter.endTurn+' 段':'這一章';
  const doing=status.status==='running'||auto.running===true;
  const message=phase==='working'
    ?(doing?'正在整理'+range+'：寫章節摘要、更新角色記憶。完成後就能繼續送出。':'已排入整理（'+range+'），馬上開始。')+'你可以先寫下一步，整理完也不會自動送出。'
    :phase==='needs_reader'&&!failed
    ?'這一章的整理還沒開始。正文已保存，請按「重試未完成項目」開始整理。'
    :phase==='auto_retry'
      ?(cause?cause+'，':'')+'系統會自動再試一次。正文已保存，不需要你操作。'
      :(cause?cause+'。':'')+'正文已保存。請按「重試未完成項目」再試；已完成的部分不會重做。';
  return {heading,...(status.expectedCheckpointId?{expectedCheckpointId:status.expectedCheckpointId}:{}),progress:label(status.status),summary:label(summaryLabel),rows,reason,retryable:status.retryable===true,phase,message,
    readerAction:phase==='needs_reader'&&status.retryable===true};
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
      try{await onRetry(display.expectedCheckpointId);}catch(e){if(selected===serial)retryError=e?.code==='CHAPTER_SETTLEMENT_BUSY'?'另一個結算操作正在處理。':'目前無法重試；請檢查章節工作狀態後再試。';}
      finally{busy=false;render();}
    });
    const details=node('details','');details.append(node('summary','整理進度'),list,...(display.reason?[node('p','診斷代碼：'+display.reason)]:[]));
    element.replaceChildren(node('strong',display.heading),node('p',display.message),details,
      ...[(display.readerAction||busy)&&onRetry&&button,retryError&&node('p',retryError)].filter(Boolean));
  }
  return function update(status,cast,scope){
    const next=chapterSettlementPresentation(status,cast),key=JSON.stringify([scope,next]);
    if(last===key)return;
    last=key;serial++;retryError=null;current=next;render();
  };
}

