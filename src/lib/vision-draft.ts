/**
 * 雲端 Vision 自動導入：將平面圖縮圖＋紙幅／比例送至本機 Next API，
 * 由 OpenAI GPT-4o（或相容端點）產出結構化牆／地板草稿，再轉成 Annotation。
 * 失敗時由呼叫端回退本機啟發式（runLocalAutoDraft）。
 */
import type {
  DrawingMeta,
  FloorPolygon,
  Point,
  WallSegment,
} from "./types";
import { getStoredOpenAiApiKey } from "./openai-api-key";
import { newId } from "./units";
import type { AutoDraftResult } from "./auto-draft";

/** Vision 模型輸出的正規化座標（相對影像寬高，0–1） */
export interface VisionWallRaw {
  kind: "interior" | "exterior";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label?: string;
}

export interface VisionFloorRaw {
  points: { x: number; y: number }[];
  label?: string;
}

export interface VisionDimensionRaw {
  text: string;
  x: number;
  y: number;
  /** 若可解析為公尺則填；否則 0 */
  valueM?: number;
}

export interface VisionDraftRaw {
  walls: VisionWallRaw[];
  floors: VisionFloorRaw[];
  dimensions: VisionDimensionRaw[];
  summary?: string;
}

export type VisionApiErrorCode =
  | "MISSING_API_KEY"
  | "BAD_REQUEST"
  | "UPSTREAM_ERROR"
  | "PARSE_ERROR"
  | "NETWORK";

export class VisionDraftError extends Error {
  readonly code: VisionApiErrorCode;

  constructor(code: VisionApiErrorCode, message: string) {
    super(message);
    this.name = "VisionDraftError";
    this.code = code;
  }
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

function toPixel(nx: number, ny: number, w: number, h: number): Point {
  return { x: clamp01(nx) * w, y: clamp01(ny) * h };
}

/** 將 Vision 結構化結果換成可編輯的草稿 Annotation 片段 */
export function visionRawToDraft(
  raw: VisionDraftRaw,
  opts: {
    imageWidth: number;
    imageHeight: number;
    wallHeightM: number;
  },
): AutoDraftResult {
  const { imageWidth: w, imageHeight: h, wallHeightM } = opts;

  const walls: WallSegment[] = (raw.walls ?? [])
    .filter(
      (wall) =>
        Number.isFinite(wall.x1) &&
        Number.isFinite(wall.y1) &&
        Number.isFinite(wall.x2) &&
        Number.isFinite(wall.y2),
    )
    .map((wall, i) => {
      const p1 = toPixel(wall.x1, wall.y1, w, h);
      const p2 = toPixel(wall.x2, wall.y2, w, h);
      const kind = wall.kind === "exterior" ? "exterior" : "interior";
      return {
        id: newId(),
        kind,
        points: [p1, p2],
        heightM: wallHeightM,
        draft: true,
        label: wall.label?.trim() || `Vision 牆 ${i + 1}`,
      };
    });

  const floors: FloorPolygon[] = [];
  (raw.floors ?? []).forEach((floor, i) => {
    const points = (floor.points ?? [])
      .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
      .map((p) => toPixel(p.x, p.y, w, h));
    if (points.length < 3) return;
    floors.push({
      id: newId(),
      points,
      draft: true,
      label: floor.label?.trim() || `Vision 地板 ${i + 1}`,
    });
  });

  const dimTexts = (raw.dimensions ?? [])
    .map((d) => d.text?.trim())
    .filter((t): t is string => Boolean(t));
  const dimNote =
    dimTexts.length > 0
      ? `可讀尺寸：${dimTexts.slice(0, 12).join("、")}${dimTexts.length > 12 ? "…" : ""}。`
      : "";

  const summary = raw.summary?.trim() || "";
  const note = [
    `雲端 Vision 產生 ${walls.length} 段牆草稿、${floors.length} 個地板草稿；請人工確認後再計入面積。`,
    summary,
    dimNote,
  ]
    .filter(Boolean)
    .join(" ");

  return { walls, floors, note };
}

/** 將底圖縮成 JPEG data URL，控制上傳大小 */
export async function imageSourceToJpegDataUrl(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  maxSide = 1280,
  quality = 0.82,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const long = Math.max(sourceWidth, sourceHeight);
  const scale = long > maxSide ? maxSide / long : 1;
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("無法建立縮圖 canvas");
  }
  ctx.drawImage(source, 0, 0, width, height);
  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  return { dataUrl, width, height };
}

export interface VisionDraftRequestBody {
  imageDataUrl: string;
  drawingMeta: DrawingMeta;
  imageWidth: number;
  imageHeight: number;
  wallHeightM: number;
  /** 省略時自動讀取 localStorage 使用者 key */
  apiKey?: string | null;
}

/** 呼叫本機 Next API → OpenAI Vision；成功回傳草稿 */
export async function requestVisionDraft(
  body: VisionDraftRequestBody,
): Promise<AutoDraftResult> {
  const userKey =
    (body.apiKey !== undefined
      ? body.apiKey?.trim() || null
      : getStoredOpenAiApiKey()) ?? null;

  let res: Response;
  try {
    res = await fetch("/api/vision-draft", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        imageDataUrl: body.imageDataUrl,
        drawingMeta: body.drawingMeta,
        imageWidth: body.imageWidth,
        imageHeight: body.imageHeight,
        wallHeightM: body.wallHeightM,
        ...(userKey ? { apiKey: userKey } : {}),
      }),
    });
  } catch {
    throw new VisionDraftError("NETWORK", "無法連線本機 Vision API");
  }

  let payload: {
    ok?: boolean;
    code?: VisionApiErrorCode;
    error?: string;
    raw?: VisionDraftRaw;
    note?: string;
  } = {};
  try {
    payload = (await res.json()) as typeof payload;
  } catch {
    throw new VisionDraftError("PARSE_ERROR", "Vision API 回應無法解析");
  }

  if (!res.ok || !payload.ok || !payload.raw) {
    const code = payload.code ?? "UPSTREAM_ERROR";
    const message =
      payload.error ??
      (code === "MISSING_API_KEY"
        ? "尚未設定 OpenAI API key（請於 App 設定輸入並儲存，或開發用 .env.local）"
        : "雲端 Vision 辨識失敗");
    throw new VisionDraftError(code, message);
  }

  const draft = visionRawToDraft(payload.raw, {
    imageWidth: body.imageWidth,
    imageHeight: body.imageHeight,
    wallHeightM: body.wallHeightM,
  });
  if (payload.note) {
    draft.note = `${draft.note} ${payload.note}`.trim();
  }
  return draft;
}
