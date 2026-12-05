# SCEAN 舞台 2.0.1

這是以 SCEAN 2.0 為基礎的正式版。Suite 同時包含遊玩的舞台 Runtime，以及整理、編輯與發布作品的 Card Studio。

## 本版變更

- 完整劇本可匯出為單檔 PNG 或 JSON，再匯入素材庫、繼續編輯或從頭開演。劇本資產不包含原演出的正文、記憶或進行中狀態。
- Card Studio「開演」第二個按鈕會複製「請審閱這份作品」。
- 打包時校驗寫作 Skill 的實際檔案，避免換行格式變動阻擋開演。

- 舞台新版設定中心可查看 Agent 的生效值，逐項設定或恢復繼承全域／演出預設。
- 新演出的章節整理預設會保存並在建立時套用，不回寫既有演出。

## 安裝

在獨立的 DSH Profile 安裝正式 Release 隨附的 Suite 套件，下載後先核對 SHA-256。只需安裝 Suite，不必再裝子套件。相容 DSH 0.2.2-rc.1 或 0.2.2-rc.5。

套件不包含模型憑證、正式設定或私人演出資料。

## 原始碼與授權

- [正式版與對應原始碼](https://github.com/zeola0187/scean/releases/tag/v2.0.1)
- [可攜式劇本說明](docs/PORTABLE-SCRIPTS.zh-TW.md)
- [AGPL-3.0-only](LICENSE)、[授權範圍](LICENSE-SCOPE.md)與[第三方聲明](THIRD-PARTY-NOTICES.md)隨套件附上。
