# 架構草案

最後更新：2026-12-01（Asia/Taipei；牆段長度＋多頁共用標註）

## Canvas 互動備註（AnnotationCanvas）

- 平移：`pointerdown`（tool=pan／中鍵／Alt）寫入 `panStart` ref（含當下 `offsetX`／`offsetY`）；`pointermove` **先快取** `panStart.current` 再算位移，避免 `setView` updater 延遲時 ref 已被 `pointerup` 清空而讀到 null。
- **縮放**：**停用**滑鼠滾輪／觸控板縮放視圖（`wheel` `preventDefault`，避免飄移）；改由工具列 **＋／－／重設**（`AnnotationCanvasHandle`）以**畫布中心**為錨點調整 `zoom`＋`offset`。重設還原載入時適配視圖。對齊微調模式下滾輪改縮放**底圖對齊**。
- **選取／牆長**：工具「選取」點擊牆段；畫完牆會提示輸入實際長度（m）；圖上標示確認長度；右側「牆段長度」列表可覆寫／改回推算／改牆高。
- **工具列對比**：標註工具列置於白底列；工具鈕與次要／outline（本機啟發式、重新載入、＋－重設）皆為**白底／淺底＋深字**高對比；選中為 teal 實心。圖面資訊列與提示為**白底／淺底深字**。

## 多頁 PDF 共用標註

- 標註座標綁**基準頁**（預設第 1 頁，可自選）的 `coordWidth`／`coordHeight`；換頁只換底圖與 `pageAlignments`，**不重畫、不清標註**。
- 預設各頁**同尺寸原點對齊**（offset 0、scale 1）；可「微調對齊」拖曳／滾輪後「鎖定對齊」。
- 可選疊加其他頁半透明底圖（`overlayPages`＋記憶體 `PageImageCache`）。
- MVP：**全專案一份** `drawingMeta`／手動比例尺；不做每頁覆寫（若日後需要須警告面積混用風險）。

## 技術棧（已確認）

| 層 | 選擇 | 備註 |
|----|------|------|
| 框架 | Next.js App Router + TypeScript | 本機 `npm run dev`；未啟用 Cache Components（本機 IndexedDB SPA） |
| UI | React 19 + Tailwind CSS 4 | 工具型繁中 UI；**淺色主題**（冷灰底 `#e8edf2`、白面板、深字 `#0f172a`、teal 強調；避免紫白／奶油 terracotta） |
| 持久化 | Dexie（IndexedDB） | 全部本機；無後端 DB |
| PDF | pdfjs-dist | 瀏覽器本機渲染頁面為 canvas／PNG |
| 自動導入 | 雲端 Vision（OpenAI GPT-4o／相容）＋本機啟發式回退 | **優先使用者 localStorage key** → 其次 `.env.local`（代開發）；經 `POST /api/vision-draft`；啟發式為品質較弱備援 |
| 託管 | 無（本機執行） | 可 push GitHub 備份；不 publish-app |

## 本機路徑與 Repo

- 目錄：`~/Projects/interior-estimate`
- GitHub：`klaudia1209teleworker/interior-estimate`

## 目錄結構（摘要）

```
.cursor/           # 權威產品／MVP／架構規格
.env.example       # OPENAI_API_KEY 範本（可提交；僅代開發）
.env.local         # 本機金鑰備援（gitignore，勿提交）
src/
  app/             # App Router 頁面＋ api/vision-draft
  components/      # UI（含 ApiKeySettings、DrawingMetaPanel、編輯器、施工等）
  lib/             # 型別、DB、drawing-meta、page-align、page-images、面積、work、PDF、auto-draft、vision-draft、openai-api-key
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
3. 未完成 `drawingMeta` 前：鎖住標註工具與自動導入（僅可平移預覽）

施工／預算／甘特計算集中於 `src/lib/work.ts`。

面積公式：

- 牆：每段**確認長度**（`lengthOverrideM` 或比例推算折線長）× 牆高 → m²，再依內／外牆加總；面積彙總列仍可整類覆寫
- 地板：多邊形面積（像素→公尺²）
- 坪 = m² ÷ 3.305785

## 自動導入原則

1. **觸發**：確認圖面基本資料後自動執行；工具列「Vision 導入」可重跑；「本機啟發式」可強制不上傳。
2. **雲端 Vision**：瀏覽器將底圖縮成 JPEG data URL（最大邊約 1280），連同紙幅／比例與（若有）使用者 API key POST 至本機 `/api/vision-draft`；伺服端**優先 body.apiKey**，否則 `OPENAI_API_KEY`（可選 `OPENAI_MODEL`／`OPENAI_BASE_URL`）呼叫 Chat Completions＋`json_schema` 結構化輸出（相對座標 0–1 牆段／地板多邊形／可讀尺寸），再換算為像素座標草稿。
3. **回退**：缺 key、網路／上游錯誤、解析失敗 → 本機 Canvas ImageData 啟發式（`runLocalAutoDraft`，**品質較弱**），並以繁中提示說明原因。
4. 產出的牆段／地板為「草稿」狀態，須人工確認後才納入正式計算。

## API key 來源（優先序）

1. **最終使用者自備**：App UI（首頁完整設定／專案頁頂部精簡列）輸入 → `localStorage`（`interior-estimate:openai-api-key`）→ 請求時帶入 `apiKey`；可儲存／更換／清除。繁中提示用途與資安（僅存本機瀏覽器，不上 git）。
2. **代開發備援**：`.env.local` 的 `OPENAI_API_KEY`（gitignore）。
3. 兩者皆無 → `MISSING_API_KEY` → 回退本機啟發式。

## 環境變數

| 變數 | 必填 | 說明 |
|------|------|------|
| `OPENAI_API_KEY` | 否（代開發備援） | 僅寫入 `.env.local`；正式路徑為使用者 UI key |
| `OPENAI_MODEL` | 否 | 預設 `gpt-4o` |
| `OPENAI_BASE_URL` | 否 | 預設 `https://api.openai.com/v1`；可接相容代理 |

## 安全／隱私

- 專案資料與 IndexedDB 不離開本機。
- Vision 導入時，**縮圖**會經本機 API 送至設定的 Vision 供應商；勿在未同意時使用。
- 使用者 API key 僅存瀏覽器 localStorage；請求期間經本機 API 轉送上游，**不寫入伺服器磁碟、不上 git**；無帳號系統；無雲端託管儲存。
