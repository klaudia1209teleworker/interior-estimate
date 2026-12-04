/**
 * 圖面辨識（本機演算）— 三步流程之「步驟 1」：
 * 只產出紫色識別區（可微調）；不上傳、無需 API key。
 *
 * 步驟 2 空間、步驟 3 牆面另由 UI 動作產生（勿在此一次塞綠框＋牆）。
 *
 * 可調參數集中於 HEURISTIC。
 */
import { isRecognitionFloor } from "./area";
import type { FloorPolygon, Point, WallSegment } from "./types";
import { newId } from "./units";

export interface AutoDraftResult {
  /** 步驟 1 固定為空；牆改由「依空間建牆」或「＋牆線」 */
  walls: WallSegment[];
  /** 僅紫識別區 */
  floors: FloorPolygon[];
  note: string;
}

/**
 * 啟發式可調門檻。
 * 步驟 1／2：以「房間尺度」切軸對齊框；可用已標綠框校準面積／邊長帶。
 * 不產生牆。
 */
export const HEURISTIC = {
  maxSide: 1400,
  edgePercentile: 0.8,
  minEdgeMag: 24,
  minLineLenRatio: 0.035,
  minLineLenPx: 16,
  scanStep: 1,
  runGapTol: 2,
  mergeAxisTol: 6,
  mergeEndTol: 20,
  linkGap: 16,
  maxWalls: 80,
  borderMargin: 0.08,

  /** 房間尺度結構線（比早期「少而大」更貼空間） */
  roomMinLineLenRatio: 0.045,
  roomMinLineLenPx: 28,
  roomClusterTol: 26,
  roomMaxFloors: 18,
  /** 無對照綠框時的預設面積比（相對頁面） */
  roomMinFloorAreaRatio: 0.012,
  roomMaxFloorAreaRatio: 0.32,
  roomMinFloorSideRatio: 0.055,
  roomEdgeCover: 0.38,
  roomMinStrongEdges: 3,
  /** 與過大框重疊時，寧可保留較小且邊覆蓋較佳者 */
  roomContainIoU: 0.55,
  roomOverlapIoU: 0.32,
  /** 有對照綠框時：目標面積帶（相對中位綠框） */
  refAreaMinFactor: 0.4,
  refAreaMaxFactor: 2.8,
  refSideMinFactor: 0.45,
  refSideMaxFactor: 2.4,
  /** 後備單一大區上限（避免整頁誤區） */
  fallbackMaxAreaRatio: 0.55,
} as const;

/** @deprecated 相容舊名；請用 room* */
export const HEURISTIC_LEGACY_ALIASES = {
  coarseMinLineLenRatio: HEURISTIC.roomMinLineLenRatio,
  coarseMinLineLenPx: HEURISTIC.roomMinLineLenPx,
  coarseClusterTol: HEURISTIC.roomClusterTol,
  coarseMaxFloors: HEURISTIC.roomMaxFloors,
  coarseMinFloorAreaRatio: HEURISTIC.roomMinFloorAreaRatio,
  coarseMaxFloorAreaRatio: HEURISTIC.roomMaxFloorAreaRatio,
  coarseMinFloorSideRatio: HEURISTIC.roomMinFloorSideRatio,
  coarseRoomEdgeCover: HEURISTIC.roomEdgeCover,
  coarseRoomMinStrongEdges: HEURISTIC.roomMinStrongEdges,
} as const;

function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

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

type RoomCand = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  area: number;
  coverSum: number;
  strong: number;
  score: number;
};

type RoomFindParams = {
  minAreaRatio: number;
  maxAreaRatio: number;
  minSideRatio: number;
  maxRooms: number;
  clusterTol: number;
  edgeCover: number;
  minStrongEdges: number;
  minLineLenRatio: number;
  minLineLenPx: number;
  targetAreaRatio: number | null;
};

function polygonBBox(points: Point[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  area: number;
  side: number;
} | null {
  if (points.length < 3) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const w = maxX - minX;
  const h = maxY - minY;
  if (w < 1 || h < 1) return null;
  return { minX, minY, maxX, maxY, area: w * h, side: Math.min(w, h) };
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** 以已標綠框校準房間面積／邊長帶（對照本機標注，不上傳） */
function calibrateRoomParams(
  referenceSpaces: FloorPolygon[] | undefined,
  sourceWidth: number,
  sourceHeight: number,
  scale: number,
): RoomFindParams {
  const pageAreaSrc = Math.max(1, sourceWidth * sourceHeight);
  const refs = (referenceSpaces ?? [])
    .map((f) => polygonBBox(f.points))
    .filter((b): b is NonNullable<typeof b> => b != null);
  if (refs.length === 0) {
    return {
      minAreaRatio: HEURISTIC.roomMinFloorAreaRatio,
      maxAreaRatio: HEURISTIC.roomMaxFloorAreaRatio,
      minSideRatio: HEURISTIC.roomMinFloorSideRatio,
      maxRooms: HEURISTIC.roomMaxFloors,
      clusterTol: HEURISTIC.roomClusterTol,
      edgeCover: HEURISTIC.roomEdgeCover,
      minStrongEdges: HEURISTIC.roomMinStrongEdges,
      minLineLenRatio: HEURISTIC.roomMinLineLenRatio,
      minLineLenPx: HEURISTIC.roomMinLineLenPx,
      targetAreaRatio: null,
    };
  }
  const areaRatios = refs.map((b) => b.area / pageAreaSrc);
  const sideRatios = refs.map(
    (b) => b.side / Math.min(sourceWidth, sourceHeight),
  );
  const medArea = median(areaRatios);
  const medSide = median(sideRatios);
  return {
    minAreaRatio: Math.max(
      0.004,
      medArea * HEURISTIC.refAreaMinFactor,
    ),
    maxAreaRatio: Math.min(
      0.45,
      Math.max(medArea * HEURISTIC.refAreaMaxFactor, medArea * 1.2),
    ),
    minSideRatio: Math.max(
      0.03,
      medSide * HEURISTIC.refSideMinFactor,
    ),
    maxRooms: Math.min(
      28,
      Math.max(HEURISTIC.roomMaxFloors, refs.length + 6),
    ),
    // 對照越多，軸叢集略收，貼合既有邊界
    clusterTol: Math.max(
      14,
      HEURISTIC.roomClusterTol - Math.min(10, refs.length),
    ),
    edgeCover: HEURISTIC.roomEdgeCover,
    minStrongEdges: HEURISTIC.roomMinStrongEdges,
    minLineLenRatio: HEURISTIC.roomMinLineLenRatio,
    minLineLenPx: Math.max(
      18,
      Math.round(HEURISTIC.roomMinLineLenPx * scale),
    ),
    targetAreaRatio: medArea,
  };
}

function candIoU(a: RoomCand, b: RoomCand): number {
  const ix = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX));
  const iy = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));
  const inter = ix * iy;
  if (inter <= 0) return 0;
  return inter / (a.area + b.area - inter);
}

function candContainment(inner: RoomCand, outer: RoomCand): number {
  const ix = Math.max(
    0,
    Math.min(inner.maxX, outer.maxX) - Math.max(inner.minX, outer.minX),
  );
  const iy = Math.max(
    0,
    Math.min(inner.maxY, outer.maxY) - Math.max(inner.minY, outer.minY),
  );
  const inter = ix * iy;
  return inter / Math.max(1, inner.area);
}

/**
 * 軸對齊房間候選（紫識別／綠空間共用）。
 * 偏好邊覆蓋佳、尺度接近對照的框；抑制碎塊與過大誤區。
 */
function findOrthoRoomCandidates(
  lines: LineCandidate[],
  width: number,
  height: number,
  params: RoomFindParams,
  clip?: { minX: number; minY: number; maxX: number; maxY: number },
): RoomCand[] {
  const minLen = Math.max(
    params.minLineLenPx,
    Math.floor(Math.min(width, height) * params.minLineLenRatio),
  );
  const structural = lines.filter((l) => lineLen(l) >= minLen);
  const hLines = structural.filter((l) => l.orient === "h");
  const vLines = structural.filter((l) => l.orient === "v");
  if (hLines.length < 2 || vLines.length < 2) return [];

  let ys = clusterAxes(
    hLines.map((l) => l.y1),
    params.clusterTol,
  );
  let xs = clusterAxes(
    vLines.map((l) => l.x1),
    params.clusterTol,
  );
  if (clip) {
    ys = ys.filter((y) => y >= clip.minY - 2 && y <= clip.maxY + 2);
    xs = xs.filter((x) => x >= clip.minX - 2 && x <= clip.maxX + 2);
  }
  if (ys.length < 2 || xs.length < 2) return [];

  const pageArea = width * height;
  const minSide = Math.min(width, height) * params.minSideRatio;
  const cands: RoomCand[] = [];
  const coverTol = params.clusterTol + 4;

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
          if (clip) {
            const cx = (minX + maxX) / 2;
            const cy = (minY + maxY) / 2;
            if (
              cx < clip.minX ||
              cx > clip.maxX ||
              cy < clip.minY ||
              cy > clip.maxY
            ) {
              continue;
            }
          }
          const area = (maxX - minX) * (maxY - minY);
          const ratio = area / pageArea;
          if (ratio < params.minAreaRatio || ratio > params.maxAreaRatio) {
            continue;
          }
          const top = edgeCoverage("h", minY, minX, maxX, hLines, coverTol);
          const bottom = edgeCoverage("h", maxY, minX, maxX, hLines, coverTol);
          const left = edgeCoverage("v", minX, minY, maxY, vLines, coverTol);
          const right = edgeCoverage("v", maxX, minY, maxY, vLines, coverTol);
          const edges = [top, bottom, left, right];
          const strong = edges.filter((c) => c >= params.edgeCover).length;
          if (strong < params.minStrongEdges) continue;
          const coverSum = edges.reduce((s, c) => s + c, 0);
          // 尺度貼近對照中位；邊覆蓋權重大，面積權重小（避免過大誤區得分高）
          let scaleFit = 1;
          if (params.targetAreaRatio != null && params.targetAreaRatio > 0) {
            const rel = ratio / params.targetAreaRatio;
            scaleFit = rel >= 1 ? 1 / rel : rel;
            scaleFit = Math.max(0.25, Math.min(1, scaleFit));
          } else {
            // 無對照：中段面積略加分，極大框降分
            const mid = Math.sqrt(
              params.minAreaRatio * params.maxAreaRatio,
            );
            const rel = ratio / Math.max(mid, 1e-6);
            scaleFit = rel >= 1 ? 1 / Math.min(rel, 3) : rel;
            scaleFit = Math.max(0.3, Math.min(1, scaleFit));
          }
          const score =
            (0.55 * (coverSum / 4) + 0.25 * (strong / 4) + 0.2 * scaleFit) *
            (0.85 + 0.15 * scaleFit);
          cands.push({
            minX,
            minY,
            maxX,
            maxY,
            area,
            coverSum,
            strong,
            score,
          });
        }
      }
    }
  }

  cands.sort(
    (a, b) =>
      b.score - a.score || b.strong - a.strong || a.area - b.area,
  );
  const picked: RoomCand[] = [];
  for (const c of cands) {
    let suppressed = false;
    for (const p of picked) {
      const iou = candIoU(c, p);
      if (iou >= HEURISTIC.roomOverlapIoU) {
        suppressed = true;
        break;
      }
      // 大框幾乎包住已選小框 → 視為過大誤區
      if (
        c.area > p.area * 1.35 &&
        candContainment(p, c) >= HEURISTIC.roomContainIoU
      ) {
        suppressed = true;
        break;
      }
      // 新框是碎塊且幾乎被已選框包住
      if (
        c.area < p.area * 0.75 &&
        candContainment(c, p) >= HEURISTIC.roomContainIoU &&
        c.score <= p.score
      ) {
        suppressed = true;
        break;
      }
    }
    if (!suppressed) picked.push(c);
    if (picked.length >= params.maxRooms) break;
  }
  picked.sort((a, b) => a.minY - b.minY || a.minX - b.minX);
  return picked;
}

function roomsToPolygons(
  rooms: RoomCand[],
  invScale: number,
  kind: "recognition" | "group",
  labelPrefix: string,
): FloorPolygon[] {
  return rooms.map((c, i) => ({
    id: newId(),
    kind,
    points: [
      { x: c.minX * invScale, y: c.minY * invScale },
      { x: c.maxX * invScale, y: c.minY * invScale },
      { x: c.maxX * invScale, y: c.maxY * invScale },
      { x: c.minX * invScale, y: c.maxY * invScale },
    ] satisfies Point[],
    draft: kind === "recognition",
    autoGenerated: kind === "group" ? true : undefined,
    userNamed: kind === "group" ? false : undefined,
    locked: false,
    label: `${labelPrefix} ${i + 1}`,
  }));
}

function fallbackRecognitionRegion(
  lines: LineCandidate[],
  width: number,
  height: number,
  invScale: number,
  minAreaRatio: number,
): FloorPolygon | null {
  const minLen = Math.max(
    HEURISTIC.roomMinLineLenPx,
    Math.floor(Math.min(width, height) * HEURISTIC.roomMinLineLenRatio),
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
  if (ratio > HEURISTIC.fallbackMaxAreaRatio || ratio < minAreaRatio * 0.5) {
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
    label: "識別區 1",
  };
}

function analyzePlanImage(
  image: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
): {
  merged: LineCandidate[];
  smallW: number;
  smallH: number;
  scale: number;
  inv: number;
} | null {
  const canvas = document.createElement("canvas");
  canvas.width = sourceWidth;
  canvas.height = sourceHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0, sourceWidth, sourceHeight);
  const full = ctx.getImageData(0, 0, sourceWidth, sourceHeight);
  const { data: small, scale } = downsample(full, HEURISTIC.maxSide);
  const gray = toGray(small);
  const mag = sobelMagnitude(gray, small.width, small.height);
  const thr = Math.max(
    HEURISTIC.minEdgeMag,
    percentile(mag, HEURISTIC.edgePercentile),
  );
  const raw = extractOrthoLines(mag, small.width, small.height, thr);
  const merged = mergeAndLink(raw);
  return {
    merged,
    smallW: small.width,
    smallH: small.height,
    scale,
    inv: 1 / scale,
  };
}

export async function runLocalAutoDraft(
  image: CanvasImageSource,
  opts: {
    /** 保留參數相容呼叫端；步驟1不產牆 */
    wallHeightM: number;
    sourceWidth: number;
    sourceHeight: number;
    lockedRegions?: FloorPolygon[];
    /** 已標綠框：本機對照尺度／邊界（不上傳） */
    referenceSpaces?: FloorPolygon[];
  },
): Promise<AutoDraftResult> {
  void opts.wallHeightM;
  const analyzed = analyzePlanImage(
    image,
    opts.sourceWidth,
    opts.sourceHeight,
  );
  if (!analyzed) {
    return { walls: [], floors: [], note: "無法讀取影像像素" };
  }
  const { merged, smallW, smallH, scale, inv } = analyzed;

  const locked = (opts.lockedRegions ?? []).filter(
    (f) => isRecognitionFloor(f) && f.locked && f.points.length >= 3,
  );

  // 步驟 1：僅紫識別區（不寫綠框、不產牆）
  let floors: FloorPolygon[];
  let calibrated = false;
  if (locked.length > 0) {
    floors = locked.map((f) => ({
      ...f,
      kind: "recognition" as const,
      locked: true,
    }));
  } else {
    const params = calibrateRoomParams(
      opts.referenceSpaces,
      opts.sourceWidth,
      opts.sourceHeight,
      scale,
    );
    calibrated = (opts.referenceSpaces?.length ?? 0) > 0;
    let rooms = findOrthoRoomCandidates(merged, smallW, smallH, params);
    if (rooms.length === 0) {
      // 放寬邊條件再試，仍維持面積帶（防過大／碎塊）
      rooms = findOrthoRoomCandidates(merged, smallW, smallH, {
        ...params,
        minStrongEdges: Math.max(2, params.minStrongEdges - 1),
        edgeCover: Math.max(0.28, params.edgeCover - 0.08),
      });
    }
    floors = roomsToPolygons(rooms, inv, "recognition", "識別區");
    if (floors.length === 0) {
      const one = fallbackRecognitionRegion(
        merged,
        smallW,
        smallH,
        inv,
        params.minAreaRatio,
      );
      floors = one ? [one] : [];
    }
  }

  const regionNote =
    locked.length > 0
      ? `步驟1：保留 ${locked.length} 個鎖定紫識別區`
      : `步驟1：產生 ${floors.length} 個紫識別區（房間尺度${calibrated ? "／已依綠框校準" : ""}，可微調）`;

  return {
    walls: [],
    floors,
    note: `${regionNote}。接著步驟2：從辨識區產生空間或「＋空間」手繪；步驟3：依空間建牆或「＋牆線」。`,
  };
}

/**
 * 步驟 2：在紫識別區內以同一啟發式切房間尺度綠框。
 * 有已標綠框時校準尺度；切不到時退回「識別區→單空間」相容行為。
 */
export async function runLocalSpacesFromRecognition(
  image: CanvasImageSource,
  opts: {
    sourceWidth: number;
    sourceHeight: number;
    recognition: FloorPolygon[];
    referenceSpaces?: FloorPolygon[];
  },
): Promise<{ spaces: FloorPolygon[]; note: string; usedHeuristic: boolean }> {
  const recognition = opts.recognition.filter(
    (f) => isRecognitionFloor(f) && f.points.length >= 3,
  );
  if (recognition.length === 0) {
    return {
      spaces: [],
      note: "尚無紫識別區",
      usedHeuristic: false,
    };
  }
  const analyzed = analyzePlanImage(
    image,
    opts.sourceWidth,
    opts.sourceHeight,
  );
  if (!analyzed) {
    return {
      spaces: [],
      note: "無法讀取影像像素",
      usedHeuristic: false,
    };
  }
  const { merged, smallW, smallH, scale, inv } = analyzed;
  const params = calibrateRoomParams(
    opts.referenceSpaces,
    opts.sourceWidth,
    opts.sourceHeight,
    scale,
  );
  const allRooms: RoomCand[] = [];
  for (const region of recognition) {
    const bb = polygonBBox(region.points);
    if (!bb) continue;
    const clip = {
      minX: bb.minX * scale,
      minY: bb.minY * scale,
      maxX: bb.maxX * scale,
      maxY: bb.maxY * scale,
    };
    let rooms = findOrthoRoomCandidates(
      merged,
      smallW,
      smallH,
      params,
      clip,
    );
    if (rooms.length === 0) {
      rooms = findOrthoRoomCandidates(
        merged,
        smallW,
        smallH,
        {
          ...params,
          minStrongEdges: Math.max(2, params.minStrongEdges - 1),
          edgeCover: Math.max(0.28, params.edgeCover - 0.08),
        },
        clip,
      );
    }
    if (rooms.length === 0) {
      // 該識別區切不出房間：整區當一空間（相容舊行為）
      allRooms.push({
        minX: clip.minX,
        minY: clip.minY,
        maxX: clip.maxX,
        maxY: clip.maxY,
        area: (clip.maxX - clip.minX) * (clip.maxY - clip.minY),
        coverSum: 0,
        strong: 0,
        score: 0,
      });
    } else {
      allRooms.push(...rooms);
    }
  }
  // 跨識別區再去重
  allRooms.sort((a, b) => b.score - a.score || a.area - b.area);
  const deduped: RoomCand[] = [];
  for (const c of allRooms) {
    const hit = deduped.some(
      (p) => candIoU(c, p) >= HEURISTIC.roomOverlapIoU,
    );
    if (!hit) deduped.push(c);
  }
  deduped.sort((a, b) => a.minY - b.minY || a.minX - b.minX);
  const spaces = roomsToPolygons(deduped, inv, "group", "空間");
  const calibrated = (opts.referenceSpaces?.length ?? 0) > 0;
  return {
    spaces,
    usedHeuristic: true,
    note: `步驟2：在識別區內產生 ${spaces.length} 個空間（房間尺度${calibrated ? "／已依既有綠框校準" : ""}）`,
  };
}
