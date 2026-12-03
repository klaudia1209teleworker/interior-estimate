# MVP 功能與驗收

最後更新：2026-12-01（Asia/Taipei）

## 驗收目標

可在本機瀏覽器完成：**上傳平面圖 → 圖面基本資料 → Vision 導入（或本機啟發式回退）→ 人工微調 → 面積 → 施工項目 → 預算／收款 → 單一專案甘特**。資料存於 IndexedDB。

## 功能清單與狀態

| ID | 功能 | 狀態 | 說明 |
|----|------|------|------|
| M1 | 專案建立／列表／開啟 | ✅ | IndexedDB 本機 |
| M2 | 上傳 PDF／圖片 | ✅ | PDF 多頁：換頁共用標註、可疊加、基準頁＋鎖定對齊 |
| M2b | 圖面基本資料（紙幅＋比例） | ✅ | 標註／自動導入前必填；全專案一份；用紙幅換算實際尺寸 |
| M3 | 底圖顯示與縮放平移 | ✅ | Canvas；縮放僅工具列＋／－／重設（停用滾輪視圖） |
| M4 | 比例尺設定 | ✅ | 紙幅＋比例為主；手動兩點為覆寫／校正 |
| M5 | 牆段標註（內牆／外牆） | ✅ | 折線＋選取；每段長度比例推算／可覆寫（需先完成 M2b） |
| M6 | 地板區域標註 | ✅ | 多邊形（需先完成 M2b） |
| M7a | 雲端 Vision 自動導入 | ✅ | 確認 M2b 後自動／按鈕；OpenAI GPT-4o；結果可編輯草稿；**優先使用者 UI key** |
| M7b | 本機啟發式回退 | ✅ | 缺 key／API 失敗時回退（**品質較弱**）；亦可手動「本機啟發式」 |
| M7c | 使用者自備 API key | ✅ | App UI 輸入／儲存／清除；localStorage；繁中資安提示 |
| M8 | 面積彙總（m²／坪）與覆寫 | ✅ | 牆用各段確認長度×高加總；內牆／外牆／地板可整類覆寫 |
| M9 | 施工項目 CRUD＋面積連動 | ✅ | 單價／工期／面積類型或固定數量 |
| M10 | 預算表 | ✅ | 數量／單價／小計／工期彙總 |
| M11 | 應收／已收／未收＋收款紀錄 | ✅ | 進度條、溢收提示 |
| M12 | 單一專案甘特 | ✅ | 開工日、偏移、總工期／完工日 |
| M13 | 繁中 UI | ✅ | 含缺 key／Vision 失敗提示 |
| M14 | 本機 `npm run dev` 可跑 | ✅ | 路徑見 README |

圖例：✅ 已完成｜🟡 骨架／部分｜⬜ 未做

## 驗收步驟

1. `cd ~/Projects/interior-estimate && npm run dev`（port 衝突時加 `-- --port 3010`）
2. 首頁「OpenAI API key」輸入並「儲存於本機」（僅 localStorage）；或（代開發）於 `.env.local` 設定 `OPENAI_API_KEY`
3. 建立專案 → 上傳平面圖／選頁
4. 填寫並確認「圖面基本資料」（紙幅、方向、繪圖比例）→ 應自動觸發 Vision 導入（無 key 時回退本機啟發式並顯示繁中提示）
5. 人工微調牆／地板；劃完或選取牆段於「牆段長度」核對／覆寫實際長度（m）；必要時用「比例尺」兩點校正；多頁可換底圖／疊加／鎖定對齊；確認草稿後計入面積
6. 施工 → 預算 → 收款 → 甘特

### 驗證紀錄

- 標註／面積、M9–M12：見先前紀錄；PR #1
- 圖面基本資料：`npm run lint`／`build` 通過；追加 PR #1
- 雲端 Vision 導入：確認後自動／按鈕觸發；缺 key 回退啟發式；規格與 README 已更新；追加 PR #1
- 使用者自備 API key：UI 輸入／儲存／清除；Vision 優先 localStorage → `.env.local`；啟發式為品質較弱備援；`.cursor`／README 已回寫；追加 PR #1
- **Canvas 平移 panStart null（本回合，Asia/Taipei）**：`AnnotationCanvas` `onPointerMove` 在 `setView` updater 前快取 `panStart`（避免 pointerup 清空後讀 `ox`／`oy`）；`npm run lint` 通過；追加 PR #1
- **淺色主題（本回合，Asia/Taipei）**：全域 tokens／`globals.css` 改淺色冷灰底＋白面板＋深字高對比；各頁面／面板 Tailwind 自深色 slate 改淺色；Canvas 底與標註描邊加深；避免紫白／奶油 terracotta；`npm run lint`／`build`；追加 PR #1
- **工具列對比＋縮放（本回合，Asia/Taipei）**：工具列鈕統一淺底深字（含本機啟發式／重新載入）；圖面資訊列白底深字；停用滾輪縮放改＋／－／重設（畫布中心錨點）；`npm run lint`／`build`；追加 PR #1
- **牆段長度＋多頁共用（本回合，Asia/Taipei）**：每段 `lengthOverrideM`／比例推算；選取＋列表可編；面積用確認長度；多頁基準座標系／疊加／鎖定對齊；全專案一份 drawingMeta；`npm run lint`／`build`；追加 PR #1

## 非目標（MVP）

- 雲端託管／publish-app
- 高精度 CAD 級自動牆偵測（Vision 僅草稿；啟發式品質較弱）
- 多專案交錯甘特
