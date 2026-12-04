"use client";

import { useEffect, useRef } from "react";
import {
  isGroupFloor,
  wallLengthM,
  wallScaledLengthM,
} from "@/lib/area";
import type { AnnotationRecord, WallSegment } from "@/lib/types";
import { formatM2 } from "@/lib/units";

interface Props {
  annotation: AnnotationRecord | null;
  metersPerPixel: number | null;
  selectedWallId: string | null;
  selectedFloorId?: string | null;
  /** 長度顯示小數位數（來自 drawingMeta） */
  lengthDecimals?: 2 | 3;
  onSelectWall: (id: string | null) => void;
  onWallsChange: (walls: WallSegment[]) => void;
  /** 步驟3：依空間邊界建牆 */
  onBuildFromSpaces?: () => void;
}

export function WallListPanel({
  annotation,
  metersPerPixel,
  selectedWallId,
  selectedFloorId = null,
  lengthDecimals = 2,
  onSelectWall,
  onWallsChange,
  onBuildFromSpaces,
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
        <h2 className="text-sm font-semibold text-slate-800">牆段</h2>
        <p className="mt-2 text-xs text-slate-500">上傳並劃牆後顯示各段長度／面積</p>
      </section>
    );
  }

  const ann = annotation;
  const walls = ann.walls.filter((w) => !w.alignGuide);
  const spaces = ann.floors.filter(
    (f) => isGroupFloor(f) && f.points.length >= 3,
  );

  function spaceLabel(spaceId: string | undefined): string {
    if (!spaceId) return "未歸屬";
    const s = spaces.find((f) => f.id === spaceId);
    return s?.label ?? "（已刪空間）";
  }

  /** 更新時保留對齊輔助線，勿只用內容牆覆寫整份 walls */
  function patchWall(id: string, patch: Partial<WallSegment>) {
    onWallsChange(
      ann.walls.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    );
  }

  function removeWall(id: string) {
    onWallsChange(ann.walls.filter((w) => w.id !== id));
    if (selectedWallId === id) onSelectWall(null);
  }

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-800">牆段</h2>
        {onBuildFromSpaces && (
          <button
            type="button"
            className="shrink-0 rounded border border-slate-700 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-900 hover:bg-slate-100"
            onClick={onBuildFromSpaces}
          >
            依空間建牆
          </button>
        )}
      </div>
      <p className="text-[11px] leading-relaxed text-slate-600">
        鎖定後計入彙總且不可拖移／改端點（對齊空間鎖定）。可歸屬空間；選牆／選空間聯動高亮。
      </p>
      {metersPerPixel == null && (
        <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900">
          尚未有比例時僅能手動輸入長度；完成圖面資料後可自動推算。
        </p>
      )}
      {walls.length === 0 ? (
        <p className="text-xs text-slate-600">
          尚無牆段。請「依空間建牆」或「＋牆線」。
        </p>
      ) : (
        <ul className="space-y-2">
          {walls.map((w, index) => {
            const scaled = wallScaledLengthM(w, metersPerPixel);
            const confirmed = wallLengthM(w, metersPerPixel);
            const overridden = w.lengthOverrideM != null && w.lengthOverrideM > 0;
            const selected = selectedWallId === w.id;
            const linked =
              selectedFloorId != null && w.spaceId === selectedFloorId;
            const area =
              confirmed != null ? confirmed * w.heightM : null;
            const locked = Boolean(w.locked);
            return (
              <li
                key={w.id}
                ref={(node) => {
                  if (node) itemRefs.current.set(w.id, node);
                  else itemRefs.current.delete(w.id);
                }}
                className={`rounded-md border px-2 py-2 ${
                  selected || linked
                    ? "border-teal-600 bg-teal-50 ring-1 ring-teal-600/30"
                    : locked
                      ? "border-slate-400 bg-slate-100"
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
                    <span className="text-slate-700">牆</span> #{index + 1}
                    {locked ? (
                      <span className="ml-1 font-normal text-slate-800">
                        （已鎖定）
                      </span>
                    ) : w.draft ? (
                      <span className="ml-1 font-normal text-sky-700">
                        （草稿）
                      </span>
                    ) : null}
                    <span className="ml-1 font-normal text-emerald-800">
                      · {spaceLabel(w.spaceId)}
                    </span>
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {selected ? "收合" : "選取"}
                  </span>
                </button>

                <div className="mt-2 grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1.5 text-xs">
                  <label className="text-slate-600" htmlFor={`space-${w.id}`}>
                    歸屬空間
                  </label>
                  <select
                    id={`space-${w.id}`}
                    className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
                    value={w.spaceId ?? ""}
                    disabled={locked}
                    onFocus={() => onSelectWall(w.id)}
                    onChange={(e) => {
                      const v = e.target.value;
                      patchWall(w.id, {
                        spaceId: v === "" ? undefined : v,
                      });
                    }}
                  >
                    <option value="">未歸屬</option>
                    {spaces.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label ?? "空間"}
                      </option>
                    ))}
                  </select>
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
                      disabled={locked}
                      className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 tabular-nums text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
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
                      disabled={locked}
                      className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 tabular-nums text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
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
                  <span className="text-slate-600">牆面積</span>
                  <span className="tabular-nums text-slate-900">
                    {area != null ? `${fmt(area)} m²` : "—"}
                    <span className="ml-1 text-[10px] text-slate-500">
                      （長×高）
                    </span>
                    {overridden && (
                      <span className="ml-1 text-[10px] text-amber-700">
                        已覆寫長度
                      </span>
                    )}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {!locked && overridden && (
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
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                      locked
                        ? "border-slate-400 bg-white text-slate-800 hover:bg-slate-50"
                        : "border-slate-700 bg-slate-800 text-white hover:bg-slate-900"
                    }`}
                    title={
                      locked
                        ? "解除鎖定後可拖移／改端點；暫不計入彙總"
                        : "鎖定後計入彙總，不可拖移／改端點"
                    }
                    onClick={() =>
                      patchWall(
                        w.id,
                        locked
                          ? { locked: false }
                          : { locked: true, draft: false },
                      )
                    }
                  >
                    {locked ? "解除鎖定" : "鎖定"}
                  </button>
                  {!locked && (
                    <button
                      type="button"
                      className="rounded border border-rose-300 bg-white px-1.5 py-0.5 text-[10px] text-rose-800 hover:bg-rose-50"
                      onClick={() => removeWall(w.id)}
                    >
                      刪除
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {walls.length > 0 && (
        <p className="text-[10px] text-slate-500">
          共 {walls.length} 段 · 鎖定牆才計入彙總（長×高）；可依空間群組查看
        </p>
      )}
    </section>
  );
}
