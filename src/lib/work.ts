import { areaByKind } from "./area";
import type {
  AreaSummary,
  PaymentRecord,
  ProjectRecord,
  ScheduleItem,
  WorkAreaLink,
  WorkItem,
} from "./types";
import { formatTwd } from "./units";

export const AREA_LINK_LABELS: Record<WorkAreaLink, string> = {
  floor: "地板面積",
  interiorWall: "牆面積",
  exteriorWall: "牆面積",
  none: "固定數量",
};

export type WorkSpaceOption = {
  id: string;
  label: string;
  locked?: boolean;
};

/** 依空間取地板（鎖定區）或牆群組面積；無 spaceId 則全案 */
export function workLinkedAreaM2(
  item: WorkItem,
  summary: AreaSummary | null,
): number {
  if (!summary || item.areaLink === "none") return 0;
  const linkWall =
    item.areaLink === "interiorWall" || item.areaLink === "exteriorWall";
  if (item.spaceId) {
    if (item.areaLink === "floor") {
      const region = summary.regions.find((r) => r.floorId === item.spaceId);
      return region?.areaM2 ?? 0;
    }
    if (linkWall) {
      const group = summary.spaceWallGroups.find(
        (g) => g.spaceId === item.spaceId,
      );
      return group?.wallM2 ?? 0;
    }
    return 0;
  }
  return Math.max(0, areaByKind(summary, item.areaLink));
}

export function workQuantity(
  item: WorkItem,
  summary: AreaSummary | null,
): number {
  if (item.quantityOverride != null) return Math.max(0, item.quantityOverride);
  if (!summary || item.areaLink === "none") return 0;
  return Math.max(0, workLinkedAreaM2(item, summary));
}

export function workQuantitySource(
  item: WorkItem,
): "override" | "area" | "fixed-empty" {
  if (item.quantityOverride != null) return "override";
  if (item.areaLink === "none") return "fixed-empty";
  return "area";
}

export function workUnitLabel(item: WorkItem): string {
  if (item.areaLink === "none" || item.quantityOverride != null) {
    return item.areaLink === "none" ? "式" : "m²（覆寫）";
  }
  return "m²";
}

/** 預算／UI 用來源文案（可帶空間名） */
export function workAreaSourceLabel(
  item: WorkItem,
  spaces?: WorkSpaceOption[],
): string {
  if (item.quantityOverride != null) return "固定數量（覆寫）";
  if (item.areaLink === "none") return AREA_LINK_LABELS.none;
  const kindLabel =
    item.areaLink === "floor"
      ? "地板"
      : "牆面";
  if (!item.spaceId) {
    return `全案${AREA_LINK_LABELS[item.areaLink]}`;
  }
  const space = spaces?.find((s) => s.id === item.spaceId);
  const name = space?.label?.trim() || "（已刪空間）";
  if (item.areaLink === "floor" && space && !space.locked) {
    return `${name} · 地板（未鎖定＝0）`;
  }
  return `${name} · ${kindLabel}`;
}

export function workSubtotal(
  item: WorkItem,
  summary: AreaSummary | null,
): number {
  return workQuantity(item, summary) * item.unitPrice;
}

export interface BudgetRow {
  item: WorkItem;
  qty: number;
  unit: string;
  sourceLabel: string;
  subtotal: number;
}

export function buildBudgetRows(
  project: ProjectRecord,
  summary: AreaSummary | null,
  spaces?: WorkSpaceOption[],
): BudgetRow[] {
  return project.workItems.map((item) => {
    const qty = workQuantity(item, summary);
    return {
      item,
      qty,
      unit: workUnitLabel(item),
      sourceLabel: workAreaSourceLabel(item, spaces),
      subtotal: qty * item.unitPrice,
    };
  });
}

export function budgetTotal(
  project: ProjectRecord,
  summary: AreaSummary | null,
): number {
  return buildBudgetRows(project, summary).reduce((s, r) => s + r.subtotal, 0);
}

export function paymentTotals(
  project: ProjectRecord,
  summary: AreaSummary | null,
): { receivable: number; received: number; unpaid: number } {
  const receivable = budgetTotal(project, summary);
  const received = project.payments.reduce((s, p) => s + (p.amount || 0), 0);
  return {
    receivable,
    received,
    unpaid: receivable - received,
  };
}

export function sortPayments(payments: PaymentRecord[]): PaymentRecord[] {
  return [...payments].sort((a, b) => {
    if (a.paidAt === b.paidAt) return a.id.localeCompare(b.id);
    return a.paidAt < b.paidAt ? 1 : -1; // 新→舊
  });
}

export function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function formatDateZh(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split("-");
  return `${y}/${m}/${d}`;
}

export interface GanttRow {
  workItemId: string;
  name: string;
  durationDays: number;
  startOffsetDays: number;
  startDate: string;
  endDate: string; // exclusive end in calendar day terms: start + duration - 1 inclusive display
  endDateExclusive: string;
}

/** 依現有 schedule 對齊施工項目；缺漏則接續排程 */
export function resolveSchedule(
  workItems: WorkItem[],
  schedule: ScheduleItem[],
): ScheduleItem[] {
  let nextOffset = 0;
  const resolved: ScheduleItem[] = [];
  for (const item of workItems) {
    const existing = schedule.find((s) => s.workItemId === item.id);
    if (existing) {
      resolved.push({
        workItemId: item.id,
        startOffsetDays: Math.max(0, existing.startOffsetDays),
      });
      nextOffset = Math.max(
        nextOffset,
        existing.startOffsetDays + Math.max(0, item.durationDays),
      );
    } else {
      resolved.push({ workItemId: item.id, startOffsetDays: nextOffset });
      nextOffset += Math.max(0, item.durationDays);
    }
  }
  return resolved;
}

/** 依施工項目順序串接（互不重疊） */
export function packScheduleSequential(workItems: WorkItem[]): ScheduleItem[] {
  let offset = 0;
  return workItems.map((item) => {
    const row = {
      workItemId: item.id,
      startOffsetDays: offset,
    };
    offset += Math.max(0, item.durationDays);
    return row;
  });
}

export function buildGanttRows(
  project: ProjectRecord,
): { rows: GanttRow[]; spanDays: number; endDate: string } {
  const schedule = resolveSchedule(project.workItems, project.schedule);
  const rows: GanttRow[] = project.workItems.map((item) => {
    const sch = schedule.find((s) => s.workItemId === item.id)!;
    const durationDays = Math.max(0, item.durationDays);
    const startOffsetDays = sch.startOffsetDays;
    const startDate = addDaysISO(project.startDate, startOffsetDays);
    // 顯示用結束日：開工偏移後連續 duration 天的最後一天
    const endInclusiveOffset = startOffsetDays + Math.max(durationDays, 1) - 1;
    const endDate =
      durationDays === 0
        ? startDate
        : addDaysISO(project.startDate, endInclusiveOffset);
    const endDateExclusive = addDaysISO(
      project.startDate,
      startOffsetDays + durationDays,
    );
    return {
      workItemId: item.id,
      name: item.name,
      durationDays,
      startOffsetDays,
      startDate,
      endDate,
      endDateExclusive,
    };
  });

  const spanDays = Math.max(
    1,
    ...rows.map((r) => r.startOffsetDays + Math.max(r.durationDays, 0)),
    1,
  );
  const endDate = addDaysISO(project.startDate, Math.max(0, spanDays - 1));
  return { rows, spanDays, endDate };
}

export function pruneSchedule(
  workItems: WorkItem[],
  schedule: ScheduleItem[],
): ScheduleItem[] {
  const ids = new Set(workItems.map((w) => w.id));
  return schedule.filter((s) => ids.has(s.workItemId));
}

export function formatMoneyLine(n: number): string {
  return formatTwd(n);
}

export const WORK_ITEM_PRESETS: Omit<WorkItem, "id">[] = [
  {
    name: "泥作／粉刷",
    unitPrice: 1200,
    durationDays: 5,
    areaLink: "interiorWall",
  },
  {
    name: "地板舖設",
    unitPrice: 2500,
    durationDays: 4,
    areaLink: "floor",
  },
  {
    name: "牆面整修",
    unitPrice: 1800,
    durationDays: 3,
    areaLink: "interiorWall",
  },
  {
    name: "水電配管",
    unitPrice: 80000,
    durationDays: 7,
    areaLink: "none",
    quantityOverride: 1,
  },
  {
    name: "系統櫃",
    unitPrice: 150000,
    durationDays: 10,
    areaLink: "none",
    quantityOverride: 1,
  },
];
