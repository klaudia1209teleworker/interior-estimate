# 架構草案

最後更新：2026-12-03（Asia/Taipei；紫識別區＋細顆粒牆線啟發式）

## 圖面辨識原則（CAD 還原）

- 輸入：CAD 匯出之點陣／PDF。
- 輸出：可編輯草稿——牆折線（長度可覆寫）、**紫色識別區域**（`FloorPolygon`）。
- **方向**：還原牆線與房間／區域；識別區宜大、貼牆；**禁止**以碎小網格當最終區域。
- 實作：`src/lib/auto-draft.ts` 的 `HEURISTIC`＋`runLocalAutoDraft`；UI「圖面辨識」。
- **牆線顆粒度**（對照 `public/sample-floorplan.pdf`）：提高 `maxSide`、縮短最短線、`scanStep=1`、`runGapTol` 銜接斷點、提高 `maxWalls`；目標少漏線、更細牆段。識別區仍受 `maxFloors`／面積門檻約束，勿碎格。
- 牆語意：`exterior`＝主牆（紅）、`interior`＝一般牆（藍）。
- 識別區顏色：**紫**（未鎖定／草稿）；鎖定後深紫沉底。

## 內容標註 vs 對齊輔助線 vs 地板

| 種類 | 資料 | 顯示 | 面積 |
|------|------|------|------|
| 內容牆 | `WallSegment`（無 `alignGuide`） | 恆顯示 | 牆面積（確認後） |
| 識別區 | `FloorPolygon`（紫框） | 恆顯示 | **框本身不計地板**；僅分組容器 |
| 鎖定區地板 | 區內牆線閉合多邊形 | 面積彙總明細 | **鎖定後**才計；未閉合＝0 |
| 對齊輔助線 | `WallSegment.alignGuide === true` | 僅對齊微調且未疊加他頁 | 不计 |

- 對齊模式可「畫對齊輔助線」；鎖定對齊或開始疊加他頁 → `stripAlignGuides` 清除。
- 疊加他頁：右側「疊加顯示其他頁」為**下拉選一頁**（MVP 單選，`overlayPages`）；**保留**基準座標系內容牆線；**移除／隱藏**輔助線。
- 地板計算：`computeLockedRegionFloorAreas`／`closedPolygonFromWalls`（`src/lib/area.ts`）。

## Canvas 互動

- 選取命中順序：**牆線（大容差）→ 識別區控點 → 填色**；**已鎖定識別區不參與命中**。
- 牆：拖整段／拉端點；雙擊改長度；主牆／一般牆**拖曳或點兩下新增**；右側亦可「新增主牆／一般牆」於圖心再拖定位。
- 右側「牆段長度」：**＋新增**；可切換紅／藍；圖上選取與右側同步。
- 平移：**Space＋滑鼠拖曳**；工具列無獨立平移鈕；中鍵亦可。
- 識別區（紫）：可拖／拉角邊；選取後框上「鎖定」；`locked` 後沉底不可再選（不擋牆線）；鎖定後才用於後續辨識與地板分組。
- 縮放僅工具列＋／－／重設；停用滾輪視圖（對齊模式滾輪縮底圖）。
- 工作區 layout：`h-dvh`＋左圖／右側欄 `overflow` 隔離；左圖 **`absolute inset-0`**＋ResizeObserver。
- 全站淺色：`color-scheme: light only`。

## 多頁 PDF

- 標註綁基準頁；換頁只換底圖與 `pageAlignments`。
- 右側分頁「**圖面基本資料**」：Upload＋紙幅／比例＋設定值；`DrawingMeta.lengthDecimalPlaces`（2｜3，預設 2）。
- MVP 全案一份 `drawingMeta`（每頁覆寫未實作）。

## 技術棧

Next.js App Router + React 19 + Tailwind 4 + Dexie + pdfjs-dist；本機啟發式；無 Vision API。

## 目錄摘要

```
.cursor/  product / mvp / architecture
src/components/  AnnotationCanvas、AreaSummaryPanel、…
src/lib/         auto-draft、area（閉合地板／stripAlignGuides）、types
```

## 安全

專案資料與辨識皆本機；不上傳圖面。
