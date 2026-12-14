# Director 原生續接（私有安裝候選）

預設為 JSON，原本的模型供應商和各團選擇不會變動。要啟用，於該 DSH 隔離／日用 Profile 既有的使用者 override，在 **local-scean-host** 的 config 合併（不要新增重複 id）：

```yaml
- id: local-scean-host
  config:
    directorContinuation: native
```

重新載入 SCEAN Host 或重啟該 Profile，等 runtime-status.json 的 phase 為 ready。不要在生成中重新載入。切回時改為 json 或移除此欄。這一版只有已驗證的 DeepSeek 官方直連 deepseek / deepseek-flash、使用 thinking 的路由可以進原生；不是 OpenCode Go 或 OpenRouter 同名模型的替代入口。沒有確認端點來源是官方的自訂 deepseek 註冊不應啟用。對其他路由，即使是 native 也未變動；保持 JSON。此設定不代替在設定中心挑選模型，不會新建 API 金鑰或授權。

中斷後由既有「繼續／恢復」流程走公開 checkpoint（若有且驗證仍有效）；它不是跨回合恢復隱藏推理。已成功工具由既有 checkpoint 重用，不額外派送。來源不再一致時不可續用舊內容。

安裝前備份程式包與設定，實際已提交的歷史不需要做格式遷移。若需回退整個程式包，在沒有工作進行時，按原 DSH 安裝流程回復留存的前一個包；不要把新進度覆蓋為舊存檔。