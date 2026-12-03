/**
 * 圖面辨識（本機演算）：將 CAD 匯出之點陣／PDF 平面圖還原為可編輯的
 * CAD 式線條與標示（牆線、長度、紫色識別區），供人工微調——不是亂切碎小區塊。
 *
 * UI 按鈕：「圖面辨識」。不上傳、無需 API key。
 *
 * 目標：
 * 1. 紫色識別區＝圖片辨識區域（宜大、貼牆；鎖定後才作後續辨識範圍）
 * 2. 牆線草稿（紅＝主牆 exterior、藍＝一般牆 interior；長度可覆寫）
 * 3. 綠框群組由閉合牆線另算（可命名）；地板＝鎖定綠框＋牆線閉合
 * 4. 未識別者由人工「主牆／一般牆／區域群組」補線
 *
 * 可調參數集中於 HEURISTIC；勿大翻架構。
 */
import { isRecognitionFloor, wallInLockedRegions } from "./area";
import type { FloorPolygon, Point, WallSegment } from "./types";
import { newId } from "./units";

export interface AutoDraftResult {
  walls: WallSegment[];
  floors: FloorPolygon[];
  note: string;
}

/**
 * 啟發式可調門檻（依 public/sample-floorplan.pdf 微調，2026-12-03）。
 * 流程：**先切固定大區域（紫）→ 再辨細牆線**；綠框另由閉合牆線產生且拒碎小環。
 * 牆語意：exterior＝主牆（紅）、interior＝一般牆（藍）。
 */
export const HEURISTIC = {
  /** 降採樣最大邊（提高以保留細線） */
  maxSide: 1400,
  /** 邊緣強度百分位（越低抓越多線） */
  edgePercentile: 0.78,
  /** 邊緣強度下限 */
  minEdgeMag: 20,
  /** 最短牆線：相對短邊比例（細牆） */
  minLineLenRatio: 0.028,
  /** 最短牆線：絕對像素下限（降採樣座標） */
  minLineLenPx: 12,
  /** 掃描步距（1＝逐列／逐行，少漏細線） */
  scanStep: 1,
  /** 掃描時允許的邊緣斷點（抗鋸齒／虛線牆） */
  runGapTol: 2,
  /** 合併共線容差（軸向偏移） */
  mergeAxisTol: 5,
  /** 合併共線容差（端點／重疊） */
  mergeEndTol: 16,
  /** 共線延伸銜接間隙 */
  linkGap: 14,
  /** 輸出牆段上限 */
  maxWalls: 100,
  /** 主牆判定：距圖邊比例 */
  borderMargin: 0.08,

  /**
   * —— 第一階段：固定大區域（紫辨識區）——
   * 只用長結構線切少而大的框，禁止碎格。
   */
  /** 粗切用最短線：相對短邊 */
  coarseMinLineLenRatio: 0.11,
  /** 粗切用最短線：絕對 px */
  coarseMinLineLenPx: 48,
  /** 粗切軸線叢集容差（大＝合併近距平行線，少碎軸） */
  coarseClusterTol: 36,
  /** 大區域數量上限 */
  coarseMaxFloors: 4,
  /** 大區域相對圖幅面積下限／上限 */
  coarseMinFloorAreaRatio: 0.14,
  coarseMaxFloorAreaRatio: 0.88,
  /** 大區域最短邊：相對圖幅短邊 */
  coarseMinFloorSideRatio: 0.22,
  /** 粗切邊線覆蓋率 */
  coarseRoomEdgeCover: 0.32,
  /** 粗切至少幾條邊達覆蓋 */
  coarseRoomMinStrongEdges: 2,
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

function clusterAxes(values: number[], tol: number): number[] {
  if (values.length === 0) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const groups: number[][] = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i++) {
    const g = groups[groups.length - 1];
    if (sorted[i] - g[g.length - 1] <= tol) g.push(sorted[i]);
    else groups.push([sorted[i]]);
  }
  return groups.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
}

function edgeCoverage(
  orient: "h" | "v",
  fixed: number,
  from: number,
  to: number,
  lines: LineCandidate[],
  tol: number,
): number {
  const span = Math.max(1, to - from);
  let covered = 0;
  for (const l of lines) {
    if (l.orient !== orient) continue;
    if (orient === "h") {
      if (Math.abs(l.y1 - fixed) > tol) continue;
      const a = Math.max(from, Math.min(l.x1, l.x2));
      const b = Math.min(to, Math.max(l.x1, l.x2));
      if (b > a) covered += b - a;
    } else {
      if (Math.abs(l.x1 - fixed) > tol) continue;
      const a = Math.max(from, Math.min(l.y1, l.y2));
      const b = Math.min(to, Math.max(l.y1, l.y2));
      if (b > a) covered += b - a;
    }
  }
  return Math.min(1, covered / span);
}

/** 第一階段：只用長結構線切少而大的紫辨識區（固定大區域） */
function findCoarseRegions(
  lines: LineCandidate[],
  width: number,
  height: number,
  invScale: number,
): FloorPolygon[] {
  const minLen = Math.max(
    HEURISTIC.coarseMinLineLenPx,
    Math.floor(Math.min(width, height) * HEURISTIC.coarseMinLineLenRatio),
  );
  const structural = lines.filter((l) => lineLen(l) >= minLen);
  const hLines = structural.filter((l) => l.orient === "h");
  const vLines = structural.filter((l) => l.orient === "v");
  if (hLines.length < 2 || vLines.length < 2) return [];

  const ys = clusterAxes(
    hLines.map((l) => l.y1),
    HEURISTIC.coarseClusterTol,
  );
  const xs = clusterAxes(
    vLines.map((l) => l.x1),
    HEURISTIC.coarseClusterTol,
  );
  if (ys.length < 2 || xs.length < 2) return [];

  const pageArea = width * height;
  const minSide = Math.min(width, height) * HEURISTIC.coarseMinFloorSideRatio;
  type Cand = {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    area: number;
    score: number;
  };
  const cands: Cand[] = [];
  const coverTol = HEURISTIC.coarseClusterTol + 4;

  for (let i = 0; i < ys.length; i++) {
    for (let j = i + 1; j < ys.length; j++) {
      const minY = ys[i];
      const maxY = ys[j];
      if (maxY - minY < minSide) continue;
      for (let a = 0; a < xs.length; a++) {
        for (let b = a + 1; b < xs.length; b++) {
          const minX = xs[a];
          const maxX = xs[b];
          if (maxX - minX < minSide) continue;
          const area = (maxX - minX) * (maxY - minY);
          const ratio = area / pageArea;
          if (
            ratio < HEURISTIC.coarseMinFloorAreaRatio ||
            ratio > HEURISTIC.coarseMaxFloorAreaRatio
          ) {
            continue;
          }
          const top = edgeCoverage("h", minY, minX, maxX, hLines, coverTol);
          const bottom = edgeCoverage("h", maxY, minX, maxX, hLines, coverTol);
          const left = edgeCoverage("v", minX, minY, maxY, vLines, coverTol);
          const right = edgeCoverage("v", maxX, minY, maxY, vLines, coverTol);
          const edges = [top, bottom, left, right];
          const strong = edges.filter(
            (c) => c >= HEURISTIC.coarseRoomEdgeCover,
          ).length;
          if (strong < HEURISTIC.coarseRoomMinStrongEdges) continue;
          const coverSum = edges.reduce((s, c) => s + c, 0);
          // 面積權重大：偏好固定大區
          const score = area * (0.7 + 0.3 * (coverSum / 4));
          cands.push({ minX, minY, maxX, maxY, area, score });
        }
      }
    }
  }

  cands.sort((a, b) => b.score - a.score || b.area - a.area);

  const picked: Cand[] = [];
  for (const c of cands) {
    const suppressed = picked.some((p) => {
      const ix = Math.max(
        0,
        Math.min(c.maxX, p.maxX) - Math.max(c.minX, p.minX),
      );
      const iy = Math.max(
        0,
        Math.min(c.maxY, p.maxY) - Math.max(c.minY, p.minY),
      );
      const inter = ix * iy;
      if (inter <= 0) return false;
      const overlapSmall = inter / c.area;
      const overlapLarge = inter / p.area;
      // 更嚴：幾乎被大框包住或高度重疊的碎／內嵌框一律丟
      return overlapSmall > 0.35 || overlapLarge > 0.4;
    });
    if (!suppressed) picked.push(c);
    if (picked.length >= HEURISTIC.coarseMaxFloors) break;
  }

  picked.sort((a, b) => b.area - a.area);

  return picked.map((c, i) => ({
    id: newId(),
    kind: "recognition" as const,
    points: [
      { x: c.minX * invScale, y: c.minY * invScale },
      { x: c.maxX * invScale, y: c.minY * invScale },
      { x: c.maxX * invScale, y: c.maxY * invScale },
      { x: c.minX * invScale, y: c.maxY * invScale },
    ] satisfies Point[],
    draft: true,
    label: `辨識區 ${i + 1}`,
  }));
}

/** 粗切失敗時：以長結構線包圍盒當單一固定大區 */
function fallbackCoarseRegion(
  lines: LineCandidate[],
  width: number,
  height: number,
  invScale: number,
): FloorPolygon | null {
  const minLen = Math.max(
    HEURISTIC.coarseMinLineLenPx,
    Math.floor(Math.min(width, height) * HEURISTIC.coarseMinLineLenRatio),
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
  if (ratio > 0.92 || ratio < HEURISTIC.coarseMinFloorAreaRatio * 0.7) {
    return null;
  }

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

  // —— 第一階段：固定大區域（紫）——
  let floors: FloorPolygon[];
  if (locked.length > 0) {
    floors = locked.map((f) => ({
      ...f,
      kind: "recognition" as const,
      locked: true,
    }));
  } else {
    floors = findCoarseRegions(merged, small.width, small.height, inv);
    if (floors.length === 0) {
      const one = fallbackCoarseRegion(
        merged,
        small.width,
        small.height,
        inv,
      );
      floors = one ? [one] : [];
    }
  }

  // —— 第二階段：在大區域內辨細牆線 ——
  let walls: WallSegment[] = merged.map((l, i) => {
    const nearBorder =
      Math.min(l.x1, l.x2) < small.width * HEURISTIC.borderMargin ||
      Math.max(l.x1, l.x2) > small.width * (1 - HEURISTIC.borderMargin) ||
      Math.min(l.y1, l.y2) < small.height * HEURISTIC.borderMargin ||
      Math.max(l.y1, l.y2) > small.height * (1 - HEURISTIC.borderMargin);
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

  if (floors.length > 0) {
    walls = walls.filter((w) => wallInLockedRegions(w, floors));
  }

  const regionNote =
    locked.length > 0
      ? `已依 ${locked.length} 個鎖定紫辨識區`
      : `先切 ${floors.length} 個固定大區域（紫）`;

  return {
    walls,
    floors,
    note: `${regionNote}，再辨 ${walls.length} 段牆線（紅＝主牆、藍＝一般牆）。綠框由閉合牆線自動產生（拒碎小環），可命名；鎖定後才計地板。`,
  };
}
