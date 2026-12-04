/**
 * 多頁 PDF：空間／牆面標註全案共用座標系；換頁只換底圖；可鎖定各頁對齊偏移。
 */
import type { FloorPlanRecord, PageAlignment } from "./types";

export const DEFAULT_PAGE_ALIGNMENT: Omit<PageAlignment, "page"> = {
  offsetX: 0,
  offsetY: 0,
  scale: 1,
};

/** @deprecated 僅相容舊 basePage 資料；新邏輯勿再依賴 */
export function resolveBasePage(plan: Pick<FloorPlanRecord, "basePage">): number {
  return plan.basePage && plan.basePage > 0 ? plan.basePage : 1;
}

/** 標註／比例換算用的全案共用座標系尺寸 */
export function resolveCoordSize(
  plan: Pick<
    FloorPlanRecord,
    "coordWidth" | "coordHeight" | "pageWidth" | "pageHeight"
  >,
): { width: number; height: number } | null {
  const w = plan.coordWidth ?? plan.pageWidth;
  const h = plan.coordHeight ?? plan.pageHeight;
  if (!(w && h && w > 0 && h > 0)) return null;
  return { width: w, height: h };
}

export function getPageAlignment(
  plan: Pick<FloorPlanRecord, "pageAlignments">,
  page: number,
): PageAlignment {
  const found = plan.pageAlignments?.find((a) => a.page === page);
  if (found) return { ...found };
  return { page, ...DEFAULT_PAGE_ALIGNMENT };
}

export function upsertPageAlignment(
  plan: Pick<FloorPlanRecord, "pageAlignments">,
  alignment: PageAlignment,
): PageAlignment[] {
  const list = [...(plan.pageAlignments ?? [])];
  const idx = list.findIndex((a) => a.page === alignment.page);
  const next: PageAlignment = {
    page: alignment.page,
    offsetX: alignment.offsetX,
    offsetY: alignment.offsetY,
    scale: alignment.scale > 0 ? alignment.scale : 1,
  };
  if (idx >= 0) list[idx] = next;
  else list.push(next);
  return list;
}

export function clearPageAlignment(
  plan: Pick<FloorPlanRecord, "pageAlignments">,
  page: number,
): PageAlignment[] {
  return (plan.pageAlignments ?? []).filter((a) => a.page !== page);
}

/** 是否已相對預設原點對齊做過鎖定（非 identity） */
export function isAlignmentLocked(
  plan: Pick<FloorPlanRecord, "pageAlignments">,
  page: number,
): boolean {
  const a = plan.pageAlignments?.find((x) => x.page === page);
  if (!a) return false;
  return a.offsetX !== 0 || a.offsetY !== 0 || a.scale !== 1;
}
