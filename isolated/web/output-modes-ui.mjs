// Presentation only. The Host owns the supported work kinds and mode inheritance.
export function mountOutputModes(document,{global=false}={}){
  const el=(tag,text,parent)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(parent)parent.append(node);return node;};
  const root=el('details');root.dataset.outputModes='';root.hidden=true;
  el('summary','輸出格式（進階）',root);
  el('p','可單獨設定工作輸出格式，不必另選模型。設為供應商約束前，請確認實際路線支援；不支援或不接受時會明確報錯，不會默默降級或切換模型。既有執行中／需接續的工作不變。',root).className='hint';
  const rows=el('div',undefined,root),picks=new Map();
  const captions={director:'導演交接',writer:'Writer 正文',draft:'草稿',prose:'分稿正文',prose_repair:'正文格式修復',post_stat:'PostStat 結算',architect:'架構師交接',adjudicate:'裁定',character:'角色諮詢',character_remember:'角色 Remember／自我回顧',character_compaction:'角色記憶整理',chapter_analysis:'章節分析',chapter_summary:'章節摘要',chapter_rerank:'章節檢索重排',summary:'故事摘要',calendar_plan:'日曆規劃',forum_post:'論壇發文',forum_reply:'論壇回覆',diary:'角色日記',inspiration_plan:'靈感規劃',inspiration:'靈感注入',ideas:'玩家靈感',plot_compass:'劇情羅盤'};
  const labels={prompt_only:'Prompt Only（不向供應商要求格式）',json_object:'JSON Mode（只要求 JSON 物件）',json_schema:'Schema（約束結構，仍由舞台驗證）'};
  const origin={run:'本局設定',global:'全域設定',default:'系統預設'};
  let disabled=false,initial={};
  function render(snapshot){
    rows.replaceChildren();picks.clear();initial=snapshot.settings.outputModes??{};
    const kinds=snapshot.outputModeKinds??[];root.hidden=!kinds.length;
    for(const kind of kinds){
      const row=el('div',undefined,rows),label=el('label',(captions[kind]??kind)+' ',row),select=el('select',undefined,label);
      select.dataset.outputWorkKind=kind;
      const opt=(value,text)=>{const o=el('option',text,select);o.value=value;};
      opt('',global?'沿用系統預設':'沿用全域設定');
      const support=snapshot.outputModeOptions?.[kind]??Object.keys(labels);
      for(const [value,title] of Object.entries(labels))if(support.includes(value)||initial[kind]===value)opt(value,title);
      select.value=initial[kind]??'';select.disabled=disabled;
      const m=snapshot.effectiveOutputModes?.[kind]??'prompt_only',from=snapshot.outputModeSources?.[kind]??'default';
      el('small','　目前：'+(labels[m]??m)+'（'+(origin[from]??from)+'）'+(support.length===1?'；此工作不使用供應商格式約束。':''),row);
      picks.set(kind,select);
    }
  }
  return {root,render,setDisabled(value){disabled=value;for(const pick of picks.values())pick.disabled=value;},changes(){
    const next=Object.fromEntries([...picks].flatMap(([kind,pick])=>pick.value?[[kind,pick.value]]:[]));
    return [...picks].some(([kind,pick])=>(initial[kind]??'')!==pick.value)?{...initial,...Object.fromEntries([...picks].map(([kind,pick])=>[kind,next[kind]??null]))}:undefined;
  }};
}
