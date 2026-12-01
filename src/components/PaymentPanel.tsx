"use client";

import type { AreaSummary, PaymentRecord, ProjectRecord } from "@/lib/types";
import { formatTwd, newId, todayISO } from "@/lib/units";
import { paymentTotals, sortPayments } from "@/lib/work";

interface Props {
  project: ProjectRecord;
  summary: AreaSummary | null;
  onChange: (next: ProjectRecord) => void;
}

export function PaymentPanel({ project, summary, onChange }: Props) {
  const { receivable, received, unpaid } = paymentTotals(project, summary);
  const payments = sortPayments(project.payments);
  const progress =
    receivable > 0 ? Math.min(100, Math.max(0, (received / receivable) * 100)) : 0;

  function updatePayment(id: string, patch: Partial<PaymentRecord>) {
    onChange({
      ...project,
      payments: project.payments.map((x) =>
        x.id === id ? { ...x, ...patch } : x,
      ),
    });
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-200">收款</h2>
        <button
          type="button"
          className="rounded bg-teal-800 px-2 py-1 text-xs text-teal-50 hover:bg-teal-700"
          onClick={() => {
            const payment: PaymentRecord = {
              id: newId(),
              amount: unpaid > 0 ? unpaid : 0,
              paidAt: todayISO(),
              note: "",
            };
            onChange({
              ...project,
              payments: [...project.payments, payment],
            });
          }}
        >
          新增收款
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
        <div className="rounded border border-slate-700 bg-slate-900/50 px-1 py-2">
          <div className="text-slate-500">應收</div>
          <div className="mt-0.5 tabular-nums text-slate-100">
            {formatTwd(receivable)}
          </div>
        </div>
        <div className="rounded border border-slate-700 bg-slate-900/50 px-1 py-2">
          <div className="text-slate-500">已收</div>
          <div className="mt-0.5 tabular-nums text-sky-200">
            {formatTwd(received)}
          </div>
        </div>
        <div className="rounded border border-slate-700 bg-slate-900/50 px-1 py-2">
          <div className="text-slate-500">未收</div>
          <div
            className={`mt-0.5 tabular-nums ${unpaid < 0 ? "text-amber-300" : "text-teal-300"}`}
          >
            {formatTwd(unpaid)}
          </div>
        </div>
      </div>

      <div>
        <div className="mb-1 flex justify-between text-[10px] text-slate-500">
          <span>收款進度</span>
          <span>{progress.toFixed(0)}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded bg-slate-800">
          <div
            className={`h-full ${unpaid < 0 ? "bg-amber-500" : "bg-teal-600"}`}
            style={{ width: `${progress}%` }}
          />
        </div>
        {unpaid < 0 && (
          <p className="mt-1 text-[10px] text-amber-300">
            已收超過應收（溢收 {formatTwd(-unpaid)}）
          </p>
        )}
      </div>

      {payments.length === 0 ? (
        <p className="text-xs text-slate-500">尚無收款紀錄</p>
      ) : (
        <ul className="space-y-2">
          {payments.map((p) => (
            <li
              key={p.id}
              className="grid grid-cols-2 gap-2 rounded border border-slate-700 p-2 text-xs"
            >
              <label className="text-slate-400">
                金額（TWD）
                <input
                  type="number"
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                  value={p.amount}
                  onChange={(e) =>
                    updatePayment(p.id, {
                      amount: Number(e.target.value) || 0,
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
                  onChange={(e) => updatePayment(p.id, { paidAt: e.target.value })}
                />
              </label>
              <label className="col-span-2 text-slate-400">
                備註
                <input
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                  value={p.note ?? ""}
                  onChange={(e) => updatePayment(p.id, { note: e.target.value })}
                  placeholder="期款／訂金等"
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
      )}
    </section>
  );
}
