"use client";

import type { ProjectRecord } from "@/lib/types";
import {
  buildGanttRows,
  formatDateZh,
  packScheduleSequential,
  resolveSchedule,
} from "@/lib/work";

interface Props {
  project: ProjectRecord;
  onChange: (next: ProjectRecord) => void;
}

function tickStep(spanDays: number): number {
  if (spanDays <= 14) return 1;
  if (spanDays <= 45) return 3;
  if (spanDays <= 90) return 7;
  return 14;
}

export function GanttPanel({ project, onChange }: Props) {
  const { rows, spanDays, endDate } = buildGanttRows(project);
  const step = tickStep(spanDays);
  const ticks: number[] = [];
  for (let d = 0; d <= spanDays; d += step) ticks.push(d);
  if (ticks[ticks.length - 1] !== spanDays) ticks.push(spanDays);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-200">單一專案甘特</h2>
        <div className="flex gap-1">
          <button
            type="button"
            className="rounded border border-slate-600 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
            onClick={() =>
              onChange({
                ...project,
                schedule: packScheduleSequential(project.workItems),
              })
            }
          >
            依順序串接
          </button>
          <button
            type="button"
            className="rounded border border-slate-600 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
            onClick={() =>
              onChange({
                ...project,
                schedule: resolveSchedule(
                  project.workItems,
                  project.schedule,
                ),
              })
            }
          >
            對齊現有排程
          </button>
        </div>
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

      <div className="grid grid-cols-2 gap-2 text-[11px]">
        <div className="rounded border border-slate-700 bg-slate-900/50 px-2 py-2">
          <div className="text-slate-500">總工期</div>
          <div className="mt-0.5 text-slate-100">{spanDays} 天</div>
        </div>
        <div className="rounded border border-slate-700 bg-slate-900/50 px-2 py-2">
          <div className="text-slate-500">預計完工</div>
          <div className="mt-0.5 tabular-nums text-slate-100">
            {formatDateZh(endDate)}
          </div>
        </div>
      </div>

      {project.workItems.length === 0 ? (
        <p className="text-xs text-slate-500">請先新增施工項目</p>
      ) : (
        <div className="space-y-3">
          {/* 時間軸刻度 */}
          <div className="relative h-5 text-[9px] text-slate-500">
            {ticks.map((d) => (
              <span
                key={d}
                className="absolute -translate-x-1/2"
                style={{ left: `${(d / spanDays) * 100}%` }}
              >
                D{d}
              </span>
            ))}
          </div>

          {rows.map((row) => {
            const left = (row.startOffsetDays / spanDays) * 100;
            const width = Math.max(
              1.5,
              (Math.max(row.durationDays, 0.5) / spanDays) * 100,
            );
            return (
              <div key={row.workItemId} className="text-xs">
                <div className="mb-1 flex flex-wrap items-baseline justify-between gap-1 text-slate-300">
                  <span className="font-medium">{row.name}</span>
                  <span className="text-[10px] text-slate-500">
                    {formatDateZh(row.startDate)}
                    {row.durationDays > 0
                      ? ` → ${formatDateZh(row.endDate)}`
                      : ""}{" "}
                    · {row.durationDays} 天
                  </span>
                </div>
                <div className="relative h-7 overflow-hidden rounded bg-slate-800">
                  {/* 刻度線 */}
                  {ticks.map((d) => (
                    <div
                      key={`g-${row.workItemId}-${d}`}
                      className="absolute top-0 h-full w-px bg-slate-700/60"
                      style={{ left: `${(d / spanDays) * 100}%` }}
                    />
                  ))}
                  <div
                    className="absolute top-1 bottom-1 rounded bg-teal-600/85"
                    style={{ left: `${left}%`, width: `${width}%` }}
                    title={`${row.name}: ${row.durationDays} 天`}
                  />
                </div>
                <label className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
                  起始偏移（天）
                  <input
                    type="number"
                    min={0}
                    className="w-20 rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-slate-100"
                    value={row.startOffsetDays}
                    onChange={(e) => {
                      const startOffsetDays = Math.max(
                        0,
                        Number(e.target.value) || 0,
                      );
                      const base = resolveSchedule(
                        project.workItems,
                        project.schedule,
                      );
                      const next = base.map((r) =>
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
            總工期以各項目「起始偏移＋工期」的最晚結束日計算（可重疊）。「依順序串接」會重排為不重疊連續工序。
          </p>
        </div>
      )}
    </section>
  );
}
