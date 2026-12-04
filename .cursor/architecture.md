# 架構草案

最後更新：2026-12-04（Asia/Taipei；任意多邊形空間）

## 圖面辨識原則（CAD 還原）

- 輸入：CAD 匯出之點陣／PDF。
- 輸出：可編輯草稿——**紫色識別區**、**單一牆線**；綠框空間改手動任意多邊形。
- **辨識流程（Kay 2026-12-04）**：
  1. **紫識別區**：長結構線粗切少而大的軸對齊框（`findRecognitionRegions`）
  2. **牆線**：細掃正交線合併為單一牆種（資料相容寫 `kind=interior`）
  3. **不寫綠框**：停用 persist 時 `syncRegionGroupsFromWalls` 自動同步
- **紫框**（`kind = recognition`）＝辨識區域；鎖定後限定後續辨識。
- **綠框**（`kind = group`）＝空間；「＋空間」進入 `floor` 工具逐點繪製；`points[]` 任意 ≥3 頂點（舊四點資料相容）；可命名；鎖定後計地板。
- 空間編輯：`insertPolygonVertex`／`removePolygonVertex`；邊中點加點、Alt＋點或 Delete 刪點、拖頂點。
- 實作：`src/lib/auto-draft.ts`＋`src/lib/area.ts`＋`AnnotationCanvas`。
- 牆語意：UI 單一牆色；`exterior`／`interior` 僅相容舊資料，顯示同色。

## 內容標註 vs 對齊輔助線 vs 地板

| 種類 | 資料 | 顯示 | 面積 |
|------|------|------|------|
| 內容牆 | `WallSegment` | 單色 | 牆面積（確認後） |
| 紫辨識區 | `kind=recognition` | 紫 | 不計地板 |
| 綠框空間 | `kind=group`，N≥3 頂點 | 綠 | 鎖定＋牆線閉合才計 |
| 對齊輔助線 | `alignGuide` | 僅對齊微調 | 不计 |

## Canvas 互動

- **功能列**：僅「選取」
- **控制列圖層開關**：紫識別區／空間／牆面（單色）
- **右側 FAB**：＋牆線（圖心）；＋空間（逐點繪多邊形）
- 空間閉合：點回起點／Enter／雙擊；Esc 取消
- 比例相關：右側「圖面資料」（persist meta 不得 revoke 底圖 object URL）
- Space＋拖曳平移；`h-dvh`

## 技術棧

Next.js App Router + React 19 + Tailwind 4 + Dexie + pdfjs-dist；本機啟發式。

## 安全

專案資料與辨識皆本機；不上傳圖面。
