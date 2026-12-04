"use client";

import type { AreaSummary, ProjectRecord } from "@/lib/types";
import { formatTwd } from "@/lib/units";
import {
  buildBudgetRows,
  paymentTotals,
  type WorkSpaceOption,
} from "@/lib/work";

interface Props {
  project: ProjectRecord;
  summary: AreaSummary | null;
  spaces?: WorkSpaceOption[];
}

export function BudgetPanel({ project, summary, spaces }: Props) {
  const rows = buildBudgetRows(project, summary, spaces);
  const { receivable, received, unpaid } = paymentTotals(project, summary);
  const totalDays = project.workItems.reduce(
    (s, it) => s + Math.max(0, it.durationDays),
    0,
  );

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold text-slate-800">預算表</h2>

      {rows.length === 0 ? (
        <p className="text-xs text-slate-500">
          尚無施工項目。請先於「施工」分頁新增。
        </p>
      ) : (
        <div className="overflow-x-auto rounded border border-slate-200">
          <table className="w-full min-w-[20rem] text-left text-[11px] text-slate-700">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-2 py-1.5 font-medium">項目</th>
                <th className="px-2 py-1.5 font-medium">來源</th>
                <th className="px-2 py-1.5 font-medium text-right">數量</th>
                <th className="px-2 py-1.5 font-medium text-right">單價</th>
                <th className="px-2 py-1.5 font-medium text-right">小計</th>
                <th className="px-2 py-1.5 font-medium text-right">工期</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ item, qty, unit, sourceLabel, subtotal }) => (
                <tr key={item.id} className="border-t border-slate-200">
                  <td className="px-2 py-1.5">
                    <div className="text-slate-900">{item.name}</div>
                    {item.note ? (
                      <div className="text-[10px] text-slate-500">{item.note}</div>
                    ) : null}
                  </td>
                  <td className="px-2 py-1.5 text-slate-600">{sourceLabel}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">
                    {qty.toFixed(2)}
                    <span className="ml-0.5 text-slate-500">{unit}</span>
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">
                    {formatTwd(item.unitPrice)}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-slate-900">
                    {formatTwd(subtotal)}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">
                    {item.durationDays} 天
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-300 bg-slate-50">
                <td className="px-2 py-2 font-medium text-slate-900" colSpan={4}>
                  合計
                </td>
                <td className="px-2 py-2 text-right tabular-nums font-medium text-teal-700">
                  {formatTwd(receivable)}
                </td>
                <td className="px-2 py-2 text-right tabular-nums text-slate-600">
                  Σ {totalDays} 天
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <div className="space-y-1.5 rounded border border-slate-300 bg-slate-50 p-3 text-sm">
        <div className="flex justify-between text-slate-800">
          <span>應收（預算合計）</span>
          <span className="tabular-nums">{formatTwd(receivable)}</span>
        </div>
        <div className="flex justify-between text-slate-600">
          <span>已收</span>
          <span className="tabular-nums">{formatTwd(received)}</span>
        </div>
        <div className="flex justify-between font-medium text-teal-700">
          <span>未收</span>
          <span className="tabular-nums">{formatTwd(unpaid)}</span>
        </div>
        <p className="pt-1 text-[10px] text-slate-500">
          應收由施工項目自動彙總；收款明細請至「收款」分頁維護。
        </p>
      </div>
    </section>
  );
}
