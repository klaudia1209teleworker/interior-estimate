# 室內估價工期（interior-estimate）

本機網頁 App：上傳平面圖 → 本機自動底稿 → 人工微調 → 面積（m²／坪）→ 施工／預算／收款／單一專案甘特。

資料存於瀏覽器 **IndexedDB**；**不**使用雲端辨識或雲端託管。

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

瀏覽器開啟 [http://localhost:3000](http://localhost:3000)（或你指定的 port，本機驗證曾用 3010）。

## 快速體驗

1. 首頁「新建專案」
2. 右側上傳 `public/sample-floorplan.pdf`（或任意平面圖）；PDF 可選頁
3. 填寫並確認「圖面基本資料」（紙幅、方向、繪圖比例如 1:50）
4. 畫內牆／外牆／地板，或按「本機自動底稿」後人工確認；必要時用「比例尺」兩點覆寫校正
5. 面積彙總於右側
6. 「施工」→「預算」→「收款」→「甘特」

## 規格

權威規格見 [`.cursor/product.md`](.cursor/product.md)、[`.cursor/mvp.md`](.cursor/mvp.md)、[`.cursor/architecture.md`](.cursor/architecture.md)。

## 技術

Next.js（App Router）+ TypeScript + Tailwind + Dexie + pdfjs-dist（本機 worker）。
