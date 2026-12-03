/**
 * 圖面辨識（本機演算）：將 CAD 匯出之點陣／PDF 平面圖還原為可編輯的
 * CAD 式線條與標示（牆線、長度、紫色識別區），供人工微調——不是亂切碎小區塊。
 *
 * UI 按鈕：「圖面辨識」。不上傳、無需 API key。
 *
 * 目標（兩圖層）：
 * 1. 圖層 A — 紫／閉合區域：先拉大閉合區（拒碎）
 * 2. 圖層 B — 牆面：用區域邊建立牆，再補區內細牆
 * 3. 綠框群組由閉合牆線另算（可命名；拒碎）；地板＝鎖定綠框＋牆線閉合
 *
 * 可調參數集中於 HEURISTIC；勿大翻架構。
 */
import {
  closedPolygonsFromWalls,
  isRecognitionFloor,
  polygonAreaPx2,
  wallInLockedRegions,
} from "./area";
import type { FloorPolygon, Point, WallSegment } from "./types";
import { newId } from "./units";

export interface AutoDraftResult {
  walls: WallSegment[];
  floors: FloorPolygon[];
  note: string;
}

/**
 * 啟發式可調門檻（依 sample 微調，2026-12-03）。
 * 流程（Kay）：**先辨識閉合區域（紫）→ 再抓牆面**；紫／綠皆提高門檻、拒碎區。
 * 牆語意：exterior＝主牆（紅）、interior＝一般牆（藍）。
 */
export const HEURISTIC = {
  /** 降採樣最大邊 */
  maxSide: 1400,
  /** 邊緣強度百分位 */
  edgePercentile: 0.8,
  /** 邊緣強度下限 */
  minEdgeMag: 24,
  /** 細牆最短線：相對短邊 */
  minLineLenRatio: 0.035,
  /** 細牆最短線：絕對 px */
  minLineLenPx: 16,
  /** 掃描步距 */
  scanStep: 1,
  /** 掃描斷點容許 */
  runGapTol: 2,
  /** 合併共線容差（軸向） */
  mergeAxisTol: 6,
  /** 合併共線容差（端點） */
  mergeEndTol: 20,
  /** 共線銜接間隙 */
  linkGap: 16,
  /** 輸出牆段上限 */
  maxWalls: 80,
  /** 主牆判定：距圖邊比例 */
  borderMargin: 0.08,

  /**
   * —— 第一階段：閉合區域（紫辨識區）——
   * 長結構線 → 閉合環；只保留大環。
   */
  /** 結構線最短：相對短邊 */
  closedMinLineLenRatio: 0.14,
  /** 結構線最短：絕對 px */
  closedMinLineLenPx: 64,
  /** 閉合區域數量上限（寧少） */
  closedMaxRegions: 3,
  /** 閉合區相對圖幅面積下限 */
  closedMinAreaRatio: 0.1,
  /** 閉合區相對圖幅面積上限（排除整頁外框噪聲可另濾） */
  closedMaxAreaRatio: 0.75,
  /** 結構線端點銜接（降採樣座標） */
  closedJoinPx: 28,
} as const;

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

function lineLen(l: LineCandidate): number {
  return Math.hypot(l.x2 - l.x1, l.y2 - l.y1);
}

/** 在邊緣圖上掃描水平／垂直長線段（允許短斷點以減少漏線） */
function extractOrthoLines(
  mag: Float32Array,
  width: number,
  height: number,
  threshold: number,
): LineCandidate[] {
  const lines: LineCandidate[] = [];
  const minLen = Math.max(
    HEURISTIC.minLineLenPx,
    Math.floor(Math.min(width, height) * HEURISTIC.minLineLenRatio),
  );
  const step = HEURISTIC.scanStep;
  const gapTol = HEURISTIC.runGapTol;

  function flushH(
    y: number,
    runStart: number,
    runEnd: number,
    runScore: number,
  ) {
    const len = runEnd - runStart + 1;
    if (len >= minLen) {
      lines.push({
        x1: runStart,
        y1: y,
        x2: runEnd,
        y2: y,
        score: runScore / len,
        orient: "h",
      });
    }
  }

  function flushV(
    x: number,
    runStart: number,
    runEnd: number,
    runScore: number,
  ) {
    const len = runEnd - runStart + 1;
    if (len >= minLen) {
      lines.push({
        x1: x,
        y1: runStart,
        x2: x,
        y2: runEnd,
        score: runScore / len,
        orient: "v",
      });
    }
  }

  // 水平
  for (let y = 2; y < height - 2; y += step) {
    let runStart = -1;
    let runEnd = -1;
    let runScore = 0;
    let gap = 0;
    for (let x = 0; x < width; x++) {
      const v = mag[y * width + x];
      if (v >= threshold) {
        if (runStart < 0) {
          runStart = x;
          runScore = v;
        } else {
          runScore += v;
        }
        runEnd = x;
        gap = 0;
      } else if (runStart >= 0) {
        gap += 1;
        if (gap > gapTol) {
          flushH(y, runStart, runEnd, runScore);
          runStart = -1;
          runScore = 0;
          gap = 0;
        }
      }
    }
    if (runStart >= 0) flushH(y, runStart, runEnd, runScore);
  }

  // 垂直
  for (let x = 2; x < width - 2; x += step) {
    let runStart = -1;
    let runEnd = -1;
    let runScore = 0;
    let gap = 0;
    for (let y = 0; y < height; y++) {
      const v = mag[y * width + x];
      if (v >= threshold) {
        if (runStart < 0) {
          runStart = y;
          runScore = v;
        } else {
          runScore += v;
        }
        runEnd = y;
        gap = 0;
      } else if (runStart >= 0) {
        gap += 1;
        if (gap > gapTol) {
          flushV(x, runStart, runEnd, runScore);
          runStart = -1;
          runScore = 0;
          gap = 0;
        }
      }
    }
    if (runStart >= 0) flushV(x, runStart, runEnd, runScore);
  }

  lines.sort((a, b) => b.score * lineLen(b) - a.score * lineLen(a));
  return lines;
}

/** 合併近似重複線，並把共線近接段接成更長牆 */
function mergeAndLink(lines: LineCandidate[]): LineCandidate[] {
  const axisTol = HEURISTIC.mergeAxisTol;
  const endTol = HEURISTIC.mergeEndTol;
  const gap = HEURISTIC.linkGap;

  const h = lines
    .filter((l) => l.orient === "h")
    .map((l) => ({
      ...l,
      x1: Math.min(l.x1, l.x2),
      x2: Math.max(l.x1, l.x2),
    }))
    .sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1);
  const v = lines
    .filter((l) => l.orient === "v")
    .map((l) => ({
      ...l,
      y1: Math.min(l.y1, l.y2),
      y2: Math.max(l.y1, l.y2),
    }))
    .sort((a, b) => a.x1 - b.x1 || a.y1 - b.y1);

  function linkHorizontal(src: LineCandidate[]): LineCandidate[] {
    const out: LineCandidate[] = [];
    for (const line of src) {
      let merged = false;
      for (const k of out) {
        if (Math.abs(k.y1 - line.y1) > axisTol) continue;
        const overlap =
          Math.min(k.x2, line.x2) - Math.max(k.x1, line.x1) >= -gap;
        if (!overlap) continue;
        k.x1 = Math.min(k.x1, line.x1);
        k.x2 = Math.max(k.x2, line.x2);
        k.y1 = (k.y1 + line.y1) / 2;
        k.y2 = k.y1;
        k.score = Math.max(k.score, line.score);
        merged = true;
        break;
      }
      if (!merged) out.push({ ...line });
    }
    // 去近重複
    const kept: LineCandidate[] = [];
    for (const line of out) {
      const dup = kept.some(
        (k) =>
          Math.abs(k.y1 - line.y1) < axisTol &&
          Math.abs(k.x1 - line.x1) < endTol &&
          Math.abs(k.x2 - line.x2) < endTol,
      );
      if (!dup) kept.push(line);
    }
    return kept;
  }

  function linkVertical(src: LineCandidate[]): LineCandidate[] {
    const out: LineCandidate[] = [];
    for (const line of src) {
      let merged = false;
      for (const k of out) {
        if (Math.abs(k.x1 - line.x1) > axisTol) continue;
        const overlap =
          Math.min(k.y2, line.y2) - Math.max(k.y1, line.y1) >= -gap;
        if (!overlap) continue;
        k.y1 = Math.min(k.y1, line.y1);
        k.y2 = Math.max(k.y2, line.y2);
        k.x1 = (k.x1 + line.x1) / 2;
        k.x2 = k.x1;
        k.score = Math.max(k.score, line.score);
        merged = true;
        break;
      }
      if (!merged) out.push({ ...line });
    }
    const kept: LineCandidate[] = [];
    for (const line of out) {
      const dup = kept.some(
        (k) =>
          Math.abs(k.x1 - line.x1) < axisTol &&
          Math.abs(k.y1 - line.y1) < endTol &&
          Math.abs(k.y2 - line.y2) < endTol,
      );
      if (!dup) kept.push(line);
    }
    return kept;
  }

  const merged = [...linkHorizontal(h), ...linkVertical(v)];
  merged.sort((a, b) => b.score * lineLen(b) - a.score * lineLen(a));
  return merged.slice(0, HEURISTIC.maxWalls);
}

/** 圖層 A：長結構線 → 閉合環 → 少而大的紫辨識區 */
function findClosedRegions(
  lines: LineCandidate[],
  width: number,
  height: number,
  invScale: number,
): FloorPolygon[] {
  const minLen = Math.max(
    HEURISTIC.closedMinLineLenPx,
    Math.floor(Math.min(width, height) * HEURISTIC.closedMinLineLenRatio),
  );
  const structural = lines.filter((l) => lineLen(l) >= minLen);
  if (structural.length < 3) return [];

  const asWalls: WallSegment[] = structural.map((l, i) => ({
    id: `struct-${i}`,
    kind: "exterior" as const,
    points: [
      { x: l.x1, y: l.y1 },
      { x: l.x2, y: l.y2 },
    ],
    heightM: 1,
    draft: true,
  }));

  const pageArea = width * height;
  const minArea = pageArea * HEURISTIC.closedMinAreaRatio;
  const maxArea = pageArea * HEURISTIC.closedMaxAreaRatio;
  const loops = closedPolygonsFromWalls(asWalls, HEURISTIC.closedJoinPx)
    .map((poly) => ({ poly, area: polygonAreaPx2(poly) }))
    .filter((x) => x.area >= minArea && x.area <= maxArea)
    .sort((a, b) => b.area - a.area);

  const picked: Point[][] = [];
  for (const { poly, area } of loops) {
    if (picked.length >= HEURISTIC.closedMaxRegions) break;
    const overlaps = picked.some((p) => {
      const a = floorBBox(p);
      const b = floorBBox(poly);
      const ix = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX));
      const iy = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));
      const inter = ix * iy;
      if (inter <= 0) return false;
      return inter / area > 0.35 || inter / polygonAreaPx2(p) > 0.4;
    });
    if (overlaps) continue;
    picked.push(poly);
  }

  return picked.map((poly, i) => ({
    id: newId(),
    kind: "recognition" as const,
    points: poly.map((p) => ({ x: p.x * invScale, y: p.y * invScale })),
    draft: true,
    label: `辨識區 ${i + 1}`,
  }));
}

function floorBBox(points: Point[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = points[0].x;
  let minY = points[0].y;
  let maxX = points[0].x;
  let maxY = points[0].y;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}

/** 閉合區失敗時：單一結構線包圍盒當一區 */
function fallbackClosedRegion(
  lines: LineCandidate[],
  width: number,
  height: number,
  invScale: number,
): FloorPolygon | null {
  const minLen = Math.max(
    HEURISTIC.closedMinLineLenPx,
    Math.floor(Math.min(width, height) * HEURISTIC.closedMinLineLenRatio),
  );
  const structural = lines.filter((l) => lineLen(l) >= minLen);
  const use = structural.length >= 3 ? structural : lines;
  if (use.length < 3) return null;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (const l of use) {
    minX = Math.min(minX, l.x1, l.x2);
    maxX = Math.max(maxX, l.x1, l.x2);
    minY = Math.min(minY, l.y1, l.y2);
    maxY = Math.max(maxY, l.y1, l.y2);
  }
  const inset = 2;
  minX = Math.min(width - 8, Math.max(0, minX + inset));
  minY = Math.min(height - 8, Math.max(0, minY + inset));
  maxX = Math.max(minX + 8, Math.min(width - 1, maxX - inset));
  maxY = Math.max(minY + 8, Math.min(height - 1, maxY - inset));
  if (maxX - minX < 20 || maxY - minY < 20) return null;
  const ratio = ((maxX - minX) * (maxY - minY)) / (width * height);
  if (ratio > 0.9 || ratio < HEURISTIC.closedMinAreaRatio * 0.6) return null;

  return {
    id: newId(),
    kind: "recognition",
    points: [
      { x: minX * invScale, y: minY * invScale },
      { x: maxX * invScale, y: minY * invScale },
      { x: maxX * invScale, y: maxY * invScale },
      { x: minX * invScale, y: maxY * invScale },
    ],
    draft: true,
    label: "辨識區 1",
  };
}

/**
 * 圖層 B：用區域邊建立牆面（主牆＝近圖邊，其餘一般牆）。
 */
function wallsFromRegions(
  regions: FloorPolygon[],
  wallHeightM: number,
  sourceWidth: number,
  sourceHeight: number,
): WallSegment[] {
  const marginX = sourceWidth * HEURISTIC.borderMargin;
  const marginY = sourceHeight * HEURISTIC.borderMargin;
  const walls: WallSegment[] = [];
  let n = 0;
  for (const region of regions) {
    if (region.points.length < 3) continue;
    for (let i = 0; i < region.points.length; i++) {
      const a = region.points[i];
      const b = region.points[(i + 1) % region.points.length];
      if (Math.hypot(b.x - a.x, b.y - a.y) < 8) continue;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const nearBorder =
        mid.x < marginX ||
        mid.x > sourceWidth - marginX ||
        mid.y < marginY ||
        mid.y > sourceHeight - marginY;
      n += 1;
      walls.push({
        id: newId(),
        kind: nearBorder ? "exterior" : "interior",
        points: [
          { x: a.x, y: a.y },
          { x: b.x, y: b.y },
        ],
        heightM: wallHeightM,
        draft: true,
        label: `區域牆 ${n}`,
      });
    }
  }
  return walls;
}

/** 區內細牆（補隔間）；須落在區域內且夠長 */
function interiorWallsInRegions(
  lines: LineCandidate[],
  regions: FloorPolygon[],
  invScale: number,
  wallHeightM: number,
  smallWidth: number,
  smallHeight: number,
): WallSegment[] {
  if (regions.length === 0) return [];
  const minLen = Math.max(
    HEURISTIC.minLineLenPx * 1.5,
    Math.floor(Math.min(smallWidth, smallHeight) * HEURISTIC.minLineLenRatio * 1.4),
  );
  const out: WallSegment[] = [];
  let i = 0;
  for (const l of lines) {
    if (lineLen(l) < minLen) continue;
    const wall: WallSegment = {
      id: newId(),
      kind: "interior",
      points: [
        { x: l.x1 * invScale, y: l.y1 * invScale },
        { x: l.x2 * invScale, y: l.y2 * invScale },
      ],
      heightM: wallHeightM,
      draft: true,
      label: `隔間牆 ${++i}`,
    };
    if (!wallInLockedRegions(wall, regions)) continue;
    // 略過幾乎貼齊區域邊的線（已由區域牆覆蓋）
    out.push(wall);
    if (out.length >= Math.floor(HEURISTIC.maxWalls * 0.5)) break;
  }
  return out;
}

export async function runLocalAutoDraft(
  image: CanvasImageSource,
  opts: {
    wallHeightM: number;
    sourceWidth: number;
    sourceHeight: number;
    /**
     * 已鎖定紫辨識區（影像座標）。有值時：只在這些區域內還原牆線，
     * 並以鎖定紫框作為辨識區結果（不再另切碎小紫框）。
     */
    lockedRegions?: FloorPolygon[];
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
  const { data: small, scale } = downsample(full, HEURISTIC.maxSide);
  const inv = 1 / scale;
  const gray = toGray(small);
  const mag = sobelMagnitude(gray, small.width, small.height);
  const thr = Math.max(
    HEURISTIC.minEdgeMag,
    percentile(mag, HEURISTIC.edgePercentile),
  );
  const raw = extractOrthoLines(mag, small.width, small.height, thr);
  const merged = mergeAndLink(raw);

  const locked = (opts.lockedRegions ?? []).filter(
    (f) =>
      isRecognitionFloor(f) && f.locked && f.points.length >= 3,
  );

  // —— 圖層 A：先拉閉合區域（紫）——
  let floors: FloorPolygon[];
  if (locked.length > 0) {
    floors = locked.map((f) => ({
      ...f,
      kind: "recognition" as const,
      locked: true,
    }));
  } else {
    floors = findClosedRegions(merged, small.width, small.height, inv);
    if (floors.length === 0) {
      const one = fallbackClosedRegion(
        merged,
        small.width,
        small.height,
        inv,
      );
      floors = one ? [one] : [];
    }
  }

  // —— 圖層 B：用區域建立牆面，再補區內隔間牆 ——
  const fromRegions = wallsFromRegions(
    floors,
    opts.wallHeightM,
    opts.sourceWidth,
    opts.sourceHeight,
  );
  const interiors = interiorWallsInRegions(
    merged,
    floors,
    inv,
    opts.wallHeightM,
    small.width,
    small.height,
  );
  const walls = [...fromRegions, ...interiors].slice(0, HEURISTIC.maxWalls);

  const regionNote =
    locked.length > 0
      ? `已依 ${locked.length} 個鎖定紫辨識區`
      : `圖層A：${floors.length} 個閉合區域（紫）`;

  return {
    walls,
    floors,
    note: `${regionNote} → 圖層B：區域邊建牆 ${fromRegions.length}＋區內隔間 ${interiors.length}（紅＝主牆、藍＝一般牆）。綠框拒碎小環，可命名；鎖定後才計地板。`,
  };
}
