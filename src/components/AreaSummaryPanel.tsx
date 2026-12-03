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
        尚無鎖定綠框群組。請於「區域群組」命名並鎖定；地板只認鎖定綠框內牆線閉合。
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
            <span className="font-medium">{r.label ?? `區域 ${i + 1}`}</span>
            <span className="ml-1 text-slate-500">
              · {r.wallCount} 段牆
              {r.closed ? "" : " · 未閉合"}
            </span>
          </div>
          <div className="shrink-0 text-right tabular-nums text-slate-900">
            {r.closed ? (
              <>
                {formatM2(r.areaM2, lengthDecimals)} m²
                <div className="text-[10px] text-slate-600">
                  {formatPing(r.areaPing, lengthDecimals)} 坪
                </div>
              </>
            ) : (
              <span className="text-amber-800">—</span>
            )}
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
          尚未完成圖面基本資料，面積暫為 0。請先於「圖面基本資料」分頁填紙幅與繪圖比例。
        </p>
      )}
      {scaleSource === "drawingMeta" && (
        <p className="rounded border border-slate-300 bg-slate-50 px-2 py-1.5 text-[11px] text-slate-700">
          換算來源：紙幅＋繪圖比例。可用「比例尺」工具兩點量測做覆寫校正。
        </p>
      )}
      {scaleSource === "manual" && (
        <div className="rounded border border-sky-200 bg-sky-50 px-2 py-1.5 text-[11px] text-sky-900">
          換算來源：手動兩點比例尺（覆寫中）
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
          <span>{draftCount} 筆自動草稿待確認</span>
          <button
            type="button"
            className="underline hover:text-sky-950"
            onClick={onConfirmDrafts}
          >
            全部確認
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
            label="一般牆"
            m2={summary.interiorWallM2}
            ping={summary.interiorWallPing}
            overridden={summary.usedOverrides.interiorWall}
            lengthDecimals={lengthDecimals}
            onOverride={(v) =>
              onOverridesChange({ ...annotation.overrides, interiorWallM2: v })
            }
          />
          <Row
            label="主牆"
            m2={summary.exteriorWallM2}
            ping={summary.exteriorWallPing}
            overridden={summary.usedOverrides.exteriorWall}
            lengthDecimals={lengthDecimals}
            onOverride={(v) =>
              onOverridesChange({ ...annotation.overrides, exteriorWallM2: v })
            }
          />
          <Row
            label="地板（鎖定綠框＋牆線閉合）"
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
      {summary && !summary.usedOverrides.floor && (
        <div className="space-y-1">
          <h3 className="text-xs font-semibold text-slate-800">
            鎖定綠框群組地板
          </h3>
          <RegionList summary={summary} lengthDecimals={lengthDecimals} />
        </div>
      )}
      <p className="text-[10px] text-slate-500">
        牆面積＝確認長度×牆高加總。地板＝**鎖定綠框群組**內牆線閉合面積（紫辨識區不計）；未閉合顯示
        —。坪＝m²÷3.305785。
      </p>
    </section>
  );
}
