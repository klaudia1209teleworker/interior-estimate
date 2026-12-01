/**
 * 本機啟發式自動底稿：對底圖像素做簡易邊緣／水平垂直線偵測。
 * 作為雲端 Vision 失敗或缺 key 時的回退；結果僅供人工微調。
 */
import type { FloorPolygon, Point, WallSegment } from "./types";
import { newId } from "./units";

export interface AutoDraftResult {
  walls: WallSegment[];
  floors: FloorPolygon[];
  note: string;
}

function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** 將影像縮到最大邊 maxSide 以加速 */
function downsample(
  source: ImageData,
  maxSide: number,
): { data: ImageData; scale: number } {
  const { width, height } = source;
  const long = Math.max(width, height);
  if (long <= maxSide) {
    return { data: source, scale: 1 };
  }
  const scale = maxSide / long;
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { data: source, scale: 1 };
  const tmp = document.createElement("canvas");
  tmp.width = width;
  tmp.height = height;
  const tctx = tmp.getContext("2d");
  if (!tctx) return { data: source, scale: 1 };
  tctx.putImageData(source, 0, 0);
  ctx.drawImage(tmp, 0, 0, w, h);
  return { data: ctx.getImageData(0, 0, w, h), scale };
}

function toGray(img: ImageData): Float32Array {
  const { data, width, height } = img;
  const out = new Float32Array(width * height);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    out[p] = luminance(data[i], data[i + 1], data[i + 2]);
  }
  return out;
}

/** Sobel 梯度強度 */
function sobelMagnitude(
  gray: Float32Array,
  width: number,
  height: number,
): Float32Array {
  const mag = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const gx =
        -gray[i - width - 1] -
        2 * gray[i - 1] -
        gray[i + width - 1] +
        gray[i - width + 1] +
        2 * gray[i + 1] +
        gray[i + width + 1];
      const gy =
        -gray[i - width - 1] -
        2 * gray[i - width] -
        gray[i - width + 1] +
        gray[i + width - 1] +
        2 * gray[i + width] +
        gray[i + width + 1];
      mag[i] = Math.hypot(gx, gy);
    }
  }
  return mag;
}

function percentile(values: Float32Array, p: number): number {
  const arr = Array.from(values).filter((v) => v > 0);
  if (arr.length === 0) return 0;
  arr.sort((a, b) => a - b);
  const idx = Math.min(arr.length - 1, Math.floor(arr.length * p));
  return arr[idx];
}

interface LineCandidate {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  score: number;
  orient: "h" | "v";
}

/** 在邊緣圖上掃描水平／垂直長線段 */
function extractOrthoLines(
  mag: Float32Array,
  width: number,
  height: number,
  threshold: number,
): LineCandidate[] {
  const lines: LineCandidate[] = [];
  const minLen = Math.max(24, Math.floor(Math.min(width, height) * 0.08));

  // 水平
  for (let y = 2; y < height - 2; y += 2) {
    let runStart = -1;
    let runScore = 0;
    for (let x = 0; x < width; x++) {
      const v = mag[y * width + x];
      if (v >= threshold) {
        if (runStart < 0) {
          runStart = x;
          runScore = v;
        } else {
          runScore += v;
        }
      } else if (runStart >= 0) {
        const len = x - runStart;
        if (len >= minLen) {
          lines.push({
            x1: runStart,
            y1: y,
            x2: x - 1,
            y2: y,
            score: runScore / len,
            orient: "h",
          });
        }
        runStart = -1;
        runScore = 0;
      }
    }
  }

  // 垂直
  for (let x = 2; x < width - 2; x += 2) {
    let runStart = -1;
    let runScore = 0;
    for (let y = 0; y < height; y++) {
      const v = mag[y * width + x];
      if (v >= threshold) {
        if (runStart < 0) {
          runStart = y;
          runScore = v;
        } else {
          runScore += v;
        }
      } else if (runStart >= 0) {
        const len = y - runStart;
        if (len >= minLen) {
          lines.push({
            x1: x,
            y1: runStart,
            x2: x,
            y2: y - 1,
            score: runScore / len,
            orient: "v",
          });
        }
        runStart = -1;
        runScore = 0;
      }
    }
  }

  lines.sort((a, b) => b.score * Math.hypot(b.x2 - b.x1, b.y2 - b.y1) - a.score * Math.hypot(a.x2 - a.x1, a.y2 - a.y1));
  return lines.slice(0, 40);
}

function mergeSimilar(lines: LineCandidate[]): LineCandidate[] {
  const kept: LineCandidate[] = [];
  for (const line of lines) {
    const dup = kept.some((k) => {
      if (k.orient !== line.orient) return false;
      if (line.orient === "h") {
        return (
          Math.abs(k.y1 - line.y1) < 6 &&
          Math.abs(k.x1 - line.x1) < 20 &&
          Math.abs(k.x2 - line.x2) < 20
        );
      }
      return (
        Math.abs(k.x1 - line.x1) < 6 &&
        Math.abs(k.y1 - line.y1) < 20 &&
        Math.abs(k.y2 - line.y2) < 20
      );
    });
    if (!dup) kept.push(line);
  }
  return kept;
}

function boundingFloor(
  lines: LineCandidate[],
  width: number,
  height: number,
  invScale: number,
): FloorPolygon | null {
  if (lines.length < 4) return null;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (const l of lines) {
    minX = Math.min(minX, l.x1, l.x2);
    maxX = Math.max(maxX, l.x1, l.x2);
    minY = Math.min(minY, l.y1, l.y2);
    maxY = Math.max(maxY, l.y1, l.y2);
  }
  const pad = 4;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(width - 1, maxX + pad);
  maxY = Math.min(height - 1, maxY + pad);
  if (maxX - minX < 20 || maxY - minY < 20) return null;

  const points: Point[] = [
    { x: minX * invScale, y: minY * invScale },
    { x: maxX * invScale, y: minY * invScale },
    { x: maxX * invScale, y: maxY * invScale },
    { x: minX * invScale, y: maxY * invScale },
  ];
  return {
    id: newId(),
    points,
    draft: true,
    label: "自動地板草稿",
  };
}

export async function runLocalAutoDraft(
  image: CanvasImageSource,
  opts: {
    wallHeightM: number;
    sourceWidth: number;
    sourceHeight: number;
  },
): Promise<AutoDraftResult> {
  const canvas = document.createElement("canvas");
  canvas.width = opts.sourceWidth;
  canvas.height = opts.sourceHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return { walls: [], floors: [], note: "無法讀取影像像素" };
  }
  ctx.drawImage(image, 0, 0, opts.sourceWidth, opts.sourceHeight);
  const full = ctx.getImageData(0, 0, opts.sourceWidth, opts.sourceHeight);
  const { data: small, scale } = downsample(full, 900);
  const inv = 1 / scale;
  const gray = toGray(small);
  const mag = sobelMagnitude(gray, small.width, small.height);
  const thr = Math.max(40, percentile(mag, 0.88));
  const raw = extractOrthoLines(mag, small.width, small.height, thr);
  const merged = mergeSimilar(raw);

  const walls: WallSegment[] = merged.map((l, i) => {
    // 外框附近視為外牆，其餘內牆（啟發式）
    const nearBorder =
      Math.min(l.x1, l.x2) < small.width * 0.08 ||
      Math.max(l.x1, l.x2) > small.width * 0.92 ||
      Math.min(l.y1, l.y2) < small.height * 0.08 ||
      Math.max(l.y1, l.y2) > small.height * 0.92;
    return {
      id: newId(),
      kind: nearBorder ? "exterior" : "interior",
      points: [
        { x: l.x1 * inv, y: l.y1 * inv },
        { x: l.x2 * inv, y: l.y2 * inv },
      ],
      heightM: opts.wallHeightM,
      draft: true,
      label: `自動牆 ${i + 1}`,
    };
  });

  const floor = boundingFloor(merged, small.width, small.height, inv);
  const floors = floor ? [floor] : [];

  return {
    walls,
    floors,
    note: `本機啟發式產生 ${walls.length} 段牆草稿、${floors.length} 個地板草稿；請人工確認後再計入面積。`,
  };
}
