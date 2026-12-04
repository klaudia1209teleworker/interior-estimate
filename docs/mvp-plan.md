# MVP 實作計畫（待確認）

最後更新：2026-12-04（Asia/Taipei）

規格依據：`.cursor/product.md`、`.cursor/mvp.md`、`.cursor/architecture.md`

## 目標成果

可在瀏覽器完成：**上傳範例平面圖 → 手動標註 → 面積 → 施工項目 → 預算／收款 → 單一專案甘特圖**。

## 進度（2026/11/30–2026/12/04 Asia/Taipei）

- P0–P3 與後續圖面三步／空間牆群組等，實作於本機 `~/Projects/interior-estimate`
- 進行中 PR：https://github.com/klaudia1209teleworker/interior-estimate/pull/4
- 待你本機試用與決定是否合併

## 已確認

1. GitHub：新建 `klaudia1209teleworker/interior-estimate`
2. 技術棧：Next.js + TypeScript
3. 資料：MVP 瀏覽器本機保存
4. 平面圖：自動底稿＋人工微調
5. **執行環境：本機開發與執行**；App 不上雲託管；程式碼可 push GitHub 備份
6. **本機路徑**：`~/Projects/interior-estimate`（Kay’s Mac mini）
7. **自動底稿**：本機啟發式「圖面辨識」；不導入雲端 Vision

依 `.cursor` 規格在本機實作，並把變更回寫 `.cursor`。
