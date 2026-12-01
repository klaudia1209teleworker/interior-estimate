# 架構草案

最後更新：2026-03-29（Asia/Taipei）

## 技術棧（已確認）

| 層 | 選擇 | 備註 |
|----|------|------|
| 框架 | Next.js App Router + TypeScript | 本機 `npm run dev`；未啟用 Cache Components（本機 IndexedDB SPA） |
| UI | React 19 + Tailwind CSS 4 | 工具型繁中 UI |
| 持久化 | Dexie（IndexedDB） | 全部本機；無後端 DB |
| PDF | pdfjs-dist | 瀏覽器本機渲染頁面為 canvas／PNG |
| 自動底稿 | 本機 Canvas ImageData 啟發式 | **禁止**雲端 Vision／辨識 API |
| 託管 | 無（本機執行） | 可 push GitHub 備份；不 publish-app |

## 本機路徑與 Repo

- 目錄：`~/Projects/interior-estimate`
- GitHub：`klaudia1209teleworker/interior-estimate`

## 目錄結構（摘要）

```
.cursor/           # 權威產品／MVP／架構規格
src/
  app/             # App Router 頁面
  components/      # UI（編輯器、施工／預算／收款／甘特面板）
  lib/             # 型別、DB、面積、work 計算、PDF、自動底稿
  hooks/           # 專案狀態 hook
public/            # 靜態資源（含 sample-floorplan.pdf）
```

## 資料模型（IndexedDB）

- `projects`：專案 meta（名稱、客戶、開工日、`workItems`／`payments`／`schedule` 嵌套）
- `floorPlans`：底圖 blob／頁碼／比例尺
- `annotations`：牆段、地板多邊形、覆寫面積

施工／預算／甘特計算集中於 `src/lib/work.ts`：

- 數量：`quantityOverride` 優先，否則依 `areaLink` 取面積彙總；`areaLink: "none"` 為固定數量
- 應收＝各項 數量×單價；已收＝收款加總；未收＝應收−已收
- 甘特：`startDate`＋`startOffsetDays`；總工期＝各項結束偏移的最大值（允許重疊）

面積公式：

- 牆：折線長度（公尺）× 預設高度（公尺）→ m²；可覆寫
- 地板：多邊形面積（像素→公尺²）
- 坪 = m² ÷ 3.305785

## 自動底稿原則

1. 僅在瀏覽器對目前底圖像素做邊緣／直線啟發式。
2. 產出的牆段／地板為「草稿」狀態，須人工確認後才納入正式計算。
3. 不得呼叫任何雲端辨識或上傳平面圖至外部服務。

## 安全／隱私

- 平面圖與專案資料不離開使用者裝置（除使用者自行 git push 原始碼；樣本 PDF 僅作測試素材）。
- 無帳號系統；無伺服器端儲存。
