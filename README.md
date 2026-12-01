# 室內估價工期（interior-estimate）

本機網頁 App：上傳平面圖 → 圖面基本資料 → **雲端 Vision 自動導入**（失敗回退本機啟發式）→ 人工微調 → 面積（m²／坪）→ 施工／預算／收款／單一專案甘特。

資料存於瀏覽器 **IndexedDB**；App **不上雲託管**。Vision 僅在自動導入時經本機 API 轉送縮圖。

## 本機路徑

```text
~/Projects/interior-estimate
```

## 啟動

```bash
cd ~/Projects/interior-estimate
npm install
cp .env.example .env.local   # 首次：填入 OPENAI_API_KEY
npm run dev
# 若 3000 已被占用：npm run dev -- --port 3010
```

瀏覽器開啟 [http://localhost:3000](http://localhost:3000)（或你指定的 port）。

### Vision API key（本機）

1. 複製 `.env.example` 為 `.env.local`（已在 `.gitignore`，勿提交）
2. 設定 `OPENAI_API_KEY=sk-...`（OpenAI GPT-4o；亦可設相容端點的 `OPENAI_BASE_URL`／`OPENAI_MODEL`）
3. **重啟** `npm run dev` 後生效
4. 未設定 key 時：確認圖面資料後會自動回退「本機啟發式」，並顯示繁中提示

## 快速體驗

1. 首頁「新建專案」
2. 右側上傳 `public/sample-floorplan.pdf`（或任意平面圖）；PDF 可選頁
3. 填寫並確認「圖面基本資料」（紙幅、方向、繪圖比例如 1:50）→ **自動觸發 Vision 導入**
4. 結果為可編輯草稿；可用「Vision 導入」重跑，或「本機啟發式」強制不上傳；必要時用「比例尺」兩點覆寫校正
5. 確認草稿後，面積彙總於右側
6. 「施工」→「預算」→「收款」→「甘特」

## 規格

權威規格見 [`.cursor/product.md`](.cursor/product.md)、[`.cursor/mvp.md`](.cursor/mvp.md)、[`.cursor/architecture.md`](.cursor/architecture.md)。

## 技術

Next.js（App Router）+ TypeScript + Tailwind + Dexie + pdfjs-dist（本機 worker）+ OpenAI Vision（可選）。
