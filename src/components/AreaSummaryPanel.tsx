"use client";

import type { AnnotationRecord, AreaSummary } from "@/lib/types";
import { formatM2, formatPing } from "@/lib/units";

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
}

function Row({
  label,
  m2,
  ping,
  overridden,
  onOverride,
}: {
  label: string;
  m2: number;
  ping: number;
  overridden: boolean;
  onOverride: (value: number | undefined) => void;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto_auto] items-center gap-2 border-b border-slate-800 py-2 text-sm last:border-0">
      <div>
        <div className="text-slate-200">{label}</div>
        {overridden && (
          <div className="text-[10px] text-amber-400">已手動覆寫</div>
        )}
      </div>
      <div className="text-right tabular-nums text-slate-100">
        {formatM2(m2)} m²
        <div className="text-xs text-slate-400">{formatPing(ping)} 坪</div>
      </div>
      <div className="flex flex-col gap-1">
        <button
          type="button"
          className="rounded border border-slate-600 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
          onClick={() => {
            const raw = window.prompt(
              `${label} 面積覆寫（m²）`,
              String(m2.toFixed(2)),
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
            className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-400 hover:bg-slate-800"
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
}: Props) {
  if (!annotation) {
    return (
      <section>
        <h2 className="text-sm font-semibold text-slate-200">面積彙總</h2>
        <p className="mt-2 text-xs text-slate-500">上傳並標註後顯示</p>
      </section>
    );
  }

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-slate-200">面積彙總</h2>
      {scaleSource === "none" && (
        <p className="rounded border border-amber-700/50 bg-amber-950/40 px-2 py-1.5 text-xs text-amber-200">
          尚未完成圖面基本資料，面積暫為 0。請先填紙幅與繪圖比例。
        </p>
      )}
      {scaleSource === "drawingMeta" && (
        <p className="rounded border border-slate-700 bg-slate-900/50 px-2 py-1.5 text-[11px] text-slate-300">
          換算來源：紙幅＋繪圖比例。可用「比例尺」工具兩點量測做覆寫校正。
        </p>
      )}
      {scaleSource === "manual" && (
        <div className="rounded border border-sky-800/50 bg-sky-950/30 px-2 py-1.5 text-[11px] text-sky-100">
          換算來源：手動兩點比例尺（覆寫中）
          {onClearManualScale && (
            <button
              type="button"
              className="ml-2 underline hover:text-white"
              onClick={onClearManualScale}
            >
              清除覆寫、改用紙幅比例
            </button>
          )}
        </div>
      )}
      {draftCount > 0 && (
        <div className="flex flex-wrap gap-2 rounded border border-sky-800/50 bg-sky-950/30 px-2 py-1.5 text-xs text-sky-100">
          <span>{draftCount} 筆自動草稿待確認</span>
          <button
            type="button"
            className="underline hover:text-white"
            onClick={onConfirmDrafts}
          >
            全部確認
          </button>
          <button
            type="button"
            className="underline hover:text-white"
            onClick={onClearDrafts}
          >
            清除草稿
          </button>
        </div>
      )}
      {summary && (
        <div>
          <Row
            label="內牆"
            m2={summary.interiorWallM2}
            ping={summary.interiorWallPing}
            overridden={summary.usedOverrides.interiorWall}
            onOverride={(v) =>
              onOverridesChange({ ...annotation.overrides, interiorWallM2: v })
            }
          />
          <Row
            label="外牆"
            m2={summary.exteriorWallM2}
            ping={summary.exteriorWallPing}
            overridden={summary.usedOverrides.exteriorWall}
            onOverride={(v) =>
              onOverridesChange({ ...annotation.overrides, exteriorWallM2: v })
            }
          />
          <Row
            label="地板"
            m2={summary.floorM2}
            ping={summary.floorPing}
            overridden={summary.usedOverrides.floor}
            onOverride={(v) =>
              onOverridesChange({ ...annotation.overrides, floorM2: v })
            }
          />
        </div>
      )}
      <p className="text-[10px] text-slate-500">
        牆面積 = 折線長度 × 牆高；坪 = m² ÷ 3.305785。僅計入已確認標註。
      </p>
    </section>
  );
}
