"use client";

import { useState } from "react";
import {
  defaultDrawingMeta,
  describeDrawingMeta,
  isDrawingMetaComplete,
  PAPER_SIZE_OPTIONS,
  realWorldExtentM,
  SCALE_PRESETS,
} from "@/lib/drawing-meta";
import type { DrawingMeta, FloorPlanRecord, PaperSizeId } from "@/lib/types";

interface Props {
  floorPlan: FloorPlanRecord;
  onSave: (meta: DrawingMeta) => Promise<void> | void;
}

export function DrawingMetaPanel({ floorPlan, onSave }: Props) {
  const complete = isDrawingMetaComplete(floorPlan.drawingMeta);
  const [draft, setDraft] = useState<DrawingMeta>(
    () => floorPlan.drawingMeta ?? defaultDrawingMeta(),
  );
  const [customScale, setCustomScale] = useState(() => {
    const n = floorPlan.drawingMeta?.scaleDenominator ?? 50;
    return !(SCALE_PRESETS as readonly number[]).includes(n);
  });
  const [message, setMessage] = useState<string | null>(null);

  const extent = realWorldExtentM(draft);
  const canConfirm =
    draft.scaleDenominator > 0 &&
    (draft.paperSize !== "custom" ||
      ((draft.customWidthMm ?? 0) > 0 && (draft.customHeightMm ?? 0) > 0));

  async function confirm() {
    if (!canConfirm) {
      setMessage("請完整填寫紙幅與繪圖比例");
      return;
    }
    const next: DrawingMeta = {
      ...draft,
      confirmedAt: Date.now(),
    };
    await onSave(next);
    setMessage(`已確認：${describeDrawingMeta(next)}`);
  }

  return (
    <section className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-200">圖面基本資料</h2>
        {complete ? (
          <span className="rounded bg-teal-900/60 px-1.5 py-0.5 text-[10px] text-teal-200">
            已填
          </span>
        ) : (
          <span className="rounded bg-amber-900/50 px-1.5 py-0.5 text-[10px] text-amber-200">
            標註前必填
          </span>
        )}
      </div>

      {!complete && (
        <p className="rounded border border-amber-800/50 bg-amber-950/40 px-2 py-1.5 text-[11px] text-amber-100">
          請先設定紙幅與繪圖比例，系統會換算實際尺寸；確認後會自動嘗試 Vision
          導入（可微調），亦可手動標註。手動比例尺可稍後校正。
        </p>
      )}

      <label className="block text-xs text-slate-400">
        紙幅
        <select
          className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
          value={draft.paperSize}
          onChange={(e) =>
            setDraft((d) => ({
              ...d,
              paperSize: e.target.value as PaperSizeId,
            }))
          }
        >
          {PAPER_SIZE_OPTIONS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>

      {draft.paperSize === "custom" && (
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-slate-400">
            寬（mm）
            <input
              type="number"
              min={1}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
              value={draft.customWidthMm ?? ""}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  customWidthMm: Number(e.target.value) || undefined,
                }))
              }
            />
          </label>
          <label className="text-xs text-slate-400">
            高（mm）
            <input
              type="number"
              min={1}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
              value={draft.customHeightMm ?? ""}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  customHeightMm: Number(e.target.value) || undefined,
                }))
              }
            />
          </label>
        </div>
      )}

      <label className="block text-xs text-slate-400">
        方向
        <select
          className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
          value={draft.orientation}
          onChange={(e) =>
            setDraft((d) => ({
              ...d,
              orientation: e.target.value as DrawingMeta["orientation"],
            }))
          }
        >
          <option value="landscape">橫式</option>
          <option value="portrait">直式</option>
        </select>
      </label>

      <div className="space-y-1.5">
        <div className="text-xs text-slate-400">繪圖比例</div>
        <div className="flex flex-wrap gap-1">
          {SCALE_PRESETS.map((n) => (
            <button
              key={n}
              type="button"
              className={`rounded px-2 py-1 text-[11px] ${
                !customScale && draft.scaleDenominator === n
                  ? "bg-teal-700 text-white"
                  : "border border-slate-700 text-slate-300 hover:bg-slate-800"
              }`}
              onClick={() => {
                setCustomScale(false);
                setDraft((d) => ({ ...d, scaleDenominator: n }));
              }}
            >
              1:{n}
            </button>
          ))}
          <button
            type="button"
            className={`rounded px-2 py-1 text-[11px] ${
              customScale
                ? "bg-teal-700 text-white"
                : "border border-slate-700 text-slate-300 hover:bg-slate-800"
            }`}
            onClick={() => setCustomScale(true)}
          >
            自訂
          </button>
        </div>
        {customScale && (
          <label className="flex items-center gap-2 text-xs text-slate-400">
            1:
            <input
              type="number"
              min={1}
              className="w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
              value={draft.scaleDenominator || ""}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  scaleDenominator: Math.max(1, Number(e.target.value) || 0),
                }))
              }
            />
          </label>
        )}
      </div>

      {extent && (
        <p className="text-[11px] text-slate-400">
          依紙幅＋比例，整張圖約對應實際{" "}
          <span className="tabular-nums text-slate-200">
            {extent.widthM.toFixed(2)} × {extent.heightM.toFixed(2)} m
          </span>
          {floorPlan.pageWidth && floorPlan.pageHeight ? (
            <span className="text-slate-500">
              {" "}
              （影像 {floorPlan.pageWidth}×{floorPlan.pageHeight} px）
            </span>
          ) : null}
        </p>
      )}

      <button
        type="button"
        disabled={!canConfirm}
        className="w-full rounded bg-teal-800 py-2 text-sm font-medium text-teal-50 hover:bg-teal-700 disabled:opacity-40"
        onClick={() => void confirm()}
      >
        {complete ? "更新並重新 Vision 導入" : "確認並 Vision 導入"}
      </button>
      {message && <p className="text-[11px] text-teal-300/90">{message}</p>}
    </section>
  );
}
