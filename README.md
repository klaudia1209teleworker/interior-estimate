# 室內估價工期（interior-estimate）

本機網頁 App：上傳 CAD 平面圖（點陣／PDF）→ 圖面基本資料 → **圖面辨識**（紫識別區＋單一牆線）→ **＋空間**手繪綠框 → 面積（m²／坪）→ 施工／預算／收款／單一專案甘特。

資料存於瀏覽器 **IndexedDB**；App **不上雲託管**；圖面辨識**不上傳**、無需 API key。牆面單一色；空間以「＋空間」手動新增。

## 本機路徑

```text
~/Projects/interior-estimate
```

## 啟動

```bash
cd ~/Projects/interior-estimate
npm install
npm run dev
# 若 3000 已被占用：npm run dev -- --port 3010
```

瀏覽器開啟 [http://localhost:3000](http://localhost:3000)（或你指定的 port）。

## 快速體驗

1. 首頁「新建專案」
2. 右側上傳 `public/sample-floorplan.pdf`（或任意平面圖）；PDF 可選頁
3. 填寫並確認「圖面基本資料」（紙幅、方向、繪圖比例如 1:50）→ **自動觸發圖面辨識**
4. 結果為紫區＋牆線草稿（不自動綠框）；用右側「＋牆線」「＋空間」於圖心新增再拖調；空間命名鎖定後計地板
5. 功能列僅「選取」；比例在「圖面基本資料」
6. 確認草稿後，面積彙總於右側 →「施工」→「預算」→「收款」→「甘特」

## 規格

權威規格見 [`.cursor/product.md`](.cursor/product.md)、[`.cursor/mvp.md`](.cursor/mvp.md)、[`.cursor/architecture.md`](.cursor/architecture.md)。

## 技術

Next.js（App Router）+ TypeScript + Tailwind + Dexie + pdfjs-dist（本機 worker）+ 本機圖面辨識（啟發式）。
