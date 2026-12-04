"use client";

import type { AreaSummary, ProjectRecord, WorkItem } from "@/lib/types";
import { formatTwd, newId } from "@/lib/units";
import {
  AREA_LINK_LABELS,
  pruneSchedule,
  workQuantity,
  workSubtotal,
  workUnitLabel,
  WORK_ITEM_PRESETS,
} from "@/lib/work";

interface Props {
  project: ProjectRecord;
  summary: AreaSummary | null;
  onChange: (next: ProjectRecord) => void;
}

function patchItem(
  items: WorkItem[],
  id: string,
  patch: Partial<WorkItem>,
): WorkItem[] {
  return items.map((it) => (it.id === id ? { ...it, ...patch } : it));
}

function isFixedMode(item: WorkItem): boolean {
  return item.areaLink === "none" || item.quantityOverride != null;
}

export function ConstructionPanel({ project, summary, onChange }: Props) {
  const items = project.workItems;

  function commit(workItems: WorkItem[]) {
    onChange({
      ...project,
      workItems,
      schedule: pruneSchedule(workItems, project.schedule),
    });
  }

  function move(id: string, dir: -1 | 1) {
    const idx = items.findIndex((it) => it.id === id);
    const j = idx + dir;
    if (idx < 0 || j < 0 || j >= items.length) return;
    const next = [...items];
    const [row] = next.splice(idx, 1);
    next.splice(j, 0, row);
    commit(next);
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-800">施工項目</h2>
        <button
          type="button"
          className="rounded bg-teal-800 px-2 py-1 text-xs text-teal-50 hover:bg-teal-700"
          onClick={() =>
            commit([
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

      <div className="flex flex-wrap gap-1">
        {WORK_ITEM_PRESETS.map((p) => (
          <button
            key={p.name}
            type="button"
            className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] text-slate-600 hover:border-teal-700 hover:text-teal-700"
            onClick={() => commit([...items, { ...p, id: newId() }])}
            title="插入常用項目模板"
          >
            ＋{p.name}
          </button>
        ))}
      </div>

      {!summary && (
        <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900">
          尚未有面積彙總時，面積連動數量為 0；可改用「固定數量」或先完成標註／比例尺。
        </p>
      )}

      {items.length === 0 ? (
        <p className="text-xs text-slate-500">
          尚無項目。請新增，或點上方模板快速插入。
        </p>
      ) : (
        <ul className="space-y-3">
          {items.map((item, index) => {
            const qty = workQuantity(item, summary);
            const fixed = isFixedMode(item);
            const selectValue = fixed ? "fixed" : item.areaLink;

            return (
              <li
                key={item.id}
                className="rounded border border-slate-300 bg-white p-2.5 text-xs"
              >
                <div className="mb-2 flex items-start gap-2">
                  <span className="mt-1.5 w-5 shrink-0 text-center text-slate-500">
                    {index + 1}
                  </span>
                  <input
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900"
                    value={item.name}
                    onChange={(e) =>
                      commit(patchItem(items, item.id, { name: e.target.value }))
                    }
                    placeholder="項目名稱"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-slate-600">
                    單價（TWD）
                    <input
                      type="number"
                      min={0}
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-slate-900"
                      value={item.unitPrice}
                      onChange={(e) =>
                        commit(
                          patchItem(items, item.id, {
                            unitPrice: Math.max(0, Number(e.target.value) || 0),
                          }),
                        )
                      }
                    />
                  </label>
                  <label className="text-slate-600">
                    工期（天）
                    <input
                      type="number"
                      min={0}
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-slate-900"
                      value={item.durationDays}
                      onChange={(e) =>
                        commit(
                          patchItem(items, item.id, {
                            durationDays: Math.max(
                              0,
                              Number(e.target.value) || 0,
                            ),
                          }),
                        )
                      }
                    />
                  </label>

                  <label className="col-span-2 text-slate-600">
                    數量來源
                    <select
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-slate-900"
                      value={selectValue}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === "fixed") {
                          const current = workQuantity(item, summary);
                          commit(
                            patchItem(items, item.id, {
                              areaLink: "none",
                              quantityOverride: current > 0 ? current : 1,
                            }),
                          );
                          return;
                        }
                        commit(
                          patchItem(items, item.id, {
                            areaLink: v as WorkItem["areaLink"],
                            quantityOverride: undefined,
                          }),
                        );
                      }}
                    >
                      <option value="floor">{AREA_LINK_LABELS.floor}</option>
                      <option value="interiorWall">
                        {AREA_LINK_LABELS.interiorWall}
                      </option>
                      {/* 相容舊施工項 exteriorWall；數值與 interiorWall 同為合併牆面積 */}
                      {item.areaLink === "exteriorWall" && (
                        <option value="exteriorWall">
                          {AREA_LINK_LABELS.exteriorWall}
                        </option>
                      )}
                      <option value="fixed">{AREA_LINK_LABELS.none}</option>
                    </select>
                  </label>

                  {fixed ? (
                    <label className="col-span-2 text-slate-600">
                      固定數量
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-slate-900"
                        value={item.quantityOverride ?? 0}
                        onChange={(e) =>
                          commit(
                            patchItem(items, item.id, {
                              areaLink: "none",
                              quantityOverride: Math.max(
                                0,
                                Number(e.target.value) || 0,
                              ),
                            }),
                          )
                        }
                      />
                    </label>
                  ) : (
                    <div className="col-span-2 rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-slate-700">
                      連動數量：{" "}
                      <span className="tabular-nums text-slate-900">
                        {qty.toFixed(2)} {workUnitLabel(item)}
                      </span>
                      <button
                        type="button"
                        className="ml-2 text-[10px] text-teal-700 underline"
                        onClick={() =>
                          commit(
                            patchItem(items, item.id, {
                              quantityOverride: qty > 0 ? qty : 1,
                            }),
                          )
                        }
                      >
                        改為固定數量
                      </button>
                    </div>
                  )}

                  <label className="col-span-2 text-slate-600">
                    備註
                    <input
                      className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-slate-900"
                      value={item.note ?? ""}
                      onChange={(e) =>
                        commit(
                          patchItem(items, item.id, { note: e.target.value }),
                        )
                      }
                      placeholder="可選"
                    />
                  </label>
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2 text-slate-600">
                  <span>
                    小計{" "}
                    <span className="tabular-nums text-teal-700">
                      {formatTwd(workSubtotal(item, summary))}
                    </span>
                    {item.quantityOverride != null &&
                      item.areaLink !== "none" && (
                        <button
                          type="button"
                          className="ml-2 text-[10px] underline"
                          onClick={() =>
                            commit(
                              patchItem(items, item.id, {
                                quantityOverride: undefined,
                              }),
                            )
                          }
                        >
                          清除覆寫、恢復面積連動
                        </button>
                      )}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="disabled:opacity-30 hover:text-slate-900"
                      disabled={index === 0}
                      onClick={() => move(item.id, -1)}
                    >
                      上移
                    </button>
                    <button
                      type="button"
                      className="disabled:opacity-30 hover:text-slate-900"
                      disabled={index === items.length - 1}
                      onClick={() => move(item.id, 1)}
                    >
                      下移
                    </button>
                    <button
                      type="button"
                      className="hover:text-slate-900"
                      onClick={() =>
                        commit([
                          ...items,
                          {
                            ...item,
                            id: newId(),
                            name: `${item.name}（複製）`,
                          },
                        ])
                      }
                    >
                      複製
                    </button>
                    <button
                      type="button"
                      className="text-rose-600 hover:underline"
                      onClick={() =>
                        commit(items.filter((it) => it.id !== item.id))
                      }
                    >
                      刪除
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
