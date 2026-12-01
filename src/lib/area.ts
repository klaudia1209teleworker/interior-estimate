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
  ScaleCalibration,
  WallSegment,
} from "./types";
import { m2ToPing } from "./units";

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
): WallSegment | null {
  let best: WallSegment | null = null;
  let bestDist = thresholdPx;
  for (const w of walls) {
    if (w.points.length < 2) continue;
    const d = distPointToPolylinePx(p, w.points);
    if (d <= bestDist) {
      bestDist = d;
      best = w;
    }
  }
  return best;
}

export function floorAreaM2(
  floor: FloorPolygon,
  mPerPx: number | null,
): number {
  if (mPerPx == null) return 0;
  const px2 = polygonAreaPx2(floor.points);
  return px2 * mPerPx * mPerPx;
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
  const walls = includeDraft
    ? annotation.walls
    : annotation.walls.filter((w) => !w.draft);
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

  let floorM2 = 0;
  for (const f of floors) {
    floorM2 += floorAreaM2(f, mPerPx);
  }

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
