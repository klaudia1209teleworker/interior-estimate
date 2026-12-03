# 架構草案

最後更新：2026-12-03（Asia/Taipei；先大切區再辨牆／少碎綠框）

## 圖面辨識原則（CAD 還原）

- 輸入：CAD 匯出之點陣／PDF。
- 輸出：可編輯草稿——牆折線、**紫色辨識區**、**綠色區域群組**。
- **流程（Kay）**：**先切固定大區域（紫）→ 再辨牆線**；禁止先細切碎區。
  1. 長結構線＋大叢集容差 → 少而大的紫辨識區（`findCoarseRegions`，最多約 4）
  2. 細牆線掃描／合併 → 只保留落在大區域內的牆段
  3. 綠框：閉合牆線端點叢集找環；**拒碎小環**（相對包圍盒面積門檻＋上限）
- **紫框**（`kind = recognition`）＝圖片辨識區域；鎖定後才作為後續辨識範圍。
- **綠框**（`kind = group`）＝區域群組（非辨識區）；可命名；鎖定後才計地板。
- 實作：`src/lib/auto-draft.ts`（`HEURISTIC.coarse*`）＋`src/lib/area.ts`（閉合環／同步）。
- 牆語意：`exterior`＝主牆（紅）、`interior`＝一般牆（藍）。

## 內容標註 vs 對齊輔助線 vs 地板

| 種類 | 資料 | 顯示 | 面積 |
|------|------|------|------|
| 內容牆 | `WallSegment`（無 `alignGuide`） | 恆顯示 | 牆面積（確認後） |
| 紫辨識區 | `FloorPolygon` kind=recognition | 紫 | 不計地板；鎖定→後續辨識範圍 |
| 綠框群組 | `FloorPolygon` kind=group | 綠 | **鎖定後**＋牆線閉合才計地板 |
| 對齊輔助線 | `alignGuide === true` | 僅對齊微調 | 不计 |

- 綠框同步：`persistAnnotation` → `syncRegionGroupsFromWalls`。

## Canvas 互動

- 選取命中：**牆線 → 框控點 → 填色**；已鎖定框不參與命中。
- **新增線條**：右側欄**底部懸浮**「＋主牆／＋一般牆」。
- Space＋拖曳平移；左圖 absolute＋ResizeObserver；`h-dvh`。

## 多頁 PDF

- 標註綁基準頁；右側「圖面基本資料」；`lengthDecimalPlaces` 2｜3。

## 技術棧

Next.js App Router + React 19 + Tailwind 4 + Dexie + pdfjs-dist；本機啟發式；無 Vision API。

## 安全

專案資料與辨識皆本機；不上傳圖面。
