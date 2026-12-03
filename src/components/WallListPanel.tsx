"use client";

import {
  wallLengthM,
  wallScaledLengthM,
} from "@/lib/area";
import type { AnnotationRecord, WallSegment } from "@/lib/types";
import { formatM2 } from "@/lib/units";

interface Props {
  annotation: AnnotationRecord | null;
  metersPerPixel: number | null;
  selectedWallId: string | null;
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
  onSelectWall,
  onWallsChange,
}: Props) {
  if (!annotation) {
    return (
      <section>
        <h2 className="text-sm font-semibold text-slate-800">牆段長度</h2>
        <p className="mt-2 text-xs text-slate-500">上傳並劃牆後顯示各段長度</p>
      </section>
    );
  }

  const walls = annotation.walls.filter((w) => !w.alignGuide);

  function patchWall(id: string, patch: Partial<WallSegment>) {
    onWallsChange(
      walls.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    );
  }

  function removeWall(id: string) {
    onWallsChange(walls.filter((w) => w.id !== id));
    if (selectedWallId === id) onSelectWall(null);
  }

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-slate-800">牆段長度</h2>
      <p className="text-[11px] leading-relaxed text-slate-600">
        每段線皆有長度：預設依紙幅／比例尺推算，可手動覆寫（m）。面積＝確認長度×牆高加總。
      </p>
      {metersPerPixel == null && (
        <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900">
          尚未有比例時僅能手動輸入長度；完成圖面基本資料或比例尺後可自動推算。
        </p>
      )}
      {walls.length === 0 ? (
        <p className="text-xs text-slate-600">
          尚無牆段。請用「主牆（紅）／一般牆（藍）」工具劃線。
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
                className={`rounded-md border px-2 py-2 ${
                  selected
                    ? "border-teal-600 bg-teal-50"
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
                    {kindLabel(w.kind)} #{index + 1}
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
                <div className="mt-2 grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1.5 text-xs">
                  <span className="text-slate-600">推算</span>
                  <span className="tabular-nums text-slate-800">
                    {scaled != null ? `${formatM2(scaled)} m` : "—"}
                  </span>
                  <label className="text-slate-600" htmlFor={`len-${w.id}`}>
                    實際長度
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      id={`len-${w.id}`}
                      type="number"
                      min={0}
                      step="0.01"
                      inputMode="decimal"
                      className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 tabular-nums text-slate-900"
                      placeholder={
                        scaled != null ? formatM2(scaled) : "公尺"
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
                    {area != null ? `${formatM2(area)} m²` : "—"}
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
