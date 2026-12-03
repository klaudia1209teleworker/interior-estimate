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
  interiorWall: "一般牆面積",
  exteriorWall: "主牆面積",
  none: "固定數量",
};

export function workQuantity(
  item: WorkItem,
  summary: AreaSummary | null,
): number {
  if (item.quantityOverride != null) return Math.max(0, item.quantityOverride);
  if (!summary || item.areaLink === "none") return 0;
  return Math.max(0, areaByKind(summary, item.areaLink));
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
): BudgetRow[] {
  return project.workItems.map((item) => {
    const qty = workQuantity(item, summary);
    const source =
      item.quantityOverride != null
        ? "固定數量（覆寫）"
        : AREA_LINK_LABELS[item.areaLink];
    return {
      item,
      qty,
      unit: workUnitLabel(item),
      sourceLabel: source,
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
    name: "主牆整修",
    unitPrice: 1800,
    durationDays: 3,
    areaLink: "exteriorWall",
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
