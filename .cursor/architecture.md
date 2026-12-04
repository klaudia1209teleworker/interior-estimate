# 架構草案

最後更新：2026-12-04（Asia/Taipei；牆綁定空間＋牆面積）

## 圖面三步流程

| 步驟 | 產出 | 觸發 | 實作 |
|------|------|------|------|
| 1 辨識區 | 紫 `kind=recognition` | 「更新並重新辨識圖面」／工具列「圖面辨識」 | `runLocalAutoDraft`（只回 floors，walls=[]） |
| 2 空間 | 綠 `kind=group` | 「從辨識區產生」或「＋空間」逐點繪 | `spacesFromRecognition`／Canvas `floor` 工具 |
| 3 牆面 | 單一牆種＋`spaceId` | 「依空間建牆」或「＋牆線」 | `wallsFromSpaceBoundaries`＋`mergeWallsFromSpaces` |

- 步驟1 **不**改綠框、**不**改牆。
- 步驟3：**沒有空間就不建牆**；建牆寫入 `WallSegment.spaceId`。
- 手動「＋牆線」可歸屬目前選取空間，或於列表改 `spaceId`。

## 牆 ↔ 空間關係

| 動作 | 草稿牆（`draft`＋`spaceId`） | 已確認牆（`!draft`） |
|------|------------------------------|---------------------|
| 依空間建牆（重建） | 有 `spaceId` 的草稿被新邊界牆取代 | **保留**（含原 spaceId） |
| 刪除空間 | **刪除**同 spaceId 草稿 | **保留牆**，清除 `spaceId`（改未歸屬） |
| 改空間邊界 | 再跑「依空間建牆」重產該空間草稿邊 | 已確認牆不自動重貼邊界 |

- 選空間／選牆：聯動高亮（`selectedFloorId`／`spaceId`）。
- 相鄰空間共用邊去重時保留先寫入者之 `spaceId`。

## 面積計算

- **地板**：鎖定綠框多邊形面積；與牆無關。
- **牆長／牆面積**：確認牆線長度×牆高；全案加總＋`spaceWallGroups` 依空間分組。
- 開口／門洞標記為後續工作。

## 內容標註

| 種類 | 資料 | 顯示 | 面積 |
|------|------|------|------|
| 內容牆 | `WallSegment`＋可選 `spaceId` | 單色／聯動高亮 | 長×高 |
| 紫辨識區 | `kind=recognition` | 紫 | 不計地板 |
| 綠框空間 | `kind=group` | 綠 | 鎖定後多邊形計地板 |

## Canvas／UI

- 功能列僅「選取」；右側三步進度＋FAB
- Space＋拖曳平移；persist meta 不得 revoke 底圖 object URL
- 鍵盤 Delete／Backspace 刪選取空間／牆：**僅在非輸入焦點**；右側名稱／數值清空只改欄位，須按「刪」才刪除

## 技術棧

Next.js App Router + React 19 + Tailwind 4 + Dexie + pdfjs-dist。

## 安全

專案資料與辨識皆本機；不上傳圖面。
