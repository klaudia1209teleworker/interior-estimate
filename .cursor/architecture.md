# 架構草案

最後更新：2026-12-03（Asia/Taipei；圖面辨識本機化＋綠框互動＋全站淺色）

## UI 規範（全站淺色）

- **強制淺色**：`globals.css` `color-scheme: light only`；`html`／`body`／頁面 `main` 淺底 `#e8edf2`、深字 `#0f172a`。
- **面板／工具列／資訊列**：白底或淺灰底＋深字；選中／主操作可用 teal 實心＋白字。
- **禁止**：難讀深色頁、深底黑字、低對比灰底灰字；避免紫白／奶油 terracotta 預設風。
- **縮放**：僅工具列＋／－／重設；停用滾輪縮放視圖（對齊模式下滾輪改縮放底圖對齊）。

## Canvas 互動備註（AnnotationCanvas）

- 平移：`pointerdown`（tool=pan／中鍵／Alt）寫入 `panStart`；`pointermove` **先快取**再算位移。
- **選取／綠框**：工具「選取」可點綠框（地板多邊形）；拖移整框；選取後顯示角點與邊中點，可拉尺寸；Delete 可刪。
- **選取／牆長**：點擊牆段；畫完牆可提示輸入實際長度（m）；右側「牆段長度」列表可覆寫。
- **工具列**：白底深字高對比；「圖面辨識」為強調鈕（sky 淺底深字）；選中工具為 teal 實心。

## 多頁 PDF 共用標註

- 標註座標綁**基準頁**（預設第 1 頁，可自選）的 `coordWidth`／`coordHeight`；換頁只換底圖與 `pageAlignments`，**不重畫、不清標註**。
- 預設各頁**同尺寸原點對齊**（offset 0、scale 1）；可「微調對齊」拖曳／滾輪後「鎖定對齊」。
- 可選疊加其他頁半透明底圖（`overlayPages`＋記憶體 `PageImageCache`）。
- MVP：**全專案一份** `drawingMeta`／手動比例尺；不做每頁覆寫（若日後需要須警告面積混用風險）。

## 技術棧（已確認）

| 層 | 選擇 | 備註 |
|----|------|------|
| 框架 | Next.js App Router + TypeScript | 本機 `npm run dev`；未啟用 Cache Components（本機 IndexedDB SPA） |
| UI | React 19 + Tailwind CSS 4 | 工具型繁中 UI；**全站淺色高對比** |
| 持久化 | Dexie（IndexedDB） | 全部本機；無後端 DB |
| PDF | pdfjs-dist | 瀏覽器本機渲染頁面為 canvas／PNG |
| 圖面辨識 | 本機啟發式（`runLocalAutoDraft`） | UI 名「圖面辨識」；參數見 `HEURISTIC`；**無雲端 Vision** |
| 託管 | 無（本機執行） | 可 push GitHub 備份；不 publish-app |

## 本機路徑與 Repo

- 目錄：`~/Projects/interior-estimate`
- GitHub：`klaudia1209teleworker/interior-estimate`

## 目錄結構（摘要）

```
.cursor/           # 權威產品／MVP／架構規格
src/
  app/             # App Router 頁面（無 Vision API）
  components/      # UI（編輯器、圖面資料、施工等；無 ApiKeySettings）
  lib/             # 型別、DB、drawing-meta、page-align、面積、work、PDF、auto-draft
  hooks/           # 專案狀態 hook
public/            # 靜態資源（含 sample-floorplan.pdf）
```

## 資料模型（IndexedDB）

- `projects`：專案 meta（名稱、客戶、開工日、`workItems`／`payments`／`schedule` 嵌套）
- `floorPlans`：底圖 blob／目前頁／`drawingMeta`（紙幅＋比例）／可選手動 `scale`／`basePage`＋`coordWidth`/`coordHeight`／`overlayPages`／`pageAlignments`
- `annotations`：牆段（含可選 `lengthOverrideM`）、地板多邊形、覆寫面積（綁 `floorPlanId`，與頁碼無關）

### 比例換算（`src/lib/drawing-meta.ts`＋`page-align.ts`＋`area.ts`）

1. **圖面基本資料（必填）**：ISO 紙幅（或自訂 mm）× 方向 × 繪圖比例 `1:N`  
   - 紙面寬高（mm）× N → 實際寬高（m）  
   - m/px 以**基準頁座標系**（`coordWidth`/`coordHeight`）換算
2. **手動兩點比例尺（覆寫）**：若 `floorPlan.scale` 存在且有效，面積換算**優先**採用；可清除以回到紙幅比例
3. 未完成 `drawingMeta` 前：鎖住標註工具與圖面辨識（僅可平移預覽）

施工／預算／甘特計算集中於 `src/lib/work.ts`。

面積公式：

- 牆：每段**確認長度**（`lengthOverrideM` 或比例推算折線長）× 牆高 → m²，再依內／外牆加總；面積彙總列仍可整類覆寫
- 地板：多邊形面積（像素→公尺²）
- 坪 = m² ÷ 3.305785

## 圖面辨識原則

1. **觸發**：確認圖面基本資料後自動執行；工具列「圖面辨識」可重跑。
2. **演算法**：本機 Canvas ImageData → 降採樣 → Sobel → 正交線擷取／合併 → 牆段草稿＋軸對齊房間綠框（`HEURISTIC` 可調參數）；找不到房間時以牆線緊包圍盒回退。
3. **產出**：牆段／區域綠框為「草稿」狀態，須人工確認後才納入正式計算；長度依圖面比例推算，可覆寫。
4. **人工補齊**：未識別線段以「外牆／內牆」補畫並可覆寫長度；區域以「地板」補畫或拖／拉綠框。

## 環境變數

無需 `OPENAI_*`。本機辨識不依賴外部 API。

## 安全／隱私

- 專案資料與 IndexedDB 不離開本機。
- 圖面辨識不上傳影像；無帳號系統；無雲端託管儲存。
