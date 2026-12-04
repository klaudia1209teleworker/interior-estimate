# 架構草案

最後更新：2026-12-04（Asia/Taipei；移除基準頁 UI）

## 圖面三步流程

| 步驟 | 產出 | 觸發 | 實作 |
|------|------|------|------|
| 1 辨識區 | 紫 `kind=recognition` | 「更新並重新辨識圖面」／工具列「圖面辨識」 | `runLocalAutoDraft`（房間尺度；可依綠框校準；walls=[]） |
| 2 空間 | 綠 `kind=group` | 「從辨識區產生」或「＋空間」逐點繪 | `runLocalSpacesFromRecognition`（區內切房間）／`spacesFromRecognition` 合併／Canvas `floor` |
| 3 牆面 | 單一牆種＋`spaceId` | 「依空間建牆」或「＋牆線」 | `wallsFromSpaceBoundaries`＋`mergeWallsFromSpaces` |

- 步驟1 **不**改綠框、**不**改牆；啟發式本機、不上傳。
- 已標綠框可作尺度對照（`referenceSpaces`）：壓過大誤區、減碎塊。
- 步驟3：**沒有空間就不建牆**；建牆寫入 `WallSegment.spaceId`；**對全部空間**建／補牆。
- 「依空間建牆」：端點吸附已鎖定／手動牆；共線重疊去重；保留鎖定牆與無 `spaceId` 手動牆；可依本機已調牆長校準容差。
- 手動「＋牆線」／「＋空間」流程不變。

## 牆 ↔ 空間關係

| 動作 | 未定案牆（草稿／未鎖） | 定案牆（`locked` 或舊 `!draft`） |
|------|------------------------|----------------------------------|
| 依空間建牆（重建） | 有 `spaceId` 者被新邊界牆取代 | **保留**（含原 spaceId） |
| 刪除空間 | **刪除**同 spaceId 未定案牆 | **保留牆**，清除 `spaceId`（改未歸屬） |
| 改空間邊界 | 再跑「依空間建牆」重產該空間草稿邊 | 定案牆不自動重貼邊界 |

- 選空間／選牆：聯動高亮（`selectedFloorId`／`spaceId`）。
- 相鄰空間共用邊去重時保留先寫入者之 `spaceId`。

## 鎖定語意（空間／牆對齊）

| | 空間（綠） | 牆 |
|--|-----------|-----|
| 鎖定後 | 計地板；不可改幾何 | 計牆面積；不可拖移／改端點 |
| UI | 右側鎖定（目前單向） | 右側可切鎖定／解除 |
| 確認草稿 | `draft→false` | `draft→false` **且** `locked→true` |
| 舊資料 | — | 無 `locked` 時以 `!draft` 視為定案並計面積 |

## 面積計算

- **地板**：鎖定綠框多邊形面積；與牆無關。
- **牆長／牆面積**：`wallCountsForArea`（鎖定牆；舊確認相容）×牆高；全案＋`spaceWallGroups`。
- 開口／門洞標記為後續工作。

## 施工項目用量

| 欄位 | 語意 |
|------|------|
| `areaLink` | `floor`／`interiorWall`（`exteriorWall` 相容＝牆）／`none` |
| `spaceId?` | 未設＝**全案**加總（舊行為）；有值＝該空間鎖定地板或該空間群組牆面積 |
| `quantityOverride?` | 有則固定數量，不連動面積 |

- UI：類型（地板／牆面／固定）＋綁定空間（全案或指定綠框）。
- 預算表來源文案顯示空間名；空間已刪或地板未鎖定 → 連動數量 0。

## 內容標註

| 種類 | 資料 | 顯示 | 面積 |
|------|------|------|------|
| 內容牆 | `WallSegment`＋可選 `spaceId`／`locked` | 單色／聯動；鎖定無端點 | 鎖定後長×高 |
| 紫辨識區 | `kind=recognition` | 紫 | 不計地板 |
| 綠框空間 | `kind=group` | 綠 | 鎖定後多邊形計地板 |

## Canvas／UI

- 功能列僅「選取」；右側三步進度＋FAB
- **平面圖／底圖頁**切換在上方功能列（檔名＋多頁 PDF 下拉）
- 多頁：上方功能列切底圖頁；空間／牆面標註**全案共用**（不以第幾頁當基準）
- 「底圖／面積」：底圖對齊僅「微調圖面」「鎖定對齊」；**已移除**基準頁 UI、疊加他頁、對齊輔助線、重設原點
- Space＋拖曳平移；persist meta 不得 revoke 底圖 object URL
- 鍵盤 Delete／Backspace 刪選取：**僅非輸入焦點**；鎖定牆／空間不刪（牆）
- 右側清空名稱／數值只改欄位，須按「刪」才刪除

## 技術棧

Next.js App Router + React 19 + Tailwind 4 + Dexie + pdfjs-dist。
- 開發：`next.config` 設 `allowedDevOrigins`（含 `127.0.0.1` 與區網 IPv4），避免非 `localhost` 開頁被擋 `/_next/hmr` 而白屏。
- 面積彙總：`computeAreaSummary` 於 hook 內 try/catch，計算拋錯不拖垮整頁；專案路由有 `error.tsx`。
- Canvas：`overlayImages` 須用穩定空陣列常數（勿 `= []` 預設），否則移除疊加後每次 render 觸發 effect→setState 無限迴圈，功能列／右側點不到；畫布層 z-0、工具列／右側 z-10+。

## 安全

專案資料與辨識皆本機；不上傳圖面。
