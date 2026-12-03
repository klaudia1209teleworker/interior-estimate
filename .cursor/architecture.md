# 架構草案

最後更新：2026-12-03（Asia/Taipei；控制列圖層開關）

## 圖面辨識原則（CAD 還原）

- 輸入：CAD 匯出之點陣／PDF。
- 輸出：可編輯草稿——**紫色閉合區域**、**牆線**、**綠色區域群組**。
- **兩圖層（Kay）**：
  1. **圖層 A — 區域**：長結構線找**閉合環** → 少而大的紫辨識區（`findClosedRegions`，最多約 3；拒碎）
  2. **圖層 B — 牆面**：**用區域邊建立牆**（`wallsFromRegions`），再補區內夠長的隔間牆
- **紫框**（`kind = recognition`）＝辨識區域；鎖定後限定後續辨識。
- **綠框**（`kind = group`）＝區域群組（非辨識區）；閉合牆線自動、拒碎；可命名；鎖定後計地板。
- 實作：`src/lib/auto-draft.ts`（`HEURISTIC.closed*`）＋`src/lib/area.ts`（閉合環／綠框同步）。
- 牆語意：`exterior`＝主牆（紅）、`interior`＝一般牆（藍）。

## 內容標註 vs 對齊輔助線 vs 地板

| 種類 | 資料 | 顯示 | 面積 |
|------|------|------|------|
| 內容牆 | `WallSegment` | 恆顯示 | 牆面積（確認後） |
| 紫辨識區 | `kind=recognition` | 紫 | 不計地板 |
| 綠框群組 | `kind=group` | 綠 | 鎖定＋牆線閉合才計 |
| 對齊輔助線 | `alignGuide` | 僅對齊微調 | 不计 |

## Canvas 互動

- **控制列圖層開關**（可獨立顯示／隱藏）：
  1. 圖片識別區（紫）
  2. 空間（綠）
  3. 牆面（紅／藍）
- 新增線條：右側底部懸浮；Space＋拖曳平移；`h-dvh`。

## 技術棧

Next.js App Router + React 19 + Tailwind 4 + Dexie + pdfjs-dist；本機啟發式。

## 安全

專案資料與辨識皆本機；不上傳圖面。
