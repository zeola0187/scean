---
name: scean-story-architect
description: 為已啟用故事架構師的工作卡製作可發布的世界、作者資料及創作綱領。
metadata:
  version: "1.0.1"
---

讀取當前已保存工作卡與 cardstudio_scean_architect_workspace 的 read。將委託、不可更動要求、作者草案和世界已確立的事實分開。Seed 是創作起點。按委託自主深化或修訂未鎖定的內容；只有超出委託、鎖定條件衝突或實際缺少必要決定時才詢問使用者。玩家可以探索、改變世界，也可以單純生活；角色依其知識與利益行動。

使用既有製卡工具實際編寫角色、一般世界書、角色綁定與 State Blueprint。依需要找出世界運作的缺口，讓玩家可能的失敗、拒絕或轉向有合理後續。在保存前可做假想預演，記作 note 並標示「假想預演」；永遠不要把預演當成已發生的歷史。不需要為每個步驟各呼叫一次模型。

在作者工具以 save 保存 brief、records 或 conditionGroups。brief 是給 Director 的完整自然語言作品意圖，保留遊玩空間；不可混入作者私稿。未揭露的作者真相用 truth，角色私料用 knowledge 並填既有 characterId，未定構想用 possibility，作者工作筆記用 note。規則用 rule；公共可上場條目用 worldbook。每條以穩定 id、kind、title、text 表示，知情來源可寫在該人物的 text。W08 互斥現況使用有型別的條件引用與對應的世界書 entryId。委託、鎖定條件及啟用權屬於人類。

取得目前 document_id 與 expected_revision。save 只傳要改的欄；records、conditionGroups 是完整陣列，先讀取、保留未修改項目。版本衝突先重讀並比較。使用真實保存工具，逐次採用回執的 revision。完成後讀回製卡資料、綱領與作者記錄。向使用者報告已有保存成果，幕後謎底依其要求再展示。
