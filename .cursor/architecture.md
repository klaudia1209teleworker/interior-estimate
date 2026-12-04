# 架構草案

最後更新：2026-12-04（Asia/Taipei；三步流程）

## 圖面三步流程

| 步驟 | 產出 | 觸發 | 實作 |
|------|------|------|------|
| 1 辨識區 | 紫 `kind=recognition` | 「更新並重新辨識圖面」／工具列「圖面辨識」 | `runLocalAutoDraft`（只回 floors，walls=[]） |
| 2 空間 | 綠 `kind=group` | 「從辨識區產生」或「＋空間」逐點繪 | `spacesFromRecognition`／Canvas `floor` 工具 |
| 3 牆面 | 單一牆種 `WallSegment` | 「依空間建牆」或「＋牆線」 | `wallsFromSpaceBoundaries`＋`mergeWallsFromSpaces` |

- 步驟1 **不**改綠框、**不**改牆（舊專案牆／空間原樣保留）。
- 步驟3：**沒有空間就不建牆**（`wallsFromSpaceBoundaries` 回空；不產生無對應空間的牆）。手動「＋牆線」可保留。
- 步驟3 合併時：`generated` 為空則不改牆；有產出時保留 `!draft` 與對齊輔助線，以新草稿取代舊草稿牆。
- 紫框鎖定後，步驟1 重跑只保留鎖定紫框。

## 內容標註 vs 對齊輔助線 vs 地板

| 種類 | 資料 | 顯示 | 面積 |
|------|------|------|------|
| 內容牆 | `WallSegment` | 單色 | 牆面積（確認後） |
| 紫辨識區 | `kind=recognition` | 紫 | 不計地板 |
| 綠框空間 | `kind=group`，N≥3 | 綠 | **鎖定後依多邊形計地板**（與牆脫鉤） |
| 對齊輔助線 | `alignGuide` | 僅對齊微調 | 不计 |

## Canvas 互動

- **功能列**：僅「選取」
- **圖層開關**：紫／綠／單色牆
- **右側「底圖／面積」**：三步進度＋動作鈕
- **FAB**：＋牆線、＋空間（手動備援）
- Space＋拖曳平移；persist meta 不得 revoke 底圖 object URL

## 技術棧

Next.js App Router + React 19 + Tailwind 4 + Dexie + pdfjs-dist；本機啟發式。

## 面積計算

- **地板**：`computeLockedRegionFloorAreas` 只加總鎖定綠框 `polygonAreaPx2(points)`；不依牆線閉合。
- **牆長／牆面積**：只加總現有（確認）牆線；刪門洞牆段只影響牆、不影響地板。
- 開口／門洞標記為後續工作。

## 安全

專案資料與辨識皆本機；不上傳圖面。
