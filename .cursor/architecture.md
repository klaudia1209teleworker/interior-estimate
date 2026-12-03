# 架構草案

最後更新：2026-12-03（Asia/Taipei；CAD 還原辨識＋內容／輔助線）

## 圖面辨識原則（CAD 還原）

- 輸入：CAD 匯出之點陣／PDF。
- 輸出：可編輯草稿——牆折線（長度可覆寫）、區域綠框（多邊形）。
- **方向**：還原牆線與房間／區域；綠框宜大、貼牆；**禁止**以碎小網格當最終區域。
- 實作：`src/lib/auto-draft.ts` 的 `HEURISTIC`＋`runLocalAutoDraft`；UI「圖面辨識」。
- 牆語意：`exterior`＝主牆（紅）、`interior`＝一般牆（藍）。

## 內容標註 vs 對齊輔助線

| 種類 | 資料 | 顯示 | 面積 |
|------|------|------|------|
| 內容牆／綠框 | `WallSegment`（無 `alignGuide`）／`FloorPolygon` | 恆顯示 | 計入（確認後） |
| 對齊輔助線 | `WallSegment.alignGuide === true` | 僅對齊微調且未疊加他頁 | 不计 |

- 對齊模式可「畫對齊輔助線」；鎖定對齊或開始疊加他頁 → `stripAlignGuides` 清除。
- 疊加他頁：右側「疊加顯示其他頁」為**下拉選一頁**（MVP 單選，`overlayPages`）；**保留**基準座標系內容牆線；**移除／隱藏**輔助線。

## Canvas 互動

- 選取命中順序：**牆線（大容差）→ 綠框控點 → 綠框填色**（避免大綠框邊控點吃掉牆）；**已鎖定綠框不參與命中**。
- 牆：拖整段／拉端點；雙擊改長度；主牆／一般牆**拖曳或點兩下新增**；右側亦可「新增主牆／一般牆」於圖心再拖定位。長度預設比例推算，覆寫用選取雙擊／右側。
- 右側「牆段長度」：**＋新增**主牆／一般牆；可切換類型；圖上選取與右側同步並捲到該項。
- 平移：**Space＋滑鼠拖曳**（按住臨時平移，放開恢復原工具）；工具列無獨立平移鈕；中鍵亦可。
- 綠框：可拖／拉角邊；選取後框線上有「鎖定」鈕；`FloorPolygon.locked` 後沉底繪製、不可再選（不擋牆線命中／畫線），後續圖面辨識僅在鎖定區內還原牆線。
- 縮放僅工具列＋／－／重設；停用滾輪視圖（對齊模式滾輪縮底圖）。
- 工作區 layout：`h-dvh`＋左圖／右側欄 `overflow` 隔離；**僅右側 `overflow-y-auto`**；左圖 **`absolute inset-0`**＋ResizeObserver，避免 canvas hit 區塌掉。
- 全站淺色：`color-scheme: light only`。

## 多頁 PDF

- 標註綁基準頁；換頁只換底圖與 `pageAlignments`。
- 右側分頁「**圖面基本資料**」：Upload＋紙幅／比例＋設定值；`DrawingMeta.lengthDecimalPlaces`（2｜3，預設 2）寫入 meta，套用牆長標籤／列表／面積顯示。
- MVP 全案一份 `drawingMeta`（每頁覆寫未實作）。

## 技術棧

Next.js App Router + React 19 + Tailwind 4 + Dexie + pdfjs-dist；本機啟發式；無 Vision API。

## 目錄摘要

```
.cursor/  product / mvp / architecture
src/components/  AnnotationCanvas、PageLayersPanel、…
src/lib/         auto-draft、area（stripAlignGuides）、types（alignGuide）
```

## 安全

專案資料與辨識皆本機；不上傳圖面。
