# 角色塑造與初始認知工作區

一個穩定 Character ID 對應 Snapshot 中一份固定角色設定，Run State.characters[id]，以及依該 Run／knowers 有權取得的 Memory。初始背景不偽造為已發生的回合 Memory。

1. 讀完整來源。單角色卡可由 /data/description 整理背景；多角色由明確條目、其他角色專屬字串欄位整理。不要由卡名猜測 main。
2. 選擇穩定 ID、name、description；保留背景、性格、身份、關係、行為與必要私人設定，可用既有 relationships、identity、publicDescription。description 是演出基線，不用仰賴 Runtime 恰好檢索該角色的世界書。
3. `card_bind_scean_character` 參數是 document_id、expected_revision、character（上述角色物件）、sources。單卡 sources=[{kind:"card_field",path:"/data/description"}]；世界書 sources=[{kind:"worldbook_entry",entryId:10}]。entryId 使用讀回條目中的原始 id/uid（數字或字串），不是 Studio 的 "id:10" 包裝字串。同一條目混有多人時，只整理目標角色內容進 description；同一條目可分別被多人引用，不會自動注入原文。
4. 工具以新 revision upsert 該 ID，保存 sourceBindings={schemaVersion:1,characterId,descriptionHash,sources:[{kind,path或entryId,sha256}]}。hash 為 UTF-8 字串 SHA-256。世界書用精確 ID 選取，不靠陣列索引；拒絕缺失／重複 ID。card_field 只接受明確字串 JSON Pointer，不接受整個容器或 roster 自我引用。來源 hash 追蹤全文，descriptionHash 綁定整理結果。
5. card_read 讀回 character 與 sourceBindings，向作者展示選擇、歸屬理由、未定事項。作者修正以相同工具、當前 revision 更新。來源／description 改動後須重新明確綁定；舊 hash 不會偷偷刷新。
6. 人類 Bridge 建立 Snapshot 時和 Core 建 Run 時都核對來源／description hash，過期即拒絕。source.card/worldbook 的 document ID、revision、hash 與 Snapshot hash 提供版本鏈。原有未帶 bindings 的明確 roster 仍相容；新版製卡交付必須有 bindings。

本工具首版選擇目前卡片內嵌世界書。外部世界書可透過既有 handoff 與純函式契約，須先保存來源並明確綁定；工具不跨文件猜測或自動拉入外部材料。若 handoff 選擇不同世界書，綁定對不上即拒絕。

## 工作卡資料與隔離

使用 cardstudio_scean_character_cognition：action=read 讀出種子與當前工作卡版本，再用 action=save、document_id、expected_revision、seeds 保存；保留本次未授權修改的角色和欄位，保存後讀回確認。種子外層 version=1；新版明確使用 performanceVersion=1。characters 內每個固定角色是 characterId、identity、selfDescription、entries，加上選填 currentCognition 或 isolatedBlocks：

- selfDescription 可以同時描述實際人格和本人怎樣理解自己；不需要第一人稱，不自動改變角色知情。開局未發生的成長不要補寫。
- currentCognition.social：key、label、text，可附 audience。人物對象用 actor:<名冊 ID>，組織可用 group:<穩定 ID>，未有正式識別者用 local:<工作區穩定 ID>。關係按本角的主觀看法儲存，不對稱。
- currentCognition.world：同樣用 key、label、text，可附 audience。用 topic:<主題 ID> 或 local:<工作區穩定 ID>；在自然語言保留「親歷、聽聞、猜測、未解」之別。
- currentCognition.intentions：一份可空的自然語言，可用 intentionsAudience 設定允讀席。沒有持續意圖時留空；不是任務或已採取行動。
- 新版當前認知未明示例外時可由 Director、Writer 和該席 Character Agent 幕後使用。上述 audience 可包含 director、writer、character（這個人物的席，不是所有 Character Agent）。舊 seed.entries 仍是角色私人經歷，不會因此對所有演出席開放；不能從舊印象自動生成人際現在值。
- isolatedBlocks 的每一項為 id、text、audience，用來隔離真正不可送給指定座位的原文。把真正機密從開放名冊、卡正文、世界書、開場或通用認知移出，不要另外留同份文字。授權只控制資訊讀取，不讓閱讀者可直接把它加到角色已知或玩家正文。

## 初始資料如何演出

名冊是作者寫的起點；角色工作區的有效修訂保存當前對自我、他人及世界的理解。後續實際改變不能用起點覆寫，也不是把自己不知道的真正動機「修好」。即時客觀位置和物件歸 State；角色曾經知道、曾相信什麼由歷史與 Recall 保存。只有正式故事中已發生且有來源的結果，才可由結章工作形成角色記憶或認知。Director 對諮詢採納、調整或拒絕；演員的建議本身不寫入 State 或記憶。

製卡只建立作者授權的起點，不代替運行中 Remember、Compaction 或正式提交。匯入原始普通酒館卡時不得宣稱它已帶有新版人物工作區，也不把舊私密資料默默改成共用。
