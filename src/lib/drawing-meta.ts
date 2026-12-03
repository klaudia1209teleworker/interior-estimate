/**
 * 圖面基本資料：紙幅＋繪圖比例 → 實際尺寸（公尺／像素）
 * 手動兩點比例尺另存於 FloorPlanRecord.scale，作為覆寫／校正。
 */
import type {
  DrawingMeta,
  FloorPlanRecord,
  PaperOrientation,
  PaperSizeId,
} from "./types";

/** ISO 216 直式寬×高（mm） */
export const PAPER_SIZE_MM: Record<
  Exclude<PaperSizeId, "custom">,
  { widthMm: number; heightMm: number; label: string }
> = {
  A0: { widthMm: 841, heightMm: 1189, label: "A0（841×1189 mm）" },
  A1: { widthMm: 594, heightMm: 841, label: "A1（594×841 mm）" },
  A2: { widthMm: 420, heightMm: 594, label: "A2（420×594 mm）" },
  A3: { widthMm: 297, heightMm: 420, label: "A3（297×420 mm）" },
  A4: { widthMm: 210, heightMm: 297, label: "A4（210×297 mm）" },
  A5: { widthMm: 148, heightMm: 210, label: "A5（148×210 mm）" },
};

export const PAPER_SIZE_OPTIONS: { id: PaperSizeId; label: string }[] = [
  ...Object.entries(PAPER_SIZE_MM).map(([id, v]) => ({
    id: id as PaperSizeId,
    label: v.label,
  })),
  { id: "custom", label: "自訂（mm）" },
];

/** 常用繪圖比例（分母） */
export const SCALE_PRESETS = [20, 30, 40, 50, 60, 75, 100, 150, 200] as const;

export function paperSheetMm(
  meta: Pick<
    DrawingMeta,
    "paperSize" | "orientation" | "customWidthMm" | "customHeightMm"
  >,
): { widthMm: number; heightMm: number } | null {
  let widthMm: number;
  let heightMm: number;
  if (meta.paperSize === "custom") {
    widthMm = meta.customWidthMm ?? 0;
    heightMm = meta.customHeightMm ?? 0;
  } else {
    const base = PAPER_SIZE_MM[meta.paperSize];
    widthMm = base.widthMm;
    heightMm = base.heightMm;
  }
  if (!(widthMm > 0 && heightMm > 0)) return null;
  if (meta.orientation === "landscape") {
    return { widthMm: heightMm, heightMm: widthMm };
  }
  return { widthMm, heightMm };
}

/**
 * 1:N 比例：圖上 1 mm 紙面 = N mm 實長
 * 整張紙對應實際寬／高（公尺）
 */
export function realWorldExtentM(
  meta: DrawingMeta,
): { widthM: number; heightM: number } | null {
  const sheet = paperSheetMm(meta);
  if (!sheet || !(meta.scaleDenominator > 0)) return null;
  return {
    widthM: (sheet.widthMm * meta.scaleDenominator) / 1000,
    heightM: (sheet.heightMm * meta.scaleDenominator) / 1000,
  };
}

/**
 * 假設渲染影像對應完整紙幅。
 * 若影像長寬比與紙幅不完全一致，取寬／高換算之平均作為均勻 m/px。
 */
export function metersPerPixelFromMeta(
  meta: DrawingMeta,
  pageWidthPx: number,
  pageHeightPx: number,
): number | null {
  if (!(pageWidthPx > 0 && pageHeightPx > 0)) return null;
  const extent = realWorldExtentM(meta);
  if (!extent) return null;
  const mPerPxX = extent.widthM / pageWidthPx;
  const mPerPxY = extent.heightM / pageHeightPx;
  if (!(mPerPxX > 0 && mPerPxY > 0)) return null;
  return (mPerPxX + mPerPxY) / 2;
}

export function isDrawingMetaComplete(
  meta: DrawingMeta | undefined | null,
): meta is DrawingMeta {
  if (!meta) return false;
  if (!(meta.scaleDenominator > 0)) return false;
  const sheet = paperSheetMm(meta);
  return sheet != null;
}

export function defaultDrawingMeta(): DrawingMeta {
  return {
    paperSize: "A3",
    orientation: "landscape",
    scaleDenominator: 50,
    lengthDecimalPlaces: 2,
  };
}

/** 長度顯示小數位數：未設或非法時回退 2 */
export function resolveLengthDecimalPlaces(
  meta?: DrawingMeta | null,
): 2 | 3 {
  return meta?.lengthDecimalPlaces === 3 ? 3 : 2;
}

export function formatScaleLabel(denominator: number): string {
  return `1:${denominator}`;
}

export function formatPaperLabel(meta: DrawingMeta): string {
  const orient: PaperOrientation = meta.orientation;
  const orientZh = orient === "landscape" ? "橫式" : "直式";
  if (meta.paperSize === "custom") {
    return `自訂 ${meta.customWidthMm ?? "?"}×${meta.customHeightMm ?? "?"} mm（${orientZh}）`;
  }
  return `${meta.paperSize} ${orientZh}`;
}

export function describeDrawingMeta(meta: DrawingMeta): string {
  const extent = realWorldExtentM(meta);
  const extentText = extent
    ? `約涵蓋 ${extent.widthM.toFixed(1)}×${extent.heightM.toFixed(1)} m`
    : "";
  return `${formatPaperLabel(meta)} · ${formatScaleLabel(meta.scaleDenominator)}${extentText ? ` · ${extentText}` : ""}`;
}

/** 有效比例來源：手動兩點覆寫優先於紙幅＋比例 */
export function resolveScaleSource(
  plan: Pick<FloorPlanRecord, "scale" | "drawingMeta">,
): "manual" | "drawingMeta" | "none" {
  if (plan.scale && plan.scale.realMeters > 0) return "manual";
  if (isDrawingMetaComplete(plan.drawingMeta)) return "drawingMeta";
  return "none";
}
