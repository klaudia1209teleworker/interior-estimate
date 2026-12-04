# 室內估價工期（interior-estimate）

本機網頁 App：上傳 CAD 平面圖 → 圖面資料 → **三步**（①紫識別區 ②空間 ③牆面）→ 面積（m²／坪）→ 施工／預算／收款／甘特。

資料存於瀏覽器 **IndexedDB**；App **不上雲託管**；圖面辨識**不上傳**、無需 API key。辨識只產紫框；空間／牆分步建立。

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
3. 填寫並確認「圖面資料」→ **步驟1** 只產紫識別區
4. 「底圖／面積」：步驟2「從辨識產空間」或「＋空間」；步驟3「依空間建牆」或「＋牆線」
5. 功能列僅「選取」；鎖定空間後面積有地板 →「施工」→「預算」→「收款」→「甘特」

## 規格

權威規格見 [`.cursor/product.md`](.cursor/product.md)、[`.cursor/mvp.md`](.cursor/mvp.md)、[`.cursor/architecture.md`](.cursor/architecture.md)。

## 技術

Next.js（App Router）+ TypeScript + Tailwind + Dexie + pdfjs-dist（本機 worker）+ 本機圖面辨識（啟發式）。
