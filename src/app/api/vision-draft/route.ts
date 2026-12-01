import { NextResponse } from "next/server";
import type { DrawingMeta } from "@/lib/types";
import type { VisionDraftRaw } from "@/lib/vision-draft";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_MODEL = "gpt-4o";
const DEFAULT_BASE = "https://api.openai.com/v1";

interface RequestBody {
  imageDataUrl?: string;
  drawingMeta?: DrawingMeta;
  imageWidth?: number;
  imageHeight?: number;
  wallHeightM?: number;
  /** 使用者自備 key（瀏覽器 localStorage）；優先於 .env.local */
  apiKey?: string;
}

const FLOOR_PLAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["walls", "floors", "dimensions", "summary"],
  properties: {
    walls: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "x1", "y1", "x2", "y2", "label"],
        properties: {
          kind: { type: "string", enum: ["interior", "exterior"] },
          x1: { type: "number" },
          y1: { type: "number" },
          x2: { type: "number" },
          y2: { type: "number" },
          label: { type: "string" },
        },
      },
    },
    floors: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["points", "label"],
        properties: {
          points: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["x", "y"],
              properties: {
                x: { type: "number" },
                y: { type: "number" },
              },
            },
          },
          label: { type: "string" },
        },
      },
    },
    dimensions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["text", "x", "y", "valueM"],
        properties: {
          text: { type: "string" },
          x: { type: "number" },
          y: { type: "number" },
          valueM: { type: "number" },
        },
      },
    },
    summary: { type: "string" },
  },
} as const;

function describeMeta(meta: DrawingMeta): string {
  const orient = meta.orientation === "landscape" ? "橫式" : "直式";
  const paper =
    meta.paperSize === "custom"
      ? `自訂 ${meta.customWidthMm ?? "?"}×${meta.customHeightMm ?? "?"} mm`
      : meta.paperSize;
  return `${paper}（${orient}）、繪圖比例 1:${meta.scaleDenominator}`;
}

function isDataUrlImage(s: string): boolean {
  return /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(s);
}

export async function POST(request: Request) {
  let body: RequestBody;
  try {
    body = (await request.json()) as RequestBody;
  } catch {
    return NextResponse.json(
      { ok: false, code: "BAD_REQUEST", error: "請求格式錯誤" },
      { status: 400 },
    );
  }

  const {
    imageDataUrl,
    drawingMeta,
    imageWidth,
    imageHeight,
    wallHeightM = 2.8,
    apiKey: bodyApiKey,
  } = body;

  // 優先：使用者於 App UI 自備的 key；其次：開發用 .env.local
  const apiKey =
    (typeof bodyApiKey === "string" ? bodyApiKey.trim() : "") ||
    process.env.OPENAI_API_KEY?.trim() ||
    "";
  if (!apiKey) {
    return NextResponse.json(
      {
        ok: false,
        code: "MISSING_API_KEY",
        error:
          "尚未設定 OpenAI API key。請於 App 首頁或專案頁「OpenAI API key」輸入並儲存（僅存本機瀏覽器），或於開發環境設定 .env.local。",
      },
      { status: 503 },
    );
  }

  if (
    !imageDataUrl ||
    !isDataUrlImage(imageDataUrl) ||
    !drawingMeta ||
    !(drawingMeta.scaleDenominator > 0) ||
    !(imageWidth && imageWidth > 0) ||
    !(imageHeight && imageHeight > 0)
  ) {
    return NextResponse.json(
      {
        ok: false,
        code: "BAD_REQUEST",
        error: "缺少有效的圖面縮圖或紙幅／比例資料",
      },
      { status: 400 },
    );
  }

  // 粗略限制 payload（約 6MB base64）
  if (imageDataUrl.length > 6_000_000) {
    return NextResponse.json(
      {
        ok: false,
        code: "BAD_REQUEST",
        error: "圖面縮圖過大，請改用較小影像或本機啟發式",
      },
      { status: 413 },
    );
  }

  const baseUrl = (
    process.env.OPENAI_BASE_URL?.trim() || DEFAULT_BASE
  ).replace(/\/$/, "");
  const model = process.env.OPENAI_MODEL?.trim() || DEFAULT_MODEL;

  const system = [
    "你是室內裝修平面圖辨識助手。",
    "依上傳的平面圖影像與紙幅／繪圖比例，輸出牆段、地板多邊形與可讀尺寸標註。",
    "座標一律使用相對座標：x、y 介於 0–1（相對影像寬、高；左上為 0,0，右下為 1,1）。",
    "牆段以兩端點表示；外牆（exterior）為建物外框，內牆（interior）為隔間。",
    "地板為封閉多邊形（至少 3 點）。",
    "若圖上有可讀尺寸數字，填入 dimensions（text 為原文，valueM 為公尺近似值，無法換算則填 0）。",
    "不確定時仍輸出合理草稿，勿捏造與圖面無關的房間。",
    `預設牆高約 ${wallHeightM} m（僅供參考，不必輸出高度）。`,
  ].join("");

  const userText = [
    `圖面基本資料：${describeMeta(drawingMeta)}。`,
    `影像像素（縮圖）：${Math.round(imageWidth)}×${Math.round(imageHeight)}。`,
    "請辨識牆／地板／可讀尺寸，並以 JSON schema 回傳。",
  ].join("\n");

  let upstream: Response;
  try {
    upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        max_tokens: 4096,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "floor_plan_draft",
            strict: true,
            schema: FLOOR_PLAN_SCHEMA,
          },
        },
        messages: [
          { role: "system", content: system },
          {
            role: "user",
            content: [
              { type: "text", text: userText },
              {
                type: "image_url",
                image_url: { url: imageDataUrl, detail: "high" },
              },
            ],
          },
        ],
      }),
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        code: "UPSTREAM_ERROR",
        error: "無法連線 OpenAI／相容 Vision 端點",
      },
      { status: 502 },
    );
  }

  const upstreamText = await upstream.text();
  let upstreamJson: {
    error?: { message?: string };
    choices?: { message?: { content?: string } }[];
  } = {};
  try {
    upstreamJson = JSON.parse(upstreamText) as typeof upstreamJson;
  } catch {
    return NextResponse.json(
      {
        ok: false,
        code: "UPSTREAM_ERROR",
        error: `Vision 上游回應非 JSON（HTTP ${upstream.status}）`,
      },
      { status: 502 },
    );
  }

  if (!upstream.ok) {
    const msg =
      upstreamJson.error?.message ||
      `Vision 上游錯誤（HTTP ${upstream.status}）`;
    return NextResponse.json(
      { ok: false, code: "UPSTREAM_ERROR", error: msg },
      { status: 502 },
    );
  }

  const content = upstreamJson.choices?.[0]?.message?.content;
  if (!content) {
    return NextResponse.json(
      {
        ok: false,
        code: "PARSE_ERROR",
        error: "Vision 未回傳內容",
      },
      { status: 502 },
    );
  }

  let raw: VisionDraftRaw;
  try {
    raw = JSON.parse(content) as VisionDraftRaw;
  } catch {
    return NextResponse.json(
      {
        ok: false,
        code: "PARSE_ERROR",
        error: "無法解析 Vision 結構化 JSON",
      },
      { status: 502 },
    );
  }

  if (!Array.isArray(raw.walls) || !Array.isArray(raw.floors)) {
    return NextResponse.json(
      {
        ok: false,
        code: "PARSE_ERROR",
        error: "Vision 結果缺少 walls／floors",
      },
      { status: 502 },
    );
  }

  return NextResponse.json({
    ok: true,
    raw: {
      walls: raw.walls,
      floors: raw.floors,
      dimensions: Array.isArray(raw.dimensions) ? raw.dimensions : [],
      summary: typeof raw.summary === "string" ? raw.summary : "",
    },
    note: `模型 ${model}`,
  });
}
