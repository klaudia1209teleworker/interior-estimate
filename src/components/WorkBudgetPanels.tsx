"use client";

import { areaByKind } from "@/lib/area";
import type {
  AreaSummary,
  PaymentRecord,
  ProjectRecord,
  ScheduleItem,
  WorkItem,
} from "@/lib/types";
import { formatTwd, newId, todayISO } from "@/lib/units";

interface CommonProps {
  project: ProjectRecord;
  summary: AreaSummary | null;
  onChange: (next: ProjectRecord) => void;
}

function workQuantity(item: WorkItem, summary: AreaSummary | null): number {
  if (item.quantityOverride != null) return item.quantityOverride;
  if (!summary || item.areaLink === "none") return 0;
  return areaByKind(summary, item.areaLink);
}

export function ConstructionPanel({ project, summary, onChange }: CommonProps) {
  const items = project.workItems;

  function updateItems(workItems: WorkItem[]) {
    onChange({ ...project, workItems });
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-200">施工項目</h2>
        <button
          type="button"
          className="rounded bg-teal-800 px-2 py-1 text-xs text-teal-50 hover:bg-teal-700"
          onClick={() =>
            updateItems([
              ...items,
              {
                id: newId(),
                name: "新項目",
                unitPrice: 0,
                durationDays: 1,
                areaLink: "floor",
              },
            ])
          }
        >
          新增
        </button>
      </div>
      {items.length === 0 && (
        <p className="text-xs text-slate-500">尚無項目（骨架：下回合加深）</p>
      )}
      <ul className="space-y-2">
        {items.map((item) => {
          const qty = workQuantity(item, summary);
          return (
            <li
              key={item.id}
              className="rounded border border-slate-700 bg-slate-900/40 p-2 text-xs"
            >
              <input
                className="mb-1 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                value={item.name}
                onChange={(e) =>
                  updateItems(
                    items.map((it) =>
                      it.id === item.id ? { ...it, name: e.target.value } : it,
                    ),
                  )
                }
              />
              <div className="grid grid-cols-2 gap-2">
                <label className="text-slate-400">
                  單價
                  <input
                    type="number"
                    className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    value={item.unitPrice}
                    onChange={(e) =>
                      updateItems(
                        items.map((it) =>
                          it.id === item.id
                            ? { ...it, unitPrice: Number(e.target.value) || 0 }
                            : it,
                        ),
                      )
                    }
                  />
                </label>
                <label className="text-slate-400">
                  工期（天）
                  <input
                    type="number"
                    className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    value={item.durationDays}
                    onChange={(e) =>
                      updateItems(
                        items.map((it) =>
                          it.id === item.id
                            ? {
                                ...it,
                                durationDays: Number(e.target.value) || 0,
                              }
                            : it,
                        ),
                      )
                    }
                  />
                </label>
                <label className="col-span-2 text-slate-400">
                  面積連動
                  <select
                    className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    value={item.areaLink}
                    onChange={(e) =>
                      updateItems(
                        items.map((it) =>
                          it.id === item.id
                            ? {
                                ...it,
                                areaLink: e.target
                                  .value as WorkItem["areaLink"],
                              }
                            : it,
                        ),
                      )
                    }
                  >
                    <option value="floor">地板</option>
                    <option value="interiorWall">內牆</option>
                    <option value="exteriorWall">外牆</option>
                    <option value="none">無（手動數量）</option>
                  </select>
                </label>
              </div>
              <div className="mt-1 flex items-center justify-between text-slate-400">
                <span>
                  數量 {qty.toFixed(2)} · 小計 {formatTwd(qty * item.unitPrice)}
                </span>
                <button
                  type="button"
                  className="text-rose-300 hover:underline"
                  onClick={() =>
                    updateItems(items.filter((it) => it.id !== item.id))
                  }
                >
                  刪除
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function BudgetPanel({ project, summary }: CommonProps) {
  const rows = project.workItems.map((item) => {
    const qty = workQuantity(item, summary);
    return { item, qty, subtotal: qty * item.unitPrice };
  });
  const total = rows.reduce((s, r) => s + r.subtotal, 0);
  const receivable = total;
  const received = project.payments.reduce((s, p) => s + p.amount, 0);
  const unpaid = receivable - received;

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-slate-200">預算</h2>
      <table className="w-full text-left text-xs text-slate-300">
        <thead>
          <tr className="border-b border-slate-700 text-slate-400">
            <th className="py-1 font-medium">項目</th>
            <th className="py-1 font-medium">小計</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ item, subtotal }) => (
            <tr key={item.id} className="border-b border-slate-800">
              <td className="py-1">{item.name}</td>
              <td className="py-1 tabular-nums">{formatTwd(subtotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="space-y-1 rounded border border-slate-700 bg-slate-900/50 p-2 text-sm">
        <div className="flex justify-between text-slate-200">
          <span>預算合計（應收）</span>
          <span className="tabular-nums">{formatTwd(receivable)}</span>
        </div>
        <div className="flex justify-between text-slate-400">
          <span>已收</span>
          <span className="tabular-nums">{formatTwd(received)}</span>
        </div>
        <div className="flex justify-between font-medium text-teal-300">
          <span>未收</span>
          <span className="tabular-nums">{formatTwd(unpaid)}</span>
        </div>
      </div>
    </section>
  );
}

export function PaymentPanel({ project, onChange }: CommonProps) {
  function addPayment() {
    const payment: PaymentRecord = {
      id: newId(),
      amount: 0,
      paidAt: todayISO(),
      note: "",
    };
    onChange({ ...project, payments: [...project.payments, payment] });
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-200">收款紀錄</h2>
        <button
          type="button"
          className="rounded bg-teal-800 px-2 py-1 text-xs text-teal-50 hover:bg-teal-700"
          onClick={addPayment}
        >
          新增
        </button>
      </div>
      {project.payments.length === 0 && (
        <p className="text-xs text-slate-500">尚無收款</p>
      )}
      <ul className="space-y-2">
        {project.payments.map((p) => (
          <li
            key={p.id}
            className="grid grid-cols-2 gap-2 rounded border border-slate-700 p-2 text-xs"
          >
            <label className="text-slate-400">
              金額
              <input
                type="number"
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                value={p.amount}
                onChange={(e) =>
                  onChange({
                    ...project,
                    payments: project.payments.map((x) =>
                      x.id === p.id
                        ? { ...x, amount: Number(e.target.value) || 0 }
                        : x,
                    ),
                  })
                }
              />
            </label>
            <label className="text-slate-400">
              日期
              <input
                type="date"
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                value={p.paidAt}
                onChange={(e) =>
                  onChange({
                    ...project,
                    payments: project.payments.map((x) =>
                      x.id === p.id ? { ...x, paidAt: e.target.value } : x,
                    ),
                  })
                }
              />
            </label>
            <label className="col-span-2 text-slate-400">
              備註
              <input
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                value={p.note ?? ""}
                onChange={(e) =>
                  onChange({
                    ...project,
                    payments: project.payments.map((x) =>
                      x.id === p.id ? { ...x, note: e.target.value } : x,
                    ),
                  })
                }
              />
            </label>
            <button
              type="button"
              className="col-span-2 text-left text-rose-300 hover:underline"
              onClick={() =>
                onChange({
                  ...project,
                  payments: project.payments.filter((x) => x.id !== p.id),
                })
              }
            >
              刪除
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function GanttPanel({ project, onChange }: CommonProps) {
  const items = project.workItems;
  const schedule = project.schedule;

  function ensureSchedule(): ScheduleItem[] {
    let offset = 0;
    return items.map((it) => {
      const existing = schedule.find((s) => s.workItemId === it.id);
      const row = existing ?? { workItemId: it.id, startOffsetDays: offset };
      offset += it.durationDays;
      return row;
    });
  }

  const rows = ensureSchedule();
  const totalDays = items.reduce((s, it) => s + it.durationDays, 0) || 1;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-200">單一專案甘特</h2>
        <button
          type="button"
          className="rounded border border-slate-600 px-2 py-1 text-xs text-slate-200 hover:bg-slate-800"
          onClick={() => onChange({ ...project, schedule: ensureSchedule() })}
        >
          依工期重排
        </button>
      </div>
      <label className="block text-xs text-slate-400">
        開工日
        <input
          type="date"
          className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
          value={project.startDate}
          onChange={(e) =>
            onChange({ ...project, startDate: e.target.value })
          }
        />
      </label>
      {items.length === 0 ? (
        <p className="text-xs text-slate-500">請先新增施工項目</p>
      ) : (
        <div className="space-y-2">
          {rows.map((row) => {
            const item = items.find((i) => i.id === row.workItemId);
            if (!item) return null;
            const left = (row.startOffsetDays / totalDays) * 100;
            const width = Math.max(
              2,
              (item.durationDays / totalDays) * 100,
            );
            return (
              <div key={row.workItemId} className="text-xs">
                <div className="mb-0.5 flex justify-between text-slate-300">
                  <span>{item.name}</span>
                  <span className="text-slate-500">
                    +{row.startOffsetDays} 天 · {item.durationDays} 天
                  </span>
                </div>
                <div className="relative h-6 overflow-hidden rounded bg-slate-800">
                  <div
                    className="absolute top-0 h-full rounded bg-teal-600/80"
                    style={{ left: `${left}%`, width: `${width}%` }}
                  />
                </div>
                <label className="mt-1 flex items-center gap-2 text-slate-500">
                  起始偏移（天）
                  <input
                    type="number"
                    className="w-20 rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-slate-100"
                    value={row.startOffsetDays}
                    onChange={(e) => {
                      const startOffsetDays = Number(e.target.value) || 0;
                      const next = rows.map((r) =>
                        r.workItemId === row.workItemId
                          ? { ...r, startOffsetDays }
                          : r,
                      );
                      onChange({ ...project, schedule: next });
                    }}
                  />
                </label>
              </div>
            );
          })}
          <p className="text-[10px] text-slate-500">
            總工期約 {totalDays} 天（骨架 UI；下回合加深）
          </p>
        </div>
      )}
    </section>
  );
}
