# 模型輸入與資料責任

以當前 Single Writer 與明確選用的分段模式為準。能到達模型不等於保證被遵循；Host 按階段處理資料與容量，不把工作卡有寫視作已送達。

## 階段實際讀到什麼

| 階段 | 實際輸入與使用界線 |
| --- | --- |
| Director | `assembly` 與當輪工具 `conversation`。assembly 含 playerInput、可選 writingGuidance、公開投影後的 sources（卡、selector 選中世界書、preset、固定 selectedOpening）、摘要、近期完成對話、公開 Blueprint／worldState、共享可讀 Memory、身分資訊，以及允許提供 Writer 的 Host 衍生事實。產出公開 writing brief；可查歷史、諮詢角色與 Stat；現代 Run 另有 Director 已授權的幕後人物資料。 |
| Character Agent | 受詢角色本人有權的背景、關係、認知、State／Memory，以及 publicWorld、世界書、玩家輸入、問題、當前事件、最近正式回合等。演員可讀不等於角色已知，其他角色的私人原文不因在場或被提及就送來。 |
| Single Writer（預設） | 獲授權的公開上下文與適用 Preset、玩家輸入、Director 交接與證據、寫作 Skill；現代 Run 另附 Writer 獲准的完整幕後人物演出設定。沒有固定第二次 Prose 改寫。 |
| Draft（分段） | `context: assembly` 與 `directorBrief`；沒有 Director 工具權限。角色顧問公開建議先回 Director，未另設「所有顧問原文直送 Draft」的輸入。Draft 決定供下一階段使用的事件序列。 |
| Prose（分段） | 基本輸入包含 `draft`、`playerInput`、公開投影後的 `preset`、`characterIdentities`。沒有整份卡、世界書、State、Memory 或角色顧問私人輸入；整份卡不直接進，現代 Run 另有 Writer 受眾人物投影，須核對具體模式與授權。保留草稿中的行動者、決策者、事件與結果。 |
| 局部 Writer／Prose repair | 禁詞機械命中的局部範圍、bodyHash、bannedTerms。只修指定字句，不增加事件或新狀態；這不是可由卡片 Prompt 自訂的語意重審。 |
| PostStat | 完成 `finalBody`、公開 `previousState`、角色身分、公開 Blueprint 與模型可見 outputContract。沒有 Director／顧問私人推理或未採用草稿。提出 contractVersion 2 delta；Host 驗證再提交。 |

`writingGuidance` 是 `engine.turn` 的可選當輪入參，進 Director／Draft assembly；它不是新卡欄位，也沒有本 Skill 可擅自呼叫的 Studio RP 工具。`preset` 在 handoff 固定，依模式投影至 Director、Single Writer 或分段 Draft／Prose；現有 Agent 卡片工具不提供任意改 Run preset 的權限。若作者要求直接調整 Prose 敘事風格，確認目前人類入口與固定 preset 是否能完成，不能杜撰 `card_set_preset` 或把卡片欄位改名冒充它。

## 卡片欄位的實際效果

| 資料 | 在此基準的作用 | 編寫判斷 |
| --- | --- | --- |
| `data.description`／`personality`／`scenario` | 作為卡片故事資料經公開投影送進相應階段的卡片來源（Director、Single Writer 或分段 Draft）。未標示的自由文字不會自動判斷秘密。 | 角色性格與互動習慣要標清歸屬；場景前提與作者限制分開寫清。不要把暫時事件覆寫成永久背景。 |
| `data.mes_example` | 保留字串並作為卡片資料送進相應階段的卡片來源（Director、Single Writer 或分段 Draft）；原生模型埠以 JSON 文字送 user message，沒有把此字串解析成額外 chat turns。 | 可以寫角色語氣示例，但標示情境與說話者。`<START>`、`{{char}}`、`{{user}}` 在此路徑沒有保證展開或消息分段效果，保留匯出相容文字也不能據此宣稱 Writer 機制。 |
| `data.system_prompt`／`post_history_instructions` | 作為卡片資料保留在 Director 與適用寫作階段的卡片來源；沒有替換 `SYSTEMS`、追加成系統角色、或依酒館位置插入歷史的實作。Prose 不直接收到它們。 | 既有酒館欄位可以保留供匯出。將 SCEAN 期望描述為故事／寫作指引及其可到達階段，不保證高優先權或直接控制 Prose。不要為了「啟用」欄位改 Writer。 |
| `data.creator_notes` | 可到達 依模式送入卡片來源；Director 使用有授權作者資訊。 | 不能當秘密保管庫，也不能把備註中的未來安排寫成已發生事件或強制每作必備安排。 |
| `data.extensions.scean.characters[]` | 公開名冊與幕後演出資料不同。現代 Run 的 Director／Writer 各自取得授權的完整人物背景、關係與當前認知；角色席只收其本人有權的私人資料。凍結舊 Run 不回填。 | 公開介紹不是完整人設替代。明示限制職位直讀的資訊用原生製卡分區，勿在公開人設副寫原文。 |
| `first_mes`／`alternate_greetings` | 卡片資料仍保留；若 Run 有 `sources.selectedOpening`，Director 指引以固定選中版本作初始場景。 | 本 Skill 不改開場白原文或方法；示例、選中開場與後續已提交歷史不要混為同一事件。 |

## 資料不是同一種真實

| 問題 | 適合的既有責任 | 不能推導出的結論 |
| --- | --- | --- |
| 作者知道某人的秘密或未來構想 | 作者備註與限制直讀的內容應分開；需個別受眾時用原生製卡授權 | 角色已知、現在已發生或一定要執行 |
| 角色本人有特定語氣、顧慮、錯誤信念或不願透露的過往 | 本人 definition／relationships／合法私人 State、owner Memory；公開語氣資料另按需要映射 | 其他人知道；顧問一定每輪出場 |
| 當前耐久現況改變 | 已宣告 State 契約，由完成正文與 PostStat 建議經 Host 驗證 | 只靠一句 Prompt 就寫入正式 State |
| 一段往事或見聞 | Memory 的 access 與 knowers 決定可讀者；epistemic 與 credibility 保留事實／經驗／信念／傳言／未確認及可信狀態 | `confirmed` 等於人人知情；正文被玩家看見等於全世界公開 |
| Host 由公開已提交 State 算出條件結果 | W01 `derivedFacts`，僅 `provideToWriter=true` 的結果投影給相應寫作階段，攜帶來源與版本 | 新的 State 寫入、NPC 記憶、同輪未提交事件的預測；unknown／unavailable 也不是真 |

共享 Writer 自動召回只接合法 `world_public` Memory；`known_event`／`private` 需本人 owner recall。`world_public` 必須 fact／confirmed；相信一件事、聽聞或錯認不能因此升成世界客觀事實。`player` 不是 NPC roster ID，也不能塞進 NPC memory knowers；玩家專屬經驗走既有 `playerHistory`，不自動注入 Writer／NPC。

Character Agent 回應的 `observable`、`publicUtterances`、`intendedDisclosures` 可公開供 Director 參考，`withheld` 與 `internal` 留在私人紀錄。這是結構邊界；Host 不會語意判定公開文字有沒有轉述秘密。只有完成正文真的描寫了揭露，才可能形成後續正式事件與知情記憶。不要把這套機制說成嚴格隔離一切自然語言知識的沙盒。

## 程式依據

- `packages/scean/core/writer-workflow.mjs`、`packages/scean/core/character-performance.mjs`：Single Writer 交接與幕後人物投影。

- `packages/scean/core/engine.mjs`：`assembleSources`、`publicSources`、`SYSTEMS`、`characterIdentities`、`SceanEngine.turn`。
- `packages/scean/core/prompt-r3.mjs`：`withR3Prompts` 的有效 Director／Draft／Prose／Character／PostStat 指引，優先於 engine 內被替換的歷史底稿。
- `packages/scean/core/context-budget.mjs`：`topFields`、`assemblyFields`、`budgetStage`。
- `packages/scean/core/memory-policy.mjs`：`publicData`、`publicCharacter`、`ownerCharacterContext`、`ownerStateForModel`、`eligibleMemory`。
- `packages/scean/core/character-advice.mjs`：`projectCharacterAdvice`。
- `packages/scean/core/derived-facts.mjs`：`projectDerivedFacts`。
- `packages/scean/plugin/native-model.mjs`：`createNativeModelPort.generate` 的 system 與 JSON user message 組裝。
- `packages/studio/lib/scean-integration.js`：`buildSavedSnapshot`、`createSceanControl`。
