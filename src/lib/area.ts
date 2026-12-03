import {
  isDrawingMetaComplete,
  metersPerPixelFromMeta,
  resolveScaleSource,
} from "./drawing-meta";
import { resolveCoordSize } from "./page-align";
import type {
  AnnotationRecord,
  AreaSummary,
  FloorPlanRecord,
  FloorPolygon,
  Point,
  RegionFloorArea,
  ScaleCalibration,
  WallSegment,
} from "./types";
import { m2ToPing } from "./units";

/** 牆線端點吸附格（影像 px）；用於閉合偵測 */
const WALL_LOOP_SNAP_PX = 12;
const WALL_LOOP_MAX_VERTICES = 32;
const WALL_LOOP_SEARCH_STEPS = 8000;

export function distancePx(a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.hypot(dx, dy);
}

export function polylineLengthPx(points: Point[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += distancePx(points[i - 1], points[i]);
  }
  return len;
}

/** Shoelace formula；回傳絕對面積（像素²） */
export function polygonAreaPx2(points: Point[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    sum += points[i].x * points[j].y - points[j].x * points[i].y;
  }
  return Math.abs(sum) / 2;
}

export function metersPerPixel(scale?: ScaleCalibration): number | null {
  if (!scale || scale.realMeters <= 0) return null;
  const px = distancePx(scale.p1, scale.p2);
  if (px <= 0) return null;
  return scale.realMeters / px;
}

/** 手動比例尺優先；否則用紙幅＋繪圖比例（座標系優先用基準頁尺寸） */
export function resolveMetersPerPixel(
  plan: Pick<
    FloorPlanRecord,
    | "scale"
    | "drawingMeta"
    | "pageWidth"
    | "pageHeight"
    | "coordWidth"
    | "coordHeight"
  >,
): number | null {
  const source = resolveScaleSource(plan);
  if (source === "manual") return metersPerPixel(plan.scale);
  const coord = resolveCoordSize(plan);
  if (source === "drawingMeta" && isDrawingMetaComplete(plan.drawingMeta) && coord) {
    return metersPerPixelFromMeta(
      plan.drawingMeta,
      coord.width,
      coord.height,
    );
  }
  return null;
}

/** 僅由圖面比例推算的牆段長度（公尺）；無比例時回 null */
export function wallScaledLengthM(
  wall: WallSegment,
  mPerPx: number | null,
): number | null {
  if (mPerPx == null) return null;
  const px = polylineLengthPx(wall.points);
  if (!(px > 0)) return 0;
  return px * mPerPx;
}

/**
 * 牆段確認長度（公尺）：有 lengthOverrideM 則用覆寫，否則用比例推算。
 * 無比例且無覆寫時回 null（面積暫為 0）。
 */
export function wallLengthM(
  wall: WallSegment,
  mPerPx: number | null,
): number | null {
  if (wall.lengthOverrideM != null && wall.lengthOverrideM > 0) {
    return wall.lengthOverrideM;
  }
  return wallScaledLengthM(wall, mPerPx);
}

export function wallAreaM2(
  wall: WallSegment,
  mPerPx: number | null,
): number {
  const lenM = wallLengthM(wall, mPerPx);
  if (lenM == null) return 0;
  return lenM * wall.heightM;
}

/** 點到線段最短距離（像素） */
export function distPointToSegmentPx(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 0) return distancePx(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return distancePx(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/** 點到折線最短距離（像素） */
export function distPointToPolylinePx(p: Point, points: Point[]): number {
  if (points.length === 0) return Infinity;
  if (points.length === 1) return distancePx(p, points[0]);
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    best = Math.min(best, distPointToSegmentPx(p, points[i - 1], points[i]));
  }
  return best;
}

/** 選取命中牆段（影像座標）；thresholdPx 為影像像素容差 */
export function hitTestWall(
  walls: WallSegment[],
  p: Point,
  thresholdPx: number,
  opts?: { includeAlignGuides?: boolean },
): WallSegment | null {
  let best: WallSegment | null = null;
  let bestDist = thresholdPx;
  for (const w of walls) {
    if (w.points.length < 2) continue;
    if (w.alignGuide && !opts?.includeAlignGuides) continue;
    const d = distPointToPolylinePx(p, w.points);
    if (d <= bestDist) {
      bestDist = d;
      best = w;
    }
  }
  return best;
}

/** 內容牆（排除對齊輔助線） */
export function contentWalls(walls: WallSegment[]): WallSegment[] {
  return walls.filter((w) => !w.alignGuide);
}

/** 清除對齊輔助線，保留內容牆 */
export function stripAlignGuides(
  annotation: AnnotationRecord,
): AnnotationRecord {
  return {
    ...annotation,
    walls: contentWalls(annotation.walls),
    updatedAt: Date.now(),
  };
}

/** 命中牆段頂點（用於拖曳修改端點） */
export function hitTestWallVertex(
  wall: WallSegment,
  p: Point,
  thresholdPx: number,
): number | null {
  let best: number | null = null;
  let bestDist = thresholdPx;
  for (let i = 0; i < wall.points.length; i++) {
    const d = distancePx(p, wall.points[i]);
    if (d <= bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

/** 點是否在多邊形內（含邊界；ray casting） */
export function pointInPolygon(p: Point, points: Point[]): boolean {
  if (points.length < 3) return false;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i].x;
    const yi = points[i].y;
    const xj = points[j].x;
    const yj = points[j].y;
    const denom = yj - yi || 1e-12;
    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / denom + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** 封閉多邊形邊距（含最後一點連回起點） */
export function distPointToPolygonEdgePx(p: Point, points: Point[]): number {
  if (points.length < 2) return Infinity;
  let best = Infinity;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    best = Math.min(best, distPointToSegmentPx(p, a, b));
  }
  return best;
}

export type FloorHandle =
  | { kind: "vertex"; index: number }
  | { kind: "edge"; index: number };

/** 命中地板頂點或邊中點控制點（影像座標）；已鎖定綠框不可控 */
export function hitTestFloorHandle(
  floor: FloorPolygon,
  p: Point,
  thresholdPx: number,
): FloorHandle | null {
  if (floor.locked) return null;
  const pts = floor.points;
  if (pts.length < 2) return null;
  let bestVertex: { index: number; dist: number } | null = null;
  for (let i = 0; i < pts.length; i++) {
    const d = distancePx(p, pts[i]);
    if (d <= thresholdPx && (!bestVertex || d < bestVertex.dist)) {
      bestVertex = { index: i, dist: d };
    }
  }
  if (bestVertex) return { kind: "vertex", index: bestVertex.index };

  let bestEdge: { index: number; dist: number } | null = null;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const d = distancePx(p, mid);
    if (d <= thresholdPx && (!bestEdge || d < bestEdge.dist)) {
      bestEdge = { index: i, dist: d };
    }
  }
  if (bestEdge) return { kind: "edge", index: bestEdge.index };
  return null;
}

/**
 * 選取命中地板（由上到下／後畫優先）。
 * 優先邊線容差，其次點在多邊形內；**已鎖定者略過**。
 */
export function hitTestFloor(
  floors: FloorPolygon[],
  p: Point,
  edgeThresholdPx: number,
): FloorPolygon | null {
  for (let i = floors.length - 1; i >= 0; i--) {
    const f = floors[i];
    if (f.locked) continue;
    if (f.points.length < 3) continue;
    if (distPointToPolygonEdgePx(p, f.points) <= edgeThresholdPx) return f;
    if (pointInPolygon(p, f.points)) return f;
  }
  return null;
}

export function floorBoundingBox(points: Point[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} | null {
  if (points.length === 0) return null;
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

/** 綠框頂邊右側「鎖定」按鈕（影像座標） */
export function floorLockButtonRect(
  floor: FloorPolygon,
  zoom: number,
): { x: number; y: number; w: number; h: number } | null {
  if (floor.locked || floor.points.length < 3) return null;
  const box = floorBoundingBox(floor.points);
  if (!box) return null;
  const w = 52 / zoom;
  const h = 22 / zoom;
  const pad = 6 / zoom;
  return {
    x: box.maxX - w - pad,
    y: box.minY - h / 2,
    w,
    h,
  };
}

export function hitTestFloorLockButton(
  floor: FloorPolygon,
  p: Point,
  zoom: number,
): boolean {
  const r = floorLockButtonRect(floor, zoom);
  if (!r) return false;
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

/** 線段是否落在任一鎖定綠框內（端點或中點） */
export function wallInLockedRegions(
  wall: Pick<WallSegment, "points">,
  locked: FloorPolygon[],
): boolean {
  if (locked.length === 0) return true;
  if (wall.points.length < 2) return false;
  const samples: Point[] = [];
  for (let i = 0; i < wall.points.length; i++) {
    samples.push(wall.points[i]);
    if (i > 0) {
      const a = wall.points[i - 1];
      const b = wall.points[i];
      samples.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
  }
  return samples.some((p) =>
    locked.some((f) => f.points.length >= 3 && pointInPolygon(p, f.points)),
  );
}

/** 平移多邊形全部頂點 */
export function translatePolygon(points: Point[], dx: number, dy: number): Point[] {
  return points.map((pt) => ({ x: pt.x + dx, y: pt.y + dy }));
}

/** 拉動單一邊：近似軸對齊時只沿法向移動兩端點 */
export function movePolygonEdge(
  points: Point[],
  edgeIndex: number,
  dx: number,
  dy: number,
): Point[] {
  const n = points.length;
  if (n < 2 || edgeIndex < 0 || edgeIndex >= n) return points;
  const i0 = edgeIndex;
  const i1 = (edgeIndex + 1) % n;
  const a = points[i0];
  const b = points[i1];
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const next = points.map((pt) => ({ ...pt }));
  if (Math.abs(ex) >= Math.abs(ey) * 3) {
    next[i0] = { x: a.x, y: a.y + dy };
    next[i1] = { x: b.x, y: b.y + dy };
  } else if (Math.abs(ey) >= Math.abs(ex) * 3) {
    next[i0] = { x: a.x + dx, y: a.y };
    next[i1] = { x: b.x + dx, y: b.y };
  } else {
    next[i0] = { x: a.x + dx, y: a.y + dy };
    next[i1] = { x: b.x + dx, y: b.y + dy };
  }
  return next;
}

/** 避免拉成退化多邊形（面積過小或邊過短） */
export function isPolygonEditable(points: Point[], minSidePx = 8): boolean {
  if (points.length < 3) return false;
  if (polygonAreaPx2(points) < minSidePx * minSidePx) return false;
  for (let i = 0; i < points.length; i++) {
    if (distancePx(points[i], points[(i + 1) % points.length]) < minSidePx) {
      return false;
    }
  }
  return true;
}

/** @deprecated 框本身不計地板；保留給少數呼叫端相容 */
export function floorAreaM2(
  floor: FloorPolygon,
  mPerPx: number | null,
): number {
  if (mPerPx == null) return 0;
  const px2 = polygonAreaPx2(floor.points);
  return px2 * mPerPx * mPerPx;
}

function snapKey(p: Point, snap: number): string {
  const x = Math.round(p.x / snap) * snap;
  const y = Math.round(p.y / snap) * snap;
  return `${x},${y}`;
}

/**
 * 由牆線段組最大閉合環（端點吸附）。
 * 單段已閉合折線優先；否則在吸附圖上找面積最大簡單環。
 */
export function closedPolygonFromWalls(
  walls: WallSegment[],
  snapPx = WALL_LOOP_SNAP_PX,
): Point[] | null {
  if (walls.length === 0) return null;

  let best: Point[] | null = null;
  let bestArea = 0;

  for (const w of walls) {
    if (w.points.length < 3) continue;
    const first = w.points[0];
    const last = w.points[w.points.length - 1];
    if (distancePx(first, last) <= snapPx) {
      const poly =
        distancePx(first, last) < 1e-6
          ? w.points.slice(0, -1)
          : w.points.slice();
      if (poly.length >= 3) {
        const a = polygonAreaPx2(poly);
        if (a > bestArea) {
          bestArea = a;
          best = poly;
        }
      }
    }
  }

  const nodes = new Map<string, Point>();
  const nodeHits = new Map<string, number>();
  const adj = new Map<string, string[]>();

  function addNode(p: Point): string {
    const k = snapKey(p, snapPx);
    const n = (nodeHits.get(k) ?? 0) + 1;
    nodeHits.set(k, n);
    const prev = nodes.get(k);
    if (!prev) nodes.set(k, { x: p.x, y: p.y });
    else {
      nodes.set(k, {
        x: prev.x + (p.x - prev.x) / n,
        y: prev.y + (p.y - prev.y) / n,
      });
    }
    return k;
  }

  function addEdge(a: string, b: string) {
    if (a === b) return;
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a)!.push(b);
    adj.get(b)!.push(a);
  }

  for (const w of walls) {
    for (let i = 1; i < w.points.length; i++) {
      addEdge(addNode(w.points[i - 1]), addNode(w.points[i]));
    }
  }

  const keys = [...nodes.keys()];
  for (const start of keys) {
    const stack: { node: string; path: string[]; parent: string | null }[] = [
      { node: start, path: [start], parent: null },
    ];
    let steps = 0;
    while (stack.length > 0 && steps < WALL_LOOP_SEARCH_STEPS) {
      steps += 1;
      const cur = stack.pop()!;
      const neighbors = adj.get(cur.node) ?? [];
      for (const next of neighbors) {
        if (next === cur.parent) continue;
        if (next === start && cur.path.length >= 3) {
          const poly = cur.path.map((k) => nodes.get(k)!);
          const a = polygonAreaPx2(poly);
          if (a > bestArea) {
            bestArea = a;
            best = poly;
          }
          continue;
        }
        if (cur.path.includes(next)) continue;
        if (cur.path.length >= WALL_LOOP_MAX_VERTICES) continue;
        stack.push({
          node: next,
          path: [...cur.path, next],
          parent: cur.node,
        });
      }
    }
  }

  return bestArea > 1 ? best : null;
}

/** 落在單一鎖定區域內的內容牆（用於分組） */
export function wallsInRegion(
  walls: WallSegment[],
  region: FloorPolygon,
): WallSegment[] {
  if (region.points.length < 3) return [];
  return walls.filter(
    (w) => !w.alignGuide && wallInLockedRegions(w, [region]),
  );
}

/**
 * 鎖定區域地板：只認區內牆線閉合面積；框僅分組容器。
 */
export function computeLockedRegionFloorAreas(
  floors: FloorPolygon[],
  walls: WallSegment[],
  mPerPx: number | null,
): RegionFloorArea[] {
  const locked = floors.filter((f) => f.locked && f.points.length >= 3);
  return locked.map((floor, index) => {
    const group = wallsInRegion(walls, floor);
    const poly = closedPolygonFromWalls(group);
    const closed = poly != null && poly.length >= 3;
    const px2 = closed ? polygonAreaPx2(poly!) : 0;
    const areaM2 = mPerPx != null && closed ? px2 * mPerPx * mPerPx : 0;
    return {
      floorId: floor.id,
      label: floor.label ?? `區域 ${index + 1}`,
      wallCount: group.length,
      closed,
      areaM2,
      areaPing: m2ToPing(areaM2),
    };
  });
}

export function computeAreaSummary(
  annotation: Pick<AnnotationRecord, "walls" | "floors" | "overrides">,
  planOrScale:
    | Pick<
        FloorPlanRecord,
        | "scale"
        | "drawingMeta"
        | "pageWidth"
        | "pageHeight"
        | "coordWidth"
        | "coordHeight"
      >
    | ScaleCalibration
    | undefined,
  /** 僅計入已確認（非 draft）標註；draft 仍可選擇計入 */
  includeDraft = false,
): AreaSummary {
  let mPerPx: number | null = null;
  if (planOrScale && "p1" in planOrScale && "p2" in planOrScale) {
    mPerPx = metersPerPixel(planOrScale);
  } else if (planOrScale) {
    mPerPx = resolveMetersPerPixel(planOrScale);
  }
  const walls = (includeDraft
    ? annotation.walls
    : annotation.walls.filter((w) => !w.draft)
  ).filter((w) => !w.alignGuide);
  const floors = includeDraft
    ? annotation.floors
    : annotation.floors.filter((f) => !f.draft);

  let interiorWallM2 = 0;
  let exteriorWallM2 = 0;
  for (const w of walls) {
    const a = wallAreaM2(w, mPerPx);
    if (w.kind === "interior") interiorWallM2 += a;
    else exteriorWallM2 += a;
  }

  // 地板：僅鎖定區域＋牆線閉合；框面積不計
  const regions = computeLockedRegionFloorAreas(floors, walls, mPerPx);
  let floorM2 = regions
    .filter((r) => r.closed)
    .reduce((sum, r) => sum + r.areaM2, 0);

  const o = annotation.overrides ?? {};
  const usedOverrides = {
    interiorWall: o.interiorWallM2 != null,
    exteriorWall: o.exteriorWallM2 != null,
    floor: o.floorM2 != null,
  };

  if (usedOverrides.interiorWall) interiorWallM2 = o.interiorWallM2!;
  if (usedOverrides.exteriorWall) exteriorWallM2 = o.exteriorWallM2!;
  if (usedOverrides.floor) floorM2 = o.floorM2!;

  return {
    interiorWallM2,
    exteriorWallM2,
    floorM2,
    interiorWallPing: m2ToPing(interiorWallM2),
    exteriorWallPing: m2ToPing(exteriorWallM2),
    floorPing: m2ToPing(floorM2),
    regions,
    usedOverrides,
  };
}

export function areaByKind(
  summary: AreaSummary,
  kind: "interiorWall" | "exteriorWall" | "floor",
): number {
  if (kind === "interiorWall") return summary.interiorWallM2;
  if (kind === "exteriorWall") return summary.exteriorWallM2;
  return summary.floorM2;
}
