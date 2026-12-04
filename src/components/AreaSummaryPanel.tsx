"use client";

import type { AnnotationRecord, AreaSummary } from "@/lib/types";
import { formatM2, formatPing } from "@/lib/units";

function RegionList({
  summary,
  lengthDecimals,
}: {
  summary: AreaSummary;
  lengthDecimals: 2 | 3;
}) {
  if (summary.regions.length === 0) {
    return (
      <p className="text-[11px] text-slate-600">
        尚無鎖定空間。請完成步驟2（從辨識產空間或＋空間）並鎖定；地板只依鎖定綠框多邊形計算。
      </p>
    );
  }
  return (
    <ul className="space-y-1.5 rounded border border-emerald-200 bg-emerald-50/60 px-2 py-2">
      {summary.regions.map((r, i) => (
        <li
          key={r.floorId}
          className="flex items-start justify-between gap-2 text-[11px]"
        >
          <div className="min-w-0 text-slate-800">
            <span className="font-medium">{r.label ?? `空間 ${i + 1}`}</span>
            <span className="ml-1 text-slate-500">
              · 綁定 {r.wallCount} 段牆
            </span>
          </div>
          <div className="shrink-0 text-right tabular-nums text-slate-900">
            {formatM2(r.areaM2, lengthDecimals)} m²
            <div className="text-[10px] text-slate-600">
              {formatPing(r.areaPing, lengthDecimals)} 坪
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

interface Props {
  summary: AreaSummary | null;
  /** none | drawingMeta | manual */
  scaleSource: "none" | "drawingMeta" | "manual";
  annotation: AnnotationRecord | null;
  onOverridesChange: (overrides: AnnotationRecord["overrides"]) => void;
  onConfirmDrafts: () => void;
  onClearDrafts: () => void;
  onClearManualScale?: () => void;
  draftCount: number;
  lengthDecimals?: 2 | 3;
}

function Row({
  label,
  m2,
  ping,
  overridden,
  onOverride,
  lengthDecimals = 2,
}: {
  label: string;
  m2: number;
  ping: number;
  overridden: boolean;
  onOverride: (value: number | undefined) => void;
  lengthDecimals?: 2 | 3;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto_auto] items-center gap-2 border-b border-slate-200 py-2 text-sm last:border-0">
      <div>
        <div className="text-slate-800">{label}</div>
        {overridden && (
          <div className="text-[10px] text-amber-700">已手動覆寫</div>
        )}
      </div>
      <div className="text-right tabular-nums text-slate-900">
        {formatM2(m2, lengthDecimals)} m²
        <div className="text-xs text-slate-600">
          {formatPing(ping, lengthDecimals)} 坪
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <button
          type="button"
          className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] text-slate-700 hover:bg-slate-100"
          onClick={() => {
            const raw = window.prompt(
              `${label} 面積覆寫（m²）`,
              String(m2.toFixed(lengthDecimals)),
            );
            if (raw == null || raw.trim() === "") return;
            const n = Number(raw);
            if (Number.isFinite(n) && n >= 0) onOverride(n);
          }}
        >
          覆寫
        </button>
        {overridden && (
          <button
            type="button"
            className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-slate-100"
            onClick={() => onOverride(undefined)}
          >
            清除
          </button>
        )}
      </div>
    </div>
  );
}

export function AreaSummaryPanel({
  summary,
  scaleSource,
  annotation,
  onOverridesChange,
  onConfirmDrafts,
  onClearDrafts,
  onClearManualScale,
  draftCount,
  lengthDecimals = 2,
}: Props) {
  if (!annotation) {
    return (
      <section>
        <h2 className="text-sm font-semibold text-slate-800">面積彙總</h2>
        <p className="mt-2 text-xs text-slate-500">上傳並標註後顯示</p>
      </section>
    );
  }

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-slate-800">面積彙總</h2>
      {scaleSource === "none" && (
        <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-800">
          尚未完成圖面資料，面積暫為 0。請先於「圖面資料」分頁填紙幅與繪圖比例。
        </p>
      )}
      {scaleSource === "drawingMeta" && (
        <p className="rounded border border-slate-300 bg-slate-50 px-2 py-1.5 text-[11px] text-slate-700">
          換算來源：紙幅＋繪圖比例（於「圖面資料」設定）。
        </p>
      )}
      {scaleSource === "manual" && (
        <div className="rounded border border-sky-200 bg-sky-50 px-2 py-1.5 text-[11px] text-sky-900">
          換算來源：手動比例尺覆寫（可於「圖面資料」清除）
          {onClearManualScale && (
            <button
              type="button"
              className="ml-2 underline hover:text-sky-950"
              onClick={onClearManualScale}
            >
              清除覆寫、改用紙幅比例
            </button>
          )}
        </div>
      )}
      {draftCount > 0 && (
        <div className="flex flex-wrap gap-2 rounded border border-sky-200 bg-sky-50 px-2 py-1.5 text-xs text-sky-900">
          <span>{draftCount} 筆自動草稿待確認（確認牆＝鎖定並計入彙總）</span>
          <button
            type="button"
            className="underline hover:text-sky-950"
            onClick={onConfirmDrafts}
          >
            全部確認並鎖定
          </button>
          <button
            type="button"
            className="underline hover:text-sky-950"
            onClick={onClearDrafts}
          >
            清除草稿
          </button>
        </div>
      )}
      {summary && (
        <div>
          <Row
            label="全案牆面積"
            m2={summary.interiorWallM2 + summary.exteriorWallM2}
            ping={summary.interiorWallPing + summary.exteriorWallPing}
            overridden={
              summary.usedOverrides.interiorWall ||
              summary.usedOverrides.exteriorWall
            }
            lengthDecimals={lengthDecimals}
            onOverride={(v) =>
              onOverridesChange({
                ...annotation.overrides,
                interiorWallM2: v,
                exteriorWallM2: undefined,
              })
            }
          />
          <p className="border-b border-slate-200 py-1.5 text-[11px] text-slate-600">
            全案牆長{" "}
            <span className="tabular-nums font-medium text-slate-900">
              {formatM2(summary.wallLengthM, lengthDecimals)} m
            </span>
          </p>
          <Row
            label="地板（鎖定空間多邊形）"
            m2={summary.floorM2}
            ping={summary.floorPing}
            overridden={summary.usedOverrides.floor}
            lengthDecimals={lengthDecimals}
            onOverride={(v) =>
              onOverridesChange({ ...annotation.overrides, floorM2: v })
            }
          />
        </div>
      )}
      {summary && (summary.spaceWallGroups?.length ?? 0) > 0 && (
        <div className="space-y-1">
          <h3 className="text-xs font-semibold text-slate-800">
            各空間群組牆長／牆面積
          </h3>
          <ul className="space-y-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-2">
            {(summary.spaceWallGroups ?? []).map((g) => (
              <li
                key={g.spaceId ?? "__unassigned__"}
                className="flex items-start justify-between gap-2 text-[11px]"
              >
                <div className="min-w-0 text-slate-800">
                  <span className="font-medium">{g.label}</span>
                  <span className="ml-1 text-slate-500">
                    · {g.wallCount} 段
                  </span>
                </div>
                <div className="shrink-0 text-right tabular-nums text-slate-900">
                  {formatM2(g.lengthM, lengthDecimals)} m
                  <div className="text-[10px] text-slate-600">
                    {formatM2(g.wallM2, lengthDecimals)} m² ·{" "}
                    {formatPing(g.wallPing, lengthDecimals)} 坪
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {summary && !summary.usedOverrides.floor && (
        <div className="space-y-1">
          <h3 className="text-xs font-semibold text-slate-800">
            鎖定空間地板
          </h3>
          <RegionList summary={summary} lengthDecimals={lengthDecimals} />
        </div>
      )}
      <p className="text-[10px] text-slate-500">
        牆面積＝鎖定牆長×牆高（可依空間分組；舊確認牆相容）。地板＝鎖定綠框多邊形（與牆脫鉤）。坪＝m²÷3.305785。
      </p>
    </section>
  );
}
