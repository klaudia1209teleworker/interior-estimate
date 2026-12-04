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
  /** 確認紙幅／比例（會觸發圖面辨識） */
  onSave: (meta: DrawingMeta) => Promise<void> | void;
  /** 僅更新設定（如小數位數），不重跑辨識 */
  onPatchSettings?: (meta: DrawingMeta) => Promise<void> | void;
  /** 辨識進行中：避免重複點擊 */
  busy?: boolean;
}

export function DrawingMetaPanel({
  floorPlan,
  onSave,
  onPatchSettings,
  busy = false,
}: Props) {
  const complete = isDrawingMetaComplete(floorPlan.drawingMeta);
  // 父層以 key={floorPlan.id} 換檔重掛；勿用 confirmedAt 當 key（會清訊息、打斷點擊鏈）
  const [draft, setDraft] = useState<DrawingMeta>(
    () => floorPlan.drawingMeta ?? defaultDrawingMeta(),
  );
  const [customScale, setCustomScale] = useState(() => {
    const n = floorPlan.drawingMeta?.scaleDenominator ?? 50;
    return !(SCALE_PRESETS as readonly number[]).includes(n);
  });
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const extent = realWorldExtentM(draft);
  const canConfirm =
    draft.scaleDenominator > 0 &&
    (draft.paperSize !== "custom" ||
      ((draft.customWidthMm ?? 0) > 0 && (draft.customHeightMm ?? 0) > 0));

  async function confirm() {
    if (!canConfirm || saving || busy) {
      if (!canConfirm) setMessage("請完整填寫紙幅與繪圖比例");
      return;
    }
    const next: DrawingMeta = {
      ...draft,
      confirmedAt: Date.now(),
    };
    setSaving(true);
    setMessage(
      complete
        ? "步驟1：正在更新紫識別區…"
        : "步驟1：確認資料並辨識紫識別區…",
    );
    try {
      await onSave(next);
      setMessage(
        `已確認：${describeDrawingMeta(next)}（步驟1 完成；請續步驟2 空間 → 步驟3 牆）`,
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "儲存或辨識失敗");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-800">圖面資料</h2>
        {complete ? (
          <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[10px] text-teal-700">
            已填
          </span>
        ) : (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800">
            標註前必填
          </span>
        )}
      </div>

      {!complete && (
        <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900">
          請先設定紙幅與繪圖比例。確認後只跑步驟1（紫識別區）；空間與牆請在「底圖／面積」分頁接續步驟2、3。比例相關皆在此，不占功能列。
        </p>
      )}

      <label className="block text-xs text-slate-600">
        紙幅
        <select
          className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-slate-900"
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
          <label className="text-xs text-slate-600">
            寬（mm）
            <input
              type="number"
              min={1}
              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-slate-900"
              value={draft.customWidthMm ?? ""}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  customWidthMm: Number(e.target.value) || undefined,
                }))
              }
            />
          </label>
          <label className="text-xs text-slate-600">
            高（mm）
            <input
              type="number"
              min={1}
              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-slate-900"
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

      <label className="block text-xs text-slate-600">
        方向
        <select
          className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-slate-900"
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
        <div className="text-xs text-slate-600">繪圖比例</div>
        <div className="flex flex-wrap gap-1">
          {SCALE_PRESETS.map((n) => (
            <button
              key={n}
              type="button"
              className={`rounded px-2 py-1 text-[11px] ${
                !customScale && draft.scaleDenominator === n
                  ? "bg-teal-700 text-white"
                  : "border border-slate-300 text-slate-700 hover:bg-slate-100"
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
                : "border border-slate-300 text-slate-700 hover:bg-slate-100"
            }`}
            onClick={() => setCustomScale(true)}
          >
            自訂
          </button>
        </div>
        {customScale && (
          <label className="flex items-center gap-2 text-xs text-slate-600">
            1:
            <input
              type="number"
              min={1}
              className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-slate-900"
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
        <p className="text-[11px] text-slate-600">
          依紙幅＋比例，整張圖約對應實際{" "}
          <span className="tabular-nums text-slate-800">
            {extent.widthM.toFixed(draft.lengthDecimalPlaces === 3 ? 3 : 2)} ×{" "}
            {extent.heightM.toFixed(draft.lengthDecimalPlaces === 3 ? 3 : 2)} m
          </span>
          {floorPlan.pageWidth && floorPlan.pageHeight ? (
            <span className="text-slate-500">
              {" "}
              （影像 {floorPlan.pageWidth}×{floorPlan.pageHeight} px）
            </span>
          ) : null}
        </p>
      )}

      <div className="space-y-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-2">
        <h3 className="text-xs font-semibold text-slate-800">設定值</h3>
        <label className="flex items-center justify-between gap-2 text-xs text-slate-700">
          <span>長度小數位數</span>
          <select
            className="rounded border border-slate-300 bg-white px-2 py-1 text-slate-900"
            value={draft.lengthDecimalPlaces === 3 ? 3 : 2}
            onChange={(e) => {
              const places: 2 | 3 = Number(e.target.value) === 3 ? 3 : 2;
              const next: DrawingMeta = {
                ...draft,
                lengthDecimalPlaces: places,
              };
              setDraft(next);
              // 已確認過的圖面：設定立刻寫入，不重跑辨識
              if (complete && onPatchSettings) {
                void onPatchSettings({
                  ...next,
                  confirmedAt:
                    floorPlan.drawingMeta?.confirmedAt ?? Date.now(),
                });
                setMessage(`長度小數位數已設為 ${places}`);
              }
            }}
          >
            <option value={2}>2（預設）</option>
            <option value={3}>3</option>
          </select>
        </label>
        <p className="text-[10px] text-slate-500">
          套用牆長標籤、右側牆段列表與相關公尺顯示。
        </p>
      </div>

      <button
        type="button"
        disabled={!canConfirm || saving || busy}
        className="w-full rounded bg-teal-700 py-2 text-sm font-medium text-white hover:bg-teal-600 disabled:opacity-40"
        onClick={() => void confirm()}
      >
        {saving || busy
          ? "步驟1 辨識中…"
          : complete
            ? "更新並重新辨識圖面"
            : "確認並圖面辨識"}
      </button>
      <p className="text-[10px] text-slate-500">
        此鈕＝步驟1（只更新紫識別區，不自動產綠框／牆）。
      </p>
      {message && <p className="text-[11px] text-teal-700">{message}</p>}
    </section>
  );
}
