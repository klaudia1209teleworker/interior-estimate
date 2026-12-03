# 架構草案

最後更新：2026-12-03（Asia/Taipei；閉合牆端點叢集→綠框）

## 圖面辨識原則（CAD 還原）

- 輸入：CAD 匯出之點陣／PDF。
- 輸出：可編輯草稿——牆折線、**紫色辨識區**、**綠色區域群組**。
- **紫框**（`FloorPolygon.kind = recognition`）＝圖片辨識區域；宜大、貼牆；鎖定後才作為後續「圖面辨識」範圍。
- **綠框**（`kind = group`）＝區域群組；**不是**辨識區。依**閉合牆線**自動產生（`syncRegionGroupsFromWalls`），可命名；鎖定後才計地板。
- 閉合偵測：牆**端點距離叢集**（`ENDPOINT_JOIN_PX`，約 64px）再建圖找環——勿只靠格點 snap（近距端點落在相鄰格會漏接，房間視覺閉合卻無綠框）。
- 實作：`src/lib/auto-draft.ts`（紫＋牆）＋`src/lib/area.ts`（`closedPolygonsFromWalls`／綠框同步／地板）。
- 牆語意：`exterior`＝主牆（紅）、`interior`＝一般牆（藍）。

## 內容標註 vs 對齊輔助線 vs 地板

| 種類 | 資料 | 顯示 | 面積 |
|------|------|------|------|
| 內容牆 | `WallSegment`（無 `alignGuide`） | 恆顯示 | 牆面積（確認後） |
| 紫辨識區 | `FloorPolygon` kind=recognition | 紫 | 不計地板；鎖定→後續辨識範圍 |
| 綠框群組 | `FloorPolygon` kind=group | 綠 | **鎖定後**＋牆線閉合才計地板 |
| 對齊輔助線 | `alignGuide === true` | 僅對齊微調 | 不计 |

- 地板：`computeLockedRegionFloorAreas` 只認鎖定綠框。
- 綠框同步：牆變更時於 `persistAnnotation` 呼叫 `syncRegionGroupsFromWalls`（保留手動／鎖定／已命名）。

## Canvas 互動

- 選取命中：**牆線 → 框控點 → 填色**；已鎖定框不參與命中。
- 紫／綠皆可鎖定（沉底）；綠框可於右側「區域群組」命名。
- 工具「區域群組」＝手動綠框；Space＋拖曳平移。
- **新增線條**：右側欄**底部懸浮**「＋主牆／＋一般牆」（圖心產生後拖定位）；不放在牆段列表內。
- 工作區：`h-dvh`；左圖 absolute＋ResizeObserver。

## 多頁 PDF

- 標註綁基準頁；右側「圖面基本資料」；`lengthDecimalPlaces` 2｜3。

## 技術棧

Next.js App Router + React 19 + Tailwind 4 + Dexie + pdfjs-dist；本機啟發式；無 Vision API。

## 安全

專案資料與辨識皆本機；不上傳圖面。
