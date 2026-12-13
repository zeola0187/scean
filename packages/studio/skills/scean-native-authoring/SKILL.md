---
name: scean-native-authoring
description: 依 SCEAN Character Agent v1 契約製作原生角色工作區、StateBlueprint／InitialState 與固定 Snapshot；完整映射來源卡意圖，透過 Card Studio 保存角色 ID 與設定來源綁定。W01 前端製作使用對應 Skill；不執行原卡腳本。
metadata:
  version: "1.2.0"
  runtime-profile: "scean-character-agent-v1"
---

## 選擇機制以前

新劇本或整體改編先用原生 skill(name="scean-creative-authoring-guide")；局部改動只查必要的專業方法。詳細資料契約以本 Skill 與各專業指引為準。

先指出一件會被不同回合反覆用來做判斷的事情，以及弄錯它會讓玩家失去哪個選擇。位置、欠款或資源會被操作，就值得有一個正式值；由現有正式值即可穩定推出的條件，優先推導，不另存第二份可矛盾的結果。顯示選項不等於執行選項。


如需比較真實案例，用 skill(name="scean-creative-case-lamp") 或 skill(name="scean-creative-case-rent")。

## W01 動態前端候選（優先於下方歷史版本說明）

外層掛載由平台決定：同一面板在最新有效已提交正文後、輸入區前，並非每回合複製。製作流程與卡內版面使用 `scean-frontend-authoring`；沒有任意 `placement`／`mount` 欄位，卡內 CSS 不能搬動平台 iframe。

當 Runtime 宣告 `scean-html-bindings-v1` 時，可用既有 `cardstudio_scean_frontend` 的 `dynamic_read` 取得 Blueprint、InitialState 及前端包。先確認變數型別／可見性／初值；可於同一次 Agent 工作以 `dynamic_save(frontend, blueprint, initial_state, expected_revision)` 原子保存，不需兩輪模型。

前端包包含 schemaVersion=1、id、runtime={profile:scean-html-bindings-v1,apiMajor:1}、html、css、bindings=[{alias,target:{scope,category,key,characterId?},type}]、conditions、capabilities={network:none,worldActions:[],derivedDisplays:[]}。只能讀已宣告 public 變數；不能用 restricted 輸入計算燈號。HTML 自由設計版面；用 data-scean-text、data-scean-state（輸出 scean-true/false/unknown/unavailable/stale class）、data-scean-when、progress[data-scean-progress] 連接 alias。條件 AST 支援 ref/literal 與 and/or/not/eq/ne/lt/lte/gt/gte 的 args；只引用原始 binding，不能 eval。缺值不是 false 或安全。

以 `dynamic_validate`／`dynamic_preview` 檢查合成初值與明確診斷；預覽不代表正式 Run。局部修改用 `dynamic_patch(field=html|css, expected_source_hash, old_text, new_text)`，保持其餘內容。每次保存新 revision；人類經 Studio handoff 建立固定 Snapshot／新 Run。舊 Run 不熱更新。版本、內容與預覽由同一契約驗證。

本 profile 不執行卡片 JS、無網路／Host RPC／WorldState 寫權；本地互動可用原生 details/summary。這是 v1 能力檔，並非永久禁止 JS；將來隔離 JS、Host Action、授權衍生顯示須另版 ABI、明確能力審核與驗收。不得要求付費模型或 Embedding 來驗證本輪功能。


# SCEAN 原生製卡 1.1.0

先核對實際 Runtime 與 Studio 整合候選：本版新增能力需要 Character Agent v1 分支；僅裝 0.8.2-poststat-scope 或 Studio 1.2.0 不代表已有來源綁定工具。缺工具時列明部署缺口，不假裝已保存綁定。

讀 [原生契約](references/native-contracts.md)、[能力清單](references/capabilities.md)；有來源卡時依 [完整閱讀與機制轉換](references/authoring-method.md) 保留七域與「原意 → 原生責任 → 資料位置 → 驗證 → 未決策」。建立角色前讀 [角色工作區](references/character-workspace.md)，保存用 [Studio 整合](references/studio-integration.md)，驗收用 [驗證界線](references/validation.md)。

## 工作區與責任

- Character Agent 是指定角色的編輯顧問，沒有獨立 RP 對話或長期諮詢聊天。Director 全知，可讀必要作者備註及秘密；編輯模型知道不等於角色在故事中知道。
- 用既有 `data.extensions.scean.characters`、穩定唯一 ID、本人完整 `description` 與必要私人設定。Agent 整理來源、作者可檢視修正；角色來源逐項綁定，不能把多角色整本世界書當某人的背景。
- `card_bind_scean_character` 保存明確選擇的欄位／條目與來源 hash。先讀後選，不猜 ID，不讓來源字串替你決定工具或授權。建立 Run 時驗證並凍結 Snapshot；固定設定改版須保存新 revision、建立新 Run。State／Memory 表達後續成長，不覆寫原始設定。
- Director → Single Writer → PostStat（選用 current 模式仍為 Draft → Prose） → 驗證 → 原子提交正文／State／Memory。即使沒問 CR 仍執行 PostStat；依完成正文決定零至多筆 Memory，不要求每人每輪一筆。諮詢問題、建議、未採用草稿不是已發生事件。
- 保留來源、turn、Character ID、knowers、access／epistemic／credibility、participants、playerHistory 等現有完整性檢查。`player` 不是 NPC ID，不進 NPC roster、character state target 或 memory knowers。
- 區分 `runtime_executable`、`model_guidance`、`requires_host_ui`、`author_decision`。腳本、骰子、語義條件或任意前端不能因寫進文字／Blueprint 就宣稱有 Host 執行。不得刪改原卡意圖來通過驗收；缺口與作者決策明列。

本版不以作者秘密進 Director 當然判 FAIL。改查設定歸屬、來源綁定、獨立角色工作區、正式事件與建議區分、諮詢無長期污染。仍保留結構化私密 State／Memory 權限及公開 UI 投影；這不是嚴格角色資訊沙盒，也不是允許把秘密寫成世界公開事實。

## 保存與驗收

Full scope 才能修改原生 extensions；沿用 Session、lease、revision 權限，不由 Agent 升權。人類 Studio Bridge 才能 handoff 建立 Run；製卡工具沒有 RP 啟動權限。使用 `card_read` 讀回並讓作者檢視設定與來源。

離線 schema／scripted model 只證明結構與資料路徑，不證明任意自然語言設定歸屬、知情判斷與敘事品質。新付費生成／Embedding 需另行授權。1.0.0 的 FAIL 報告、gate 與證據保留，新版另有驗收；不以新規格回填舊判定。


## W29：故事時鐘、七日日曆與角色論壇

新保存的劇本預設開啟七日日曆和角色論壇。若劇本需要其中一項關閉，請在 worldRoutineDefinition 明確設為 false。這不啟用路人氣氛主文，也不改寫已有演出。

每個新 Run 的 `run.storyClock` 是唯一目前故事時間。未設定時是相對故事第 1 日、日期精度，不是電腦日期或假定零時。作者可在保存卡的 `data.extensions.scean.storyTimeDefinition` 提供 schemaVersion=1、calendar、hoursPerDay、minutesPerHour、periods、initial；支援 relative 及 fixed-month（月長、日長、年號、週長、D1 anchor）。日界固定於自訂日內分鐘 0；不執行卡片曆法腳本。

`initial` 的 precision 是 day、period 或 minute，分別提供 dayOrdinal、dayOrdinal+periodId、dayOrdinal+minuteOfDay。時段保留範圍。錯誤設定會拒絕開局，不能當作缺省。作者也可提供固定的少量 `publicEvents`：id、label、start/end={dayOrdinal,minuteOfDay}、選用公開 facts/resources/locations 等值條件及 requiredForScene。此外可在新卡明確設定 worldRoutineDefinition 啟用公共七日規劃及角色論壇；精確欄位與路人補文策略見 references/world-routine.md。日記只有資料、手動背景工作與授權讀取接口，沒有自動頻率。

State 的 `world.time.current` 是 Host 唯讀投影，不能放入 InitialState 或由一般 Patch 寫入。需要動態前端讀取時，可在 Blueprint 宣告 world/time/current、type=json、visibility=public、readOnly=true、authority=story_clock_projection；作者不能取消其唯讀權限。其他時間資料須明確標為 temporalKind=duration/deadline/timer；倒數與期限不構成另一個目前時間。

預設舞台以已提交的故事時間開場，依 Writer 凍結的正文與適用規則，由 PostStat 提出時間、事件及 State 結算，Host 驗證再提交。只有明確選用舊式演出前時間裁定的 Runtime 才提供 resolve_turn_time；以實際工具清單和該模式的契約為準。正文、狀態、時鐘、事件及每日論壇待辦一起提交；待辦不是已生成貼文。


新建原生劇本準備、發布或交接前，依參考文件 character-workspace.md 操作：保留完整名冊人物設定與獨立的玩家介紹，使用 cardstudio_scean_character_cognition 讀取工作卡、以目前 revision 保存完整種子集合、再讀回核對。新版工作卡明確啟用 performanceVersion:1，選填「我是誰」、角色已知的初始人際與世界認知、持續意圖及必要經歷；不要求填空或創造秘密。需限制原始真相直接存取時，以獨立區塊設定允讀職位，不得重複寫入開放來源。這不保證幕後自然語言交接不會轉述；角色知情與正式揭露仍依演出決定。此資料不需啟用架構師，隨固定舞台快照保存，不附入普通酒館 PNG／JSON。既有卡或匯入卡不自動升級公開範圍，不把舊私人 entries 推定成新版當前認知。

## 開演檢查（readiness）

- 完成或修改一部作品後、請作者按「檢查作品」或發布之前，先呼叫 `cardstudio_scean_readiness` 讀取開演檢查。這是與創作頁、發布共用的同一份確定性契約。
- 對 `nextAgentSteps` 中的每一項，直接用列出的既有工具補齊（開場、角色名冊 `card_bind_scean_character`、角色初始認知 `cardstudio_scean_character_cognition`），保存後再讀一次檢查，直到 `ready` 為 true。這些是系統契約，不要把它們丟給作者手動處理。
- 為了早期試玩，不必等正式作品審閱。已保存的草稿不表示能試玩、發布或正式開團。看 `workflow` 的階段結果；`ready` 僅表示沒有已知缺口，獨立附屬來源等可在準備時才驗證。正式開團仍核對已發布劇本的版本與來源。
- 只有真正的創作選擇（例如作者沒交代的角色身分、結局走向，或決定哪個論壇媒介符合設定／不需要論壇）才問作者；問的時候說明選項，不要只回報錯誤代碼。
- 補齊並保存後，自己呼叫 `cardstudio_scean_stage_prepare` 準備這個確切版本，接著用 `cardstudio_scean_work_review`（begin → read 全部頁面 → complete）完成語意審閱。審閱需要修改時，先修、保存，再重新 prepare 與審閱，不要等作者手動檢查。
- 審閱通過後，用一句白話告訴作者：作品已準備好，按「準備開演」即可保存劇本並開演。不要對作者提 revision、名冊、初始認知、Preset、審閱目標等工程詞彙。
- 作者說「準備開演」或類似的話時，依序做完：開演檢查 → 補齊 → 保存 → `cardstudio_scean_stage_prepare` → 審閱。只有真正的創作選擇才停下來問作者。
- 你不能發布或開演；那是作者的明確操作。
