# SCEAN 舞台 2.0.0

舞台（Stage）是 DeepSeek Harness（DSH）的角色扮演外掛。Suite 同時包含舞台 Runtime 和 Card Studio。Card Studio 用於整理、製作與發布劇本；舞台用於開團與遊玩。

## 安裝

1. Windows x64 請從 [DeepSeek 官方網站](https://www.deepseek.com/harness/) 安裝 DSH。本版驗收目標是官方 [Windows stable 頻道](https://download.deepseek.com/dsh-desk/feeds/win-x64/stable.yml) 的 **0.2.2-rc.5**。這個版本在 GitHub 仍標為預發布；較新的 alpha 不在本版驗收範圍。
2. 在 DSH 的「插件」頁選擇安裝，貼入 https://github.com/zeola0187/scean 並啟用 Suite。若要固定研究版本，請使用 [v2.0.0 Release](https://github.com/zeola0187/scean/releases/tag/v2.0.0) 的 Suite 安裝包與 SHA-256。只需裝 Suite，不必另裝兩個子套件。
3. 在 DSH 設定自己的模型供應商與憑證。Suite 不含模型帳號或 API Key。用「創作入口」進入 Card Studio，或用「舞臺」進入舞台。

模型請求由你設定的供應商處理、可能計費。公開檔案不包含正式服設定、存檔或私人劇本。新版本的角色認知資料需由新版劇本建立；不提供舊團遷移工具，請在獨立 Profile 驗證後再決定是否切換。

### 結構化輸出

原版 DSH 可使用 Prompt Only。JSON Mode、Schema Mode 需要支援輸出控制的 DSH SDK 及相容模型端點；安裝 Suite 不會替換 DSH SDK。不支援的路線不會靜默降級，請保持原設定或選回 Prompt Only。Writer 不會自動切換模式。

## 版本與授權

- [v2.0.0 發布說明](docs/RELEASE-2.0.0.zh-TW.md)
- [完整對應原始碼](https://github.com/zeola0187/scean/tree/v2.0.0)
- [AGPL-3.0-only](LICENSE)、[適用範圍](LICENSE-SCOPE.md)及[第三方聲明](THIRD-PARTY-NOTICES.md)隨套件附上。
