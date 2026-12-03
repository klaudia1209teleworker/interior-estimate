"use client";

import { useEffect, useRef } from "react";
import {
  wallLengthM,
  wallScaledLengthM,
} from "@/lib/area";
import type { AnnotationRecord, WallKind, WallSegment } from "@/lib/types";
import { formatM2 } from "@/lib/units";

interface Props {
  annotation: AnnotationRecord | null;
  metersPerPixel: number | null;
  selectedWallId: string | null;
  /** 長度顯示小數位數（來自 drawingMeta） */
  lengthDecimals?: 2 | 3;
  canAdd?: boolean;
  onAddWall?: (kind: WallKind) => void;
  onSelectWall: (id: string | null) => void;
  onWallsChange: (walls: WallSegment[]) => void;
}

function kindLabel(kind: WallSegment["kind"]): string {
  return kind === "exterior" ? "主牆" : "一般牆";
}

export function WallListPanel({
  annotation,
  metersPerPixel,
  selectedWallId,
  lengthDecimals = 2,
  canAdd = false,
  onAddWall,
  onSelectWall,
  onWallsChange,
}: Props) {
  const fmt = (n: number) => formatM2(n, lengthDecimals);
  const itemRefs = useRef<Map<string, HTMLLIElement>>(new Map());

  useEffect(() => {
    if (!selectedWallId) return;
    const el = itemRefs.current.get(selectedWallId);
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedWallId]);

  if (!annotation) {
    return (
      <section>
        <h2 className="text-sm font-semibold text-slate-800">牆段長度</h2>
        <p className="mt-2 text-xs text-slate-500">上傳並劃牆後顯示各段長度</p>
      </section>
    );
  }

  const ann = annotation;
  const walls = ann.walls.filter((w) => !w.alignGuide);

  /** 更新時保留對齊輔助線，勿只用內容牆覆寫整份 walls */
  function patchWall(id: string, patch: Partial<WallSegment>) {
    onWallsChange(
      ann.walls.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    );
  }

  function setKind(id: string, kind: WallKind) {
    patchWall(id, { kind });
    onSelectWall(id);
  }

  function removeWall(id: string) {
    onWallsChange(ann.walls.filter((w) => w.id !== id));
    if (selectedWallId === id) onSelectWall(null);
  }

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-slate-800">牆段長度</h2>
      <p className="text-[11px] leading-relaxed text-slate-600">
        可由此新增線條（出現在圖心，再拖到定位）；圖上點選會同步選中此處。可切換主牆（紅）／一般牆（藍）。
      </p>
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={!canAdd || !onAddWall}
          className="rounded border border-red-700 bg-red-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-40"
          onClick={() => onAddWall?.("exterior")}
        >
          ＋ 新增主牆（紅）
        </button>
        <button
          type="button"
          disabled={!canAdd || !onAddWall}
          className="rounded border border-blue-700 bg-blue-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-40"
          onClick={() => onAddWall?.("interior")}
        >
          ＋ 新增一般牆（藍）
        </button>
      </div>
      {metersPerPixel == null && (
        <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900">
          尚未有比例時僅能手動輸入長度；完成圖面基本資料或比例尺後可自動推算。
        </p>
      )}
      {walls.length === 0 ? (
        <p className="text-xs text-slate-600">
          尚無牆段。請按上方新增，或用工具列主牆／一般牆在圖上拖曳畫線。
        </p>
      ) : (
        <ul className="space-y-2">
          {walls.map((w, index) => {
            const scaled = wallScaledLengthM(w, metersPerPixel);
            const confirmed = wallLengthM(w, metersPerPixel);
            const overridden = w.lengthOverrideM != null && w.lengthOverrideM > 0;
            const selected = selectedWallId === w.id;
            const area =
              confirmed != null ? confirmed * w.heightM : null;
            return (
              <li
                key={w.id}
                ref={(node) => {
                  if (node) itemRefs.current.set(w.id, node);
                  else itemRefs.current.delete(w.id);
                }}
                className={`rounded-md border px-2 py-2 ${
                  selected
                    ? "border-teal-600 bg-teal-50 ring-1 ring-teal-600/30"
                    : "border-slate-200 bg-slate-50"
                }`}
              >
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-2 text-left"
                  onClick={() =>
                    onSelectWall(selected ? null : w.id)
                  }
                >
                  <span className="text-xs font-semibold text-slate-900">
                    <span
                      className={
                        w.kind === "exterior" ? "text-red-700" : "text-blue-700"
                      }
                    >
                      {kindLabel(w.kind)}
                    </span>{" "}
                    #{index + 1}
                    {w.draft ? (
                      <span className="ml-1 font-normal text-sky-700">
                        （草稿）
                      </span>
                    ) : null}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {selected ? "收合" : "選取"}
                  </span>
                </button>

                <div
                  className="mt-2 flex flex-wrap gap-1"
                  role="group"
                  aria-label="牆類型"
                >
                  <button
                    type="button"
                    className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                      w.kind === "exterior"
                        ? "border-red-700 bg-red-700 text-white"
                        : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                    }`}
                    onClick={() => setKind(w.id, "exterior")}
                  >
                    主牆（紅）
                  </button>
                  <button
                    type="button"
                    className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                      w.kind === "interior"
                        ? "border-blue-700 bg-blue-700 text-white"
                        : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                    }`}
                    onClick={() => setKind(w.id, "interior")}
                  >
                    一般牆（藍）
                  </button>
                </div>

                <div className="mt-2 grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1.5 text-xs">
                  <span className="text-slate-600">推算</span>
                  <span className="tabular-nums text-slate-800">
                    {scaled != null ? `${fmt(scaled)} m` : "—"}
                  </span>
                  <label className="text-slate-600" htmlFor={`len-${w.id}`}>
                    實際長度
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      id={`len-${w.id}`}
                      type="number"
                      min={0}
                      step={lengthDecimals === 3 ? "0.001" : "0.01"}
                      inputMode="decimal"
                      className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 tabular-nums text-slate-900"
                      placeholder={
                        scaled != null ? fmt(scaled) : "公尺"
                      }
                      value={
                        overridden
                          ? String(w.lengthOverrideM)
                          : ""
                      }
                      onFocus={() => onSelectWall(w.id)}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        if (raw === "") {
                          patchWall(w.id, { lengthOverrideM: undefined });
                          return;
                        }
                        const n = Number(raw);
                        if (Number.isFinite(n) && n >= 0) {
                          patchWall(w.id, {
                            lengthOverrideM: n > 0 ? n : undefined,
                          });
                        }
                      }}
                    />
                    <span className="shrink-0 text-slate-600">m</span>
                  </div>
                  <span className="text-slate-600">牆高</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      step="0.1"
                      className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 tabular-nums text-slate-900"
                      value={w.heightM}
                      onFocus={() => onSelectWall(w.id)}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n) && n > 0) {
                          patchWall(w.id, { heightM: n });
                        }
                      }}
                    />
                    <span className="shrink-0 text-slate-600">m</span>
                  </div>
                  <span className="text-slate-600">面積</span>
                  <span className="tabular-nums text-slate-900">
                    {area != null ? `${fmt(area)} m²` : "—"}
                    {overridden && (
                      <span className="ml-1 text-[10px] text-amber-700">
                        已覆寫長度
                      </span>
                    )}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {overridden && (
                    <button
                      type="button"
                      className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] text-slate-700 hover:bg-slate-100"
                      onClick={() =>
                        patchWall(w.id, { lengthOverrideM: undefined })
                      }
                    >
                      改回推算
                    </button>
                  )}
                  <button
                    type="button"
                    className="rounded border border-rose-300 bg-white px-1.5 py-0.5 text-[10px] text-rose-800 hover:bg-rose-50"
                    onClick={() => removeWall(w.id)}
                  >
                    刪除
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {walls.length > 0 && (
        <p className="text-[10px] text-slate-500">
          共 {walls.length} 段 · 確認長度加總後計入面積彙總（草稿需先確認）
        </p>
      )}
    </section>
  );
}
