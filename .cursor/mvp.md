# MVP 功能與驗收

最後更新：2026-03-29（Asia/Taipei）

## 驗收目標

可在本機瀏覽器完成：**上傳平面圖 →（可選）自動底稿 → 人工微調 → 面積 → 施工項目 → 預算／收款 → 單一專案甘特**。資料存於 IndexedDB。

## 功能清單與狀態

| ID | 功能 | 狀態 | 說明 |
|----|------|------|------|
| M1 | 專案建立／列表／開啟 | ✅ 本回合 | IndexedDB 本機 |
| M2 | 上傳 PDF／圖片 | ✅ 本回合 | PDF 選頁預覽 |
| M3 | 底圖顯示與縮放平移 | ✅ 本回合 | Canvas |
| M4 | 比例尺設定 | ✅ 本回合 | 兩點＋實際長度（公尺） |
| M5 | 牆段標註（內牆／外牆） | ✅ 本回合 | 折線編輯 |
| M6 | 地板區域標註 | ✅ 本回合 | 多邊形 |
| M7 | 本機自動底稿（啟發式） | ✅ 本回合起步 | 僅本機 ImageData；需人工確認 |
| M8 | 面積彙總（m²／坪）與覆寫 | ✅ 本回合 | 內牆／外牆／地板 |
| M9 | 施工項目 CRUD＋面積連動 | 🟡 骨架 | 資料模型＋簡易 UI；下回合加深 |
| M10 | 預算表 | 🟡 骨架 | 由施工項目彙總 |
| M11 | 應收／已收／未收＋收款紀錄 | 🟡 骨架 | 簡易列表 |
| M12 | 單一專案甘特 | 🟡 骨架 | 簡易時程列 |
| M13 | 繁中 UI | ✅ 本回合 | — |
| M14 | 本機 `npm run dev` 可跑 | ✅ 本回合 | 路徑見 README |

圖例：✅ 已完成｜🟡 骨架／部分｜⬜ 未做

## 驗收步驟（本回合至少）

1. `cd ~/Projects/interior-estimate && npm run dev`（port 衝突時加 `-- --port 3010`）
2. 建立專案 → 上傳 `public/sample-floorplan.pdf` 或任意圖檔
3. 選頁（若 PDF）→ 設定比例尺 → 畫牆／地板（或跑自動底稿後微調）
4. 面積面板顯示 m²／坪
5. 施工／預算／收款／甘特頁可開啟並寫入基本資料

### 本回合驗證紀錄（2026-03-29 Asia/Taipei）

- `npm run lint`：通過
- `npm run build`：通過
- `npm run dev -- --port 3010`：首頁可開（本機 3000 已被其他服務占用）
- Repo：https://github.com/klaudia1209teleworker/interior-estimate （private）
- PR：https://github.com/klaudia1209teleworker/interior-estimate/pull/1

## 非目標（本回合）

- 雲端辨識、雲端託管、publish-app
- 高精度 CAD 級自動牆偵測
- 多專案交錯甘特
