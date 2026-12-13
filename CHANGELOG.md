## 2.0.3 更新

- Writer 純正文、角色同批並行、預覽與正式正文交接。
- 必送世界書檢查、獨立台詞上色、製卡發布檢查及效能收據。
- 不包含 2.1 WorkPlan 或 Antigravity Lab。

## 2.0.2

- 新增每團獨立的寫作方法，預設關閉；內建敘事節拍寫作法 v1，可另存自訂方法。
- 文風、Writer 模型與寫作方法獨立；原請求重試保留既有選擇。
- 第一版適用單一 Writer。

# Unreleased

## 1.9.0 (2026-12-03)

- Redesigned player and Studio flows, mobile reading and input fixes, and bounded PostStat recovery.
- See the Traditional Chinese release notes in docs/RELEASE-1.9.0.zh-TW.md.


- Give chapter boundary analysis and chapter summary writing independent 16,000-token output budgets in the shipped Stage profiles. The source-text threshold remains a separate setting.
- Allow up to 180 seconds per chapter summary generation call; keep the 60-second analysis deadline. Story generation and existing saves are unchanged.

# 1.7.1-local.stagev2.1.dsh022.3 舞台續跑

[續跑方式與相容範圍](docs/RELEASE-STAGE-RESUME.zh-TW.md)

# 1.7.0-local.stagev2.1.dsh022.3

- 正式整合新版舞台 Stage v2（驗收標籤 `stage-v2-accepted`）：書頁式閱讀、三入口首次使用與範例故事、「這一步要花多久」時間選擇、回顧（章節、搜尋、原文段落）、「與此同時」世界消息、玩家筆記與匯出匯入、進階工坊、手機手勢與例外恢復。
- 舞台自行持有 Card Studio 租約，修正「作品已經變更」。
- 存檔沿用 v13；新增附屬資料 `feed-cursor.json`、`player-notes.json`。舊演出不提供遷移。
- 以 `main` 作為 GitHub 首頁網址安裝來源；目標 DSH 0.2.2-rc.3。詳見 docs/RELEASE-STAGE-V2.zh-TW.md。

# 1.6.4-local.w29.2d.rc3.1 (source candidate)

- Card Studio declares structured tool arguments and rejects malformed patch inputs before writing.
- Lease lifecycle diagnostics distinguish page acquisition, release, expiry and addon disposal without recording card contents. Existing reconnect never replays writes.
- Source candidate only: no production deployment, model-provider validation or published release is claimed.

# 1.6.3-local.w29.2d.rc3.1

正文後 PostStat 世界結算、減輕 Director／Writer 輸出、有界正文保留續算；完整前置時間修補。保存 v13／sidecar v2。詳見 docs/RELEASE-POSTSTAT.zh-TW.md。

# 1.6.0 — 2026-10-24

- Card Studio 固定對話工作卡、完整 Preset 獨立保存與版本衝突保護；檢查後保存固定劇本，選擇或另開演出。
- 還原創作入口／工作台與書架分組；章節摘要統一到原文向後分頁；保留舊演出來源相容。
- 桌面與手機頂部可收合、輸入區自適應、三個操作在右側；收合左右欄釋放正文寬度。
- 三頁共用可保存的 SCEAN 底色；原生對話只顯示創作入口與舞臺，其他工作區和插件維持獨立。
- 限制與實測範圍見 docs/RELEASE-1.6.0.zh-TW.md。未進行新正式安裝或付費模型驗收。

## 開發候選：章節與上下文整合（未發布）

## 1.5.0 — 書架與 Card Studio 純讀閱覽補充

- 新增本輪協作公開紀錄與本人固定 Snapshot 完整世界書閱覽。
- 動態面板保存後可在聊天回合尾按需預覽，固定當次 Revision。
- 保留既有 Agent 公私投影、正文／State／Memory 提交與模型階段；未加入 Research Logging Mode。


- 單一持久開關接通自動命名摘要及 Director／Writer 3＋8 章節上下文，避免重複注入已摘要原文。
- 約 16k token 章界、軟性近期緩衝、有界超長場景歸檔及明確失敗原文保留。
- 保留世界書、State、私密投影、模型路由及原子提交；不含 post_stat 階段恢復。

# Changelog

## 1.5.0 main player experience — 2026-10-21

- Keep successful notifications briefly, preserve manual reading positions, and recover committed-body reads independently from generation.
- Add optional five-direction ideas, public Snapshot worldbook reading and valid chapter recap navigation.
- Preview and explicitly apply a saved working-card presentation to an eligible existing story, using separate durable presentation revisions without changing story data.
- Make the saved per-story automatic chapter-summary preference authoritative, default it ON only for new stories, and separate optional recall services from summary generation.
- Summarize oversized existing chapters through bounded UTF-8/context-aware batches and one final merge; retain source identities, usage, cancellation, failure and idempotent publication.
- Preserve Single Writer, privacy, final-body hashes and atomic State/Memory transactions. No post-stat recovery, worldbook hot reload, paid acceptance calls or production RP data changes. See [player guide](docs/PLAYER-EXPERIENCE-20261021.zh-TW.md).

## 1.5.0 main fixes — 2026-10-20

- Recover the first Stage-to-Studio diagnosis handoff and same-Session reopening when no complete editor view was cached. Keep drafts and source identities separate from display recovery.
- Keep explicit diagnosis consent, status and revocation responsive while the working card loads. Pending consent blocks duplicate presses; denied requests remain visible and retryable.
- Retain read-only Snapshot diagnosis when the selected source is missing, with the existing scope, consent and revision controls unchanged.
- Add synthetic UI/RPC, touch, keyboard, delayed-response, denial and recovery regressions. The installed fixes were checked on existing Sessions and confirmed usable by the user; physical Safari and model-semantic acceptance are not claimed. Existing fixture and primary-machine baseline failures remain visible.
- Keep package version 1.5.0 and existing tags; no new GitHub Release. See [repair notes](docs/W02-REPAIRS-20261020.zh-TW.md).

## 1.5.0 — 2026-10-19

- Card Studio editor A: clearer selected working card, saved state and primary edit/play actions, with technical identity details in expandable areas.
- Stage-to-Studio diagnosis bound to an exact Run, immutable Snapshot, source revision and separate current edit target.
- Bounded Agent diagnostic reads with explicit scopes and revocation, distinct missing/failed/denied evidence and protected private context. Diagnosis and repair consent stay in the same controlled Session without fixed elapsed-time expiry; legacy timed grants are never silently upgraded.
- Natural discussion followed by fresh explicit human consent; existing edit tools preserve constraints and check expectedRevision before saving.
- New-version play uses the existing opening flow with durable receipt recovery; old Runs and Snapshots remain unchanged.
- Actual-model synthetic full-loop acceptance and offline exception tests completed. Source-missing cases remain read-only; complete historical working-copy recovery, old-Run migration and Hot Reload are not included. Physical phone and Safari validation remain outstanding.

Earlier 1.4.x releases and their published tags remain unchanged.
