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
  FloorPolygonKind,
  Point,
  RegionFloorArea,
  ScaleCalibration,
  SpaceWallGroup,
  WallSegment,
} from "./types";
import { m2ToPing, newId } from "./units";

/**
 * 閉合環偵測參數。
 * 根因：僅用格點 snap 時，近距端點若落在相鄰格（例 20px 缺口）不會合併 → 房間明明「視覺閉合」卻無綠框。
 * 改以端點距離叢集（ENDPOINT_JOIN_PX）銜接後再建圖。
 */
const WALL_LOOP_SNAP_PX = 24;
/** 牆端點互相吸附距離（影像 px）；CAD 辨識牆常見 10–60px 角落缺口 */
const ENDPOINT_JOIN_PX = 64;
const WALL_LOOP_MAX_VERTICES = 48;
const WALL_LOOP_SEARCH_STEPS = 24000;
/** 綠框上限：寧少勿碎 */
const WALL_LOOP_MAX_GROUPS = 5;
/** 絕對最小面積（px²） */
const WALL_LOOP_MIN_AREA_PX2 = 8000;
/** 相對牆線包圍盒面積下限（拒碎小環） */
const WALL_LOOP_MIN_AREA_RATIO = 0.06;
const POLY_IOU_MATCH = 0.5;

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

/** 手動比例尺優先；否則用紙幅＋繪圖比例（座標系優先用全案共用尺寸） */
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

/** 拉動單一邊：近似軸對齊時只沿法向移動兩端點（紫辨識區等） */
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

/** 在邊 index→index+1 之間插入頂點（任意多邊形增點） */
export function insertPolygonVertex(
  points: Point[],
  edgeIndex: number,
  point: Point,
): Point[] {
  const n = points.length;
  if (n < 2 || edgeIndex < 0 || edgeIndex >= n) return points;
  const next = points.map((pt) => ({ ...pt }));
  next.splice(edgeIndex + 1, 0, { x: point.x, y: point.y });
  return next;
}

/** 刪除多邊形頂點；少於 3 點時回傳原陣列 */
export function removePolygonVertex(
  points: Point[],
  index: number,
): Point[] {
  if (points.length <= 3) return points;
  if (index < 0 || index >= points.length) return points;
  return points.filter((_, i) => i !== index);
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

/** 框種類（舊資料無 kind → 視為紫辨識區） */
export function floorKindOf(floor: FloorPolygon): FloorPolygonKind {
  return floor.kind ?? "recognition";
}

export function isRecognitionFloor(floor: FloorPolygon): boolean {
  return floorKindOf(floor) === "recognition";
}

export function isGroupFloor(floor: FloorPolygon): boolean {
  return floorKindOf(floor) === "group";
}

/** 包圍盒 IoU（群組匹配／去重） */
export function polygonBBoxIoU(a: Point[], b: Point[]): number {
  const A = floorBoundingBox(a);
  const B = floorBoundingBox(b);
  if (!A || !B) return 0;
  const ix = Math.max(0, Math.min(A.maxX, B.maxX) - Math.max(A.minX, B.minX));
  const iy = Math.max(0, Math.min(A.maxY, B.maxY) - Math.max(A.minY, B.minY));
  const inter = ix * iy;
  if (inter <= 0) return 0;
  const areaA = Math.max(1, (A.maxX - A.minX) * (A.maxY - A.minY));
  const areaB = Math.max(1, (B.maxX - B.minX) * (B.maxY - B.minY));
  return inter / (areaA + areaB - inter);
}

function normalizeCycleKey(keys: string[]): string {
  const n = keys.length;
  if (n === 0) return "";
  let best = keys.join("|");
  const sequences = [keys, [...keys].reverse()];
  for (const seq of sequences) {
    for (let i = 0; i < n; i++) {
      const rot = [...seq.slice(i), ...seq.slice(0, i)].join("|");
      if (rot < best) best = rot;
    }
  }
  return best;
}

/**
 * 將近距點叢集成節點（距離 ≤ joinPx），避免格點吸附漏接角落缺口。
 */
function clusterPointsByDistance(
  points: Point[],
  joinPx: number,
): { idOf: (p: Point) => string; nodes: Map<string, Point> } {
  const n = points.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  function find(i: number): number {
    let r = i;
    while (parent[r] !== r) r = parent[r];
    let x = i;
    while (parent[x] !== r) {
      const next = parent[x];
      parent[x] = r;
      x = next;
    }
    return r;
  }
  function unite(a: number, b: number) {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  }

  const join2 = joinPx * joinPx;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = points[i].x - points[j].x;
      const dy = points[i].y - points[j].y;
      if (dx * dx + dy * dy <= join2) unite(i, j);
    }
  }

  const clusters = new Map<number, Point[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const list = clusters.get(r);
    if (list) list.push(points[i]);
    else clusters.set(r, [points[i]]);
  }

  const nodes = new Map<string, Point>();
  const rootToId = new Map<number, string>();
  let seq = 0;
  for (const [root, pts] of clusters) {
    const id = `n${seq++}`;
    rootToId.set(root, id);
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    nodes.set(id, { x: cx, y: cy });
  }

  /** 將任意點對應到最近叢集（用於牆線折點） */
  function idOf(p: Point): string {
    let bestId = rootToId.get(find(0))!;
    let bestD = Infinity;
    for (const [root, pts] of clusters) {
      const id = rootToId.get(root)!;
      for (const q of pts) {
        const d = distancePx(p, q);
        if (d < bestD) {
          bestD = d;
          bestId = id;
        }
      }
      const node = nodes.get(id)!;
      const dCen = distancePx(p, node);
      if (dCen < bestD) {
        bestD = dCen;
        bestId = id;
      }
    }
    // 若距最近叢集仍過遠，自成新節點（不應發生於牆折點）
    if (bestD > joinPx * 1.25) {
      const id = `x${nodes.size}`;
      nodes.set(id, { x: p.x, y: p.y });
      return id;
    }
    return bestId;
  }

  return { idOf, nodes };
}

/**
 * 懸空端點投影到近距牆段上（T 接／端點未落在折點時補邊）。
 */
function linkDanglingToSegments(
  content: WallSegment[],
  idOf: (p: Point) => string,
  nodes: Map<string, Point>,
  adj: Map<string, string[]>,
  joinPx: number,
) {
  function addEdge(a: string, b: string) {
    if (a === b) return;
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    if (!adj.get(a)!.includes(b)) adj.get(a)!.push(b);
    if (!adj.get(b)!.includes(a)) adj.get(b)!.push(a);
  }

  const endpoints: { wall: WallSegment; tip: Point; other: Point }[] = [];
  for (const w of content) {
    if (w.points.length < 2) continue;
    endpoints.push({
      wall: w,
      tip: w.points[0],
      other: w.points[1],
    });
    endpoints.push({
      wall: w,
      tip: w.points[w.points.length - 1],
      other: w.points[w.points.length - 2],
    });
  }

  for (const ep of endpoints) {
    const tipId = idOf(ep.tip);
    const degree = (adj.get(tipId) ?? []).length;
    if (degree >= 2) continue; // 已銜接

    let best: { t: number; point: Point; wall: WallSegment } | null = null;
    let bestD = joinPx;
    for (const w of content) {
      if (w === ep.wall) continue;
      for (let i = 1; i < w.points.length; i++) {
        const a = w.points[i - 1];
        const b = w.points[i];
        const hit = closestPointOnSegment(ep.tip, a, b);
        if (hit.dist < bestD) {
          bestD = hit.dist;
          best = { t: hit.t, point: hit.point, wall: w };
        }
      }
    }
    if (!best || best.t <= 0.02 || best.t >= 0.98) continue;
    // 在投影處插入虛擬節點並連邊
    const vid = `v${nodes.size}_${tipId}`;
    nodes.set(vid, best.point);
    addEdge(tipId, vid);
    // 將投影點接到該牆段兩端節點，形成可繞行路徑
    const aId = idOf(best.wall.points[0]);
    const bId = idOf(best.wall.points[best.wall.points.length - 1]);
    addEdge(vid, aId);
    addEdge(vid, bId);
  }
}

function closestPointOnSegment(
  p: Point,
  a: Point,
  b: Point,
): { point: Point; dist: number; t: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-9) {
    return { point: { ...a }, dist: distancePx(p, a), t: 0 };
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  const point = { x: a.x + t * dx, y: a.y + t * dy };
  return { point, dist: distancePx(p, point), t };
}

/**
 * 由牆線找出多個閉合環（綠框群組候選）。
 * 端點距離叢集＋吸附圖簡單環；以面積／IoU 去重。
 */
export function closedPolygonsFromWalls(
  walls: WallSegment[],
  joinPx = ENDPOINT_JOIN_PX,
): Point[][] {
  const content = walls.filter((w) => !w.alignGuide && w.points.length >= 2);
  if (content.length === 0) return [];

  // 牆線包圍盒：碎環相對面積門檻
  let contentMinX = Infinity;
  let contentMinY = Infinity;
  let contentMaxX = -Infinity;
  let contentMaxY = -Infinity;
  for (const w of content) {
    for (const p of w.points) {
      contentMinX = Math.min(contentMinX, p.x);
      contentMinY = Math.min(contentMinY, p.y);
      contentMaxX = Math.max(contentMaxX, p.x);
      contentMaxY = Math.max(contentMaxY, p.y);
    }
  }
  const contentArea = Math.max(
    1,
    (contentMaxX - contentMinX) * (contentMaxY - contentMinY),
  );
  const minLoopArea = Math.max(
    WALL_LOOP_MIN_AREA_PX2,
    contentArea * WALL_LOOP_MIN_AREA_RATIO,
  );

  const candidates: { poly: Point[]; area: number; key: string }[] = [];

  // 單段已閉合折線
  for (const w of content) {
    if (w.points.length < 3) continue;
    const first = w.points[0];
    const last = w.points[w.points.length - 1];
    if (distancePx(first, last) > joinPx) continue;
    const poly =
      distancePx(first, last) < 1e-6 ? w.points.slice(0, -1) : w.points.slice();
    if (poly.length < 3) continue;
    const area = polygonAreaPx2(poly);
    if (area < minLoopArea) continue;
    candidates.push({
      poly,
      area,
      key: `seg:${poly.map((p) => snapKey(p, WALL_LOOP_SNAP_PX)).join("|")}`,
    });
  }

  // 只叢集牆端點（避免平行雙線中段被合併）；折中點另對應近端點或獨立節點
  const endpoints: Point[] = [];
  for (const w of content) {
    endpoints.push(w.points[0], w.points[w.points.length - 1]);
  }
  const { idOf: idOfEndpoint, nodes } = clusterPointsByDistance(
    endpoints,
    joinPx,
  );
  let orphanSeq = 0;
  function idOf(p: Point): string {
    // 優先落在端點叢集
    let bestId: string | null = null;
    let bestD = joinPx;
    for (const [id, c] of nodes) {
      if (id.startsWith("v") || id.startsWith("x")) continue;
      const d = distancePx(p, c);
      if (d <= bestD) {
        bestD = d;
        bestId = id;
      }
    }
    if (bestId) return bestId;
    // 近端點集合中的原始端點（idOfEndpoint）
    const via = idOfEndpoint(p);
    const viaNode = nodes.get(via);
    if (viaNode && distancePx(p, viaNode) <= joinPx * 1.25) return via;
    const id = `m${orphanSeq++}`;
    nodes.set(id, { x: p.x, y: p.y });
    return id;
  }

  const adj = new Map<string, string[]>();

  function addEdge(a: string, b: string) {
    if (a === b) return;
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    if (!adj.get(a)!.includes(b)) adj.get(a)!.push(b);
    if (!adj.get(b)!.includes(a)) adj.get(b)!.push(a);
  }

  for (const w of content) {
    for (let i = 1; i < w.points.length; i++) {
      addEdge(idOf(w.points[i - 1]), idOf(w.points[i]));
    }
  }

  linkDanglingToSegments(content, idOf, nodes, adj, joinPx);

  const seen = new Set<string>();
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
          const key = normalizeCycleKey(cur.path);
          if (!seen.has(key)) {
            seen.add(key);
            const poly = cur.path.map((k) => nodes.get(k)!);
            const area = polygonAreaPx2(poly);
            if (area >= minLoopArea) {
              candidates.push({ poly, area, key });
            }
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

  // 先取較大環（減少碎綠框）；再以 IoU 去重，最後補中等房間
  candidates.sort((a, b) => b.area - a.area);
  const picked: Point[][] = [];
  for (const c of candidates) {
    if (picked.length >= WALL_LOOP_MAX_GROUPS) break;
    if (c.area < minLoopArea) continue;
    const overlaps = picked.some(
      (p) => polygonBBoxIoU(p, c.poly) >= POLY_IOU_MATCH,
    );
    if (overlaps) continue;
    picked.push(c.poly);
  }
  return picked;
}

/**
 * 由牆線段組最大閉合環（端點距離叢集）。
 */
export function closedPolygonFromWalls(
  walls: WallSegment[],
  joinPx = ENDPOINT_JOIN_PX,
): Point[] | null {
  const all = closedPolygonsFromWalls(walls, joinPx);
  if (all.length === 0) return null;
  let best = all[0];
  let bestArea = polygonAreaPx2(best);
  for (let i = 1; i < all.length; i++) {
    const a = polygonAreaPx2(all[i]);
    if (a > bestArea) {
      bestArea = a;
      best = all[i];
    }
  }
  return best;
}

/** 落在單一區域內的內容牆（用於分組／面積） */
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
 * 步驟 2：合併「從辨識產空間」結果。
 * 保留紫框、已鎖定／已命名／手動空間；替換未鎖定的 autoGenerated 空間。
 * `freshSpaces` 有值時用啟發式房間；否則退回識別區 1:1 複製（相容）。
 */
export function spacesFromRecognition(
  floors: FloorPolygon[],
  freshSpaces?: FloorPolygon[],
): {
  floors: FloorPolygon[];
  added: number;
} {
  const recognition = floors.filter(
    (f) => isRecognitionFloor(f) && f.points.length >= 3,
  );
  const keepGroups = floors.filter(
    (f) =>
      isGroupFloor(f) && (f.locked || f.userNamed || !f.autoGenerated),
  );
  const recognitionKept = floors.filter((f) => isRecognitionFloor(f));
  let n = keepGroups.length;
  const fresh: FloorPolygon[] =
    freshSpaces && freshSpaces.length > 0
      ? freshSpaces.map((s) => {
          n += 1;
          return {
            ...s,
            id: s.id || newId(),
            kind: "group" as const,
            draft: false,
            autoGenerated: true,
            userNamed: false,
            locked: false,
            label: s.label ?? `空間 ${n}`,
          };
        })
      : recognition.map((r) => {
          n += 1;
          return {
            id: newId(),
            kind: "group" as const,
            points: r.points.map((p) => ({ ...p })),
            draft: false,
            autoGenerated: true,
            userNamed: false,
            locked: false,
            label: r.label?.replace(/^識別區/, "空間") ?? `空間 ${n}`,
          };
        });
  return {
    floors: [...recognitionKept, ...keepGroups, ...fresh],
    added: fresh.length,
  };
}

/**
 * 「依空間建牆」啟發式：貼合已調／鎖定牆端點與共邊。
 * 可依本機既有牆長校準（不上傳）。
 */
export const WALL_BUILD = {
  /** 端點對端點視為同一角 */
  endpointTol: 18,
  /** 點到線距離：共線判定 */
  collinearTol: 14,
  /** 較短段被覆蓋的最小比例 → 視為同邊 */
  overlapMinRatio: 0.55,
  /** 兩端皆近則直接視為同邊（相容舊行為） */
  endpointsMatchTol: 16,
  minEdgePx: 3,
  /** 相對中位牆長：過短邊略過 */
  minEdgeLenFactor: 0.08,
} as const;

function wallEndpointsClose(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
  tol: number,
): boolean {
  return (
    (distancePx(a1, b1) <= tol && distancePx(a2, b2) <= tol) ||
    (distancePx(a1, b2) <= tol && distancePx(a2, b1) <= tol)
  );
}

function distPointToSeg(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-8) return distancePx(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return distancePx(p, { x: a.x + t * dx, y: a.y + t * dy });
}

function projectT(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-8) return 0;
  return ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
}

/** 兩段共線且投影重疊長度；非共線回 null */
function collinearOverlapLen(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
  collinearTol: number,
): number | null {
  if (
    distPointToSeg(b1, a1, a2) > collinearTol ||
    distPointToSeg(b2, a1, a2) > collinearTol
  ) {
    // 也允許以 b 為基準（短段貼長段）
    if (
      distPointToSeg(a1, b1, b2) > collinearTol ||
      distPointToSeg(a2, b1, b2) > collinearTol
    ) {
      return null;
    }
  }
  // 用較長段當軸
  const lenA = distancePx(a1, a2);
  const lenB = distancePx(b1, b2);
  const axis1 = lenA >= lenB ? a1 : b1;
  const axis2 = lenA >= lenB ? a2 : b2;
  const other1 = lenA >= lenB ? b1 : a1;
  const other2 = lenA >= lenB ? b2 : a2;
  if (
    distPointToSeg(other1, axis1, axis2) > collinearTol ||
    distPointToSeg(other2, axis1, axis2) > collinearTol
  ) {
    return null;
  }
  const t1 = projectT(other1, axis1, axis2);
  const t2 = projectT(other2, axis1, axis2);
  const lo = Math.max(0, Math.min(t1, t2));
  const hi = Math.min(1, Math.max(t1, t2));
  if (hi <= lo) return 0;
  return (hi - lo) * distancePx(axis1, axis2);
}

/** 兩牆段是否視為同一共邊（端點重合或共線重疊） */
export function wallsShareEdge(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
  opts: {
    endpointTol?: number;
    collinearTol?: number;
    overlapMinRatio?: number;
  } = {},
): boolean {
  const endpointTol = opts.endpointTol ?? WALL_BUILD.endpointsMatchTol;
  const collinearTol = opts.collinearTol ?? WALL_BUILD.collinearTol;
  const overlapMinRatio = opts.overlapMinRatio ?? WALL_BUILD.overlapMinRatio;
  if (wallEndpointsClose(a1, a2, b1, b2, endpointTol)) return true;
  const overlap = collinearOverlapLen(a1, a2, b1, b2, collinearTol);
  if (overlap == null) return false;
  const shorter = Math.min(distancePx(a1, a2), distancePx(b1, b2));
  if (shorter < 1) return false;
  return overlap / shorter >= overlapMinRatio;
}

function wallSegEndpoints(w: WallSegment): { a: Point; b: Point } | null {
  if (w.points.length < 2) return null;
  return { a: w.points[0], b: w.points[w.points.length - 1] };
}

/** 手動牆（無 spaceId）或定案牆：建牆時保留、並作端點對照 */
export function isWallReferenceKeep(wall: WallSegment): boolean {
  if (wall.alignGuide) return true;
  if (isWallSettled(wall)) return true;
  // 手動＋牆線常無 spaceId；即使未鎖也保留
  if (!wall.spaceId) return true;
  return false;
}

function medianNumber(nums: number[]): number {
  if (nums.length === 0) return 0;
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function calibrateWallBuild(
  existing: WallSegment[],
): {
  endpointTol: number;
  collinearTol: number;
  overlapMinRatio: number;
  minEdgePx: number;
} {
  const refs = existing.filter(
    (w) => !w.alignGuide && w.points.length >= 2 && isWallReferenceKeep(w),
  );
  const lens = refs
    .map((w) => {
      const e = wallSegEndpoints(w);
      return e ? distancePx(e.a, e.b) : 0;
    })
    .filter((n) => n > 1);
  const medLen = medianNumber(lens);
  // 近鄰端點距離中位 → 吸附／共線容差
  const pts: Point[] = [];
  for (const w of refs) {
    const e = wallSegEndpoints(w);
    if (!e) continue;
    pts.push(e.a, e.b);
  }
  const nearest: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    let best = Infinity;
    for (let j = 0; j < pts.length; j++) {
      if (i === j) continue;
      const d = distancePx(pts[i], pts[j]);
      if (d > 0.5 && d < best) best = d;
    }
    if (Number.isFinite(best) && best < 80) nearest.push(best);
  }
  const medGap = medianNumber(nearest);
  const endpointTol = Math.max(
    WALL_BUILD.endpointTol,
    Math.min(36, medGap > 0 ? medGap * 0.85 : WALL_BUILD.endpointTol),
  );
  const collinearTol = Math.max(
    WALL_BUILD.collinearTol,
    Math.min(28, endpointTol * 0.85),
  );
  const minEdgePx = Math.max(
    WALL_BUILD.minEdgePx,
    medLen > 0 ? medLen * WALL_BUILD.minEdgeLenFactor : WALL_BUILD.minEdgePx,
  );
  return {
    endpointTol,
    collinearTol,
    overlapMinRatio: WALL_BUILD.overlapMinRatio,
    minEdgePx,
  };
}

function snapPointToRefs(p: Point, refs: Point[], tol: number): Point {
  let best: Point | null = null;
  let bestD = tol;
  for (const r of refs) {
    const d = distancePx(p, r);
    if (d <= bestD) {
      bestD = d;
      best = r;
    }
  }
  return best ? { x: best.x, y: best.y } : { x: p.x, y: p.y };
}

function collectRefEndpoints(walls: WallSegment[]): Point[] {
  const out: Point[] = [];
  for (const w of walls) {
    const e = wallSegEndpoints(w);
    if (!e) continue;
    out.push(e.a, e.b);
  }
  return out;
}

/**
 * 步驟 3：依空間多邊形邊界建立周圍牆線（單一牆種），並寫入 `spaceId`。
 * **沒有空間 → 回傳空陣列，絕不憑空建牆。**
 * 對**全部**非草稿綠框建牆；端點吸附已鎖定／手動牆；共邊以共線重疊去重。
 * `existingWalls` 本機對照（不上傳）。
 */
export function wallsFromSpaceBoundaries(
  floors: FloorPolygon[],
  wallHeightM: number,
  existingWalls: WallSegment[] = [],
): WallSegment[] {
  const groups = floors.filter(
    (f) => isGroupFloor(f) && !f.draft && f.points.length >= 3,
  );
  // 硬規則：無對應空間就不建立牆面
  if (groups.length === 0) return [];

  const refs = existingWalls.filter(
    (w) => !w.alignGuide && w.points.length >= 2 && isWallReferenceKeep(w),
  );
  const cal = calibrateWallBuild(existingWalls);
  const refPts = collectRefEndpoints(refs);
  const shareOpts = {
    endpointTol: cal.endpointTol,
    collinearTol: cal.collinearTol,
    overlapMinRatio: cal.overlapMinRatio,
  };

  const walls: WallSegment[] = [];
  for (const space of groups) {
    const pts = space.points;
    for (let i = 0; i < pts.length; i++) {
      let a = pts[i];
      let b = pts[(i + 1) % pts.length];
      // 端點貼合已調／鎖定牆角點
      a = snapPointToRefs(a, refPts, cal.endpointTol);
      b = snapPointToRefs(b, refPts, cal.endpointTol);
      if (distancePx(a, b) < cal.minEdgePx) continue;

      // 已有參考牆覆蓋此邊 → 不重複產草稿
      const covered = refs.some((w) => {
        const e = wallSegEndpoints(w);
        if (!e) return false;
        return wallsShareEdge(a, b, e.a, e.b, shareOpts);
      });
      if (covered) continue;

      walls.push({
        id: newId(),
        kind: "interior",
        points: [
          { x: a.x, y: a.y },
          { x: b.x, y: b.y },
        ],
        heightM: wallHeightM,
        draft: true,
        spaceId: space.id,
        label: `${space.label ?? "空間"}牆`,
      });
    }
  }
  // 相鄰空間共用邊去重（端點或共線重疊；保留先寫入的 spaceId）
  const deduped: WallSegment[] = [];
  for (const w of walls) {
    const e = wallSegEndpoints(w);
    if (!e) continue;
    const dup = deduped.some((k) => {
      const ke = wallSegEndpoints(k);
      if (!ke) return false;
      return wallsShareEdge(e.a, e.b, ke.a, ke.b, shareOpts);
    });
    if (!dup) deduped.push(w);
  }
  return deduped;
}

/**
 * 牆已「定案」（鎖定或舊資料已確認）：重建／刪空間時保留幾何。
 * - `locked === true` → 定案
 * - `locked === false` → 未定案（可重建取代）
 * - 未設 locked → 相容舊資料：`!draft` 視為定案
 */
export function isWallSettled(wall: WallSegment): boolean {
  if (wall.alignGuide) return true;
  if (wall.locked === true) return true;
  if (wall.locked === false) return false;
  return !wall.draft;
}

/** 計入牆面積彙總（對齊空間：鎖定才計；舊資料 `!draft` 相容） */
export function wallCountsForArea(wall: WallSegment): boolean {
  if (wall.alignGuide) return false;
  if (wall.locked === true) return true;
  if (wall.locked === false) return false;
  return !wall.draft;
}

/**
 * 合併「依空間建牆」結果：
 * - 保留對齊輔助線、**鎖定／定案牆**、**手動牆（無 spaceId）**
 * - 以新草稿取代「有 spaceId 的未定案自動牆」
 * - 新邊若與保留牆端點重合或共線重疊則略過（貼合已調牆、不疊邊）
 * - `generated` 為空時不改動
 * @returns walls 合併結果；added 實際新增草稿段數
 */
export function mergeWallsFromSpaces(
  existing: WallSegment[],
  generated: WallSegment[],
): { walls: WallSegment[]; added: number } {
  if (generated.length === 0) return { walls: existing, added: 0 };
  const keep = existing.filter((w) => isWallReferenceKeep(w));
  const cal = calibrateWallBuild(existing);
  const shareOpts = {
    endpointTol: cal.endpointTol,
    collinearTol: cal.collinearTol,
    overlapMinRatio: cal.overlapMinRatio,
  };
  const toAdd = generated.filter((g) => {
    const ge = wallSegEndpoints(g);
    if (!ge) return false;
    return !keep.some((k) => {
      if (k.alignGuide) return false;
      const ke = wallSegEndpoints(k);
      if (!ke) return false;
      return wallsShareEdge(ge.a, ge.b, ke.a, ke.b, shareOpts);
    });
  });
  return { walls: [...keep, ...toAdd], added: toAdd.length };
}

/**
 * 刪除空間時的牆關係：
 * - 未定案且 spaceId 相符 → 刪除（跟隨空間消失）
 * - 定案且 spaceId 相符 → 清除 spaceId（保留牆線，改為未歸屬）
 */
export function wallsAfterSpaceDeleted(
  walls: WallSegment[],
  spaceId: string,
): WallSegment[] {
  return walls
    .filter(
      (w) =>
        !(
          w.spaceId === spaceId &&
          !w.alignGuide &&
          !isWallSettled(w)
        ),
    )
    .map((w) =>
      w.spaceId === spaceId ? { ...w, spaceId: undefined } : w,
    );
}

/** 依 spaceId 篩選內容牆 */
export function wallsBoundToSpace(
  walls: WallSegment[],
  spaceId: string,
): WallSegment[] {
  return walls.filter(
    (w) => !w.alignGuide && w.spaceId === spaceId,
  );
}

/**
 * 依閉合牆線同步綠框群組：
 * - 保留紫辨識區、手動綠框、已鎖定／已命名綠框
 * - 替換未鎖定的自動綠框；新閉合環產生新綠框
 *
 * @deprecated Kay 2026-12-04：綠框改「＋空間」手動；persist 已不再呼叫。
 * 地板已改為鎖定空間多邊形面積（與牆脫鉤）；本函式僅供舊資料／測試參考。
 */
export function syncRegionGroupsFromWalls(
  floors: FloorPolygon[],
  walls: WallSegment[],
): FloorPolygon[] {
  const loops = closedPolygonsFromWalls(walls);
  const recognition = floors.filter((f) => isRecognitionFloor(f));
  const preserveGroups = floors.filter(
    (f) =>
      isGroupFloor(f) && (!f.autoGenerated || f.locked || f.userNamed),
  );

  const usedLoops = new Set<number>();
  const syncedGroups = preserveGroups.map((f) => {
    if (!f.autoGenerated) return f;
    let best = -1;
    let bestIou = 0;
    loops.forEach((loop, i) => {
      if (usedLoops.has(i)) return;
      const iou = polygonBBoxIoU(f.points, loop);
      if (iou > bestIou) {
        bestIou = iou;
        best = i;
      }
    });
    if (best >= 0 && bestIou >= POLY_IOU_MATCH) {
      usedLoops.add(best);
      if (f.locked) return f;
      return { ...f, points: loops[best], kind: "group" as const };
    }
    return f;
  });

  const autoLabels = new Set(
    syncedGroups
      .map((f) => f.label)
      .filter((l): l is string => Boolean(l)),
  );
  let nextIndex = 1;
  function nextLabel(): string {
    while (autoLabels.has(`區域 ${nextIndex}`)) nextIndex += 1;
    const label = `區域 ${nextIndex}`;
    autoLabels.add(label);
    nextIndex += 1;
    return label;
  }

  const fresh: FloorPolygon[] = [];
  loops.forEach((loop, i) => {
    if (usedLoops.has(i)) return;
    const overlaps = syncedGroups.some(
      (f) => polygonBBoxIoU(f.points, loop) >= POLY_IOU_MATCH,
    );
    if (overlaps) return;
    fresh.push({
      id: newId(),
      kind: "group",
      autoGenerated: true,
      points: loop,
      draft: false,
      label: nextLabel(),
    });
  });

  return [...recognition, ...syncedGroups, ...fresh];
}

/**
 * 鎖定綠框空間地板：只依空間多邊形本身計算面積，與牆線無關。
 * wallCount 改為 spaceId 綁定牆段數（非幾何落在區內）。
 */
export function computeLockedRegionFloorAreas(
  floors: FloorPolygon[],
  walls: WallSegment[],
  mPerPx: number | null,
): RegionFloorArea[] {
  const locked = floors.filter(
    (f) => isGroupFloor(f) && f.locked && f.points.length >= 3,
  );
  return locked.map((floor, index) => {
    const bound = wallsBoundToSpace(walls, floor.id);
    const px2 = polygonAreaPx2(floor.points);
    const areaM2 = mPerPx != null && px2 > 0 ? px2 * mPerPx * mPerPx : 0;
    return {
      floorId: floor.id,
      label: floor.label ?? `空間 ${index + 1}`,
      wallCount: bound.length,
      closed: true,
      areaM2,
      areaPing: m2ToPing(areaM2),
    };
  });
}

/**
 * 依空間群組彙總牆長／牆面積（長度×牆高）。
 * 含「未歸屬」一組（無 spaceId 或空間已刪）。
 */
export function computeSpaceWallGroups(
  floors: FloorPolygon[],
  walls: WallSegment[],
  mPerPx: number | null,
): SpaceWallGroup[] {
  const spaces = floors.filter(
    (f) => isGroupFloor(f) && f.points.length >= 3,
  );
  const byId = new Map(spaces.map((s) => [s.id, s]));
  const buckets = new Map<
    string,
    { spaceId: string | null; label: string; walls: WallSegment[] }
  >();

  function bucketKey(spaceId: string | undefined): string {
    if (spaceId && byId.has(spaceId)) return spaceId;
    return "__unassigned__";
  }

  for (const w of walls) {
    if (w.alignGuide) continue;
    const key = bucketKey(w.spaceId);
    let b = buckets.get(key);
    if (!b) {
      if (key === "__unassigned__") {
        b = { spaceId: null, label: "未歸屬空間", walls: [] };
      } else {
        const s = byId.get(key)!;
        b = {
          spaceId: s.id,
          label: s.label ?? "空間",
          walls: [],
        };
      }
      buckets.set(key, b);
    }
    b.walls.push(w);
  }

  // 有空間但尚無牆也列出（方便看群組）
  for (const s of spaces) {
    if (!buckets.has(s.id)) {
      buckets.set(s.id, {
        spaceId: s.id,
        label: s.label ?? "空間",
        walls: [],
      });
    }
  }

  const groups: SpaceWallGroup[] = [];
  for (const b of buckets.values()) {
    let lengthM = 0;
    let wallM2 = 0;
    for (const w of b.walls) {
      const len = wallLengthM(w, mPerPx);
      if (len == null) continue;
      lengthM += len;
      wallM2 += len * w.heightM;
    }
    groups.push({
      spaceId: b.spaceId,
      label: b.label,
      wallCount: b.walls.length,
      lengthM,
      wallM2,
      wallPing: m2ToPing(wallM2),
    });
  }
  groups.sort((a, b) => {
    if (a.spaceId == null) return 1;
    if (b.spaceId == null) return -1;
    return a.label.localeCompare(b.label, "zh-Hant");
  });
  return groups;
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
  // 勿命名為 contentWalls：會遮蔽同檔 export function contentWalls（曾導致白屏）
  const contentOnly = annotation.walls.filter((w) => !w.alignGuide);
  const walls = includeDraft
    ? contentOnly
    : contentOnly.filter((w) => wallCountsForArea(w));
  const floors = includeDraft
    ? annotation.floors
    : annotation.floors.filter((f) => !f.draft);

  let interiorWallM2 = 0;
  let exteriorWallM2 = 0;
  let totalWallLengthM = 0;
  for (const w of walls) {
    const len = wallLengthM(w, mPerPx);
    if (len != null) totalWallLengthM += len;
    const a = wallAreaM2(w, mPerPx);
    if (w.kind === "interior") interiorWallM2 += a;
    else exteriorWallM2 += a;
  }

  // 地板：僅鎖定綠框空間多邊形；與牆線脫鉤；紫辨識區不計
  const regions = computeLockedRegionFloorAreas(floors, walls, mPerPx);
  let floorM2 = regions.reduce((sum, r) => sum + r.areaM2, 0);
  // 空間群組牆長／面積：與全案相同，僅計入鎖定／確認牆
  const spaceWallGroups = computeSpaceWallGroups(floors, walls, mPerPx);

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
    wallLengthM: totalWallLengthM,
    regions,
    spaceWallGroups,
    usedOverrides,
  };
}

export function areaByKind(
  summary: AreaSummary,
  kind: "interiorWall" | "exteriorWall" | "floor",
): number {
  // 牆面單一類型：兩種連結皆回傳合併牆面積（相容舊施工項）
  if (kind === "interiorWall" || kind === "exteriorWall") {
    return summary.interiorWallM2 + summary.exteriorWallM2;
  }
  return summary.floorM2;
}
