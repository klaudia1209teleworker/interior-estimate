"use client";

import { getPageAlignment } from "@/lib/page-align";
import type { FloorPlanRecord, PageAlignment } from "@/lib/types";

interface Props {
  floorPlan: FloorPlanRecord;
  alignMode: boolean;
  alignDraft: PageAlignment | null;
  onAlignModeChange: (on: boolean) => void;
  onAlignDraftChange: (next: PageAlignment) => void;
  onSave: (next: FloorPlanRecord) => void;
}

export function PageLayersPanel({
  floorPlan,
  alignMode,
  alignDraft,
  onAlignModeChange,
  onAlignDraftChange,
  onSave,
}: Props) {
  if (floorPlan.mimeType !== "application/pdf" || floorPlan.pageCount <= 1) {
    return null;
  }

  const current = floorPlan.page;
  const draft = alignDraft ?? getPageAlignment(floorPlan, current);

  function lockAlignment() {
    const list = [...(floorPlan.pageAlignments ?? [])];
    const idx = list.findIndex((a) => a.page === current);
    const entry: PageAlignment = {
      page: current,
      offsetX: draft.offsetX,
      offsetY: draft.offsetY,
      scale: draft.scale > 0 ? draft.scale : 1,
    };
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);
    onSave({ ...floorPlan, pageAlignments: list });
    onAlignModeChange(false);
  }

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-slate-800">底圖對齊</h2>
      <p className="text-[11px] leading-relaxed text-slate-600">
        切換底圖頁請用上方功能列。空間與牆面標註全案共用；換頁只換底圖。需要時可微調圖面後鎖定對齊。
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={`rounded border px-2 py-1 text-[11px] font-medium ${
            alignMode
              ? "border-teal-700 bg-teal-700 text-white"
              : "border-slate-300 bg-white text-slate-900 hover:bg-slate-100"
          }`}
          onClick={() => {
            if (!alignMode) {
              onAlignDraftChange(getPageAlignment(floorPlan, current));
              onAlignModeChange(true);
            } else {
              onAlignModeChange(false);
            }
          }}
        >
          微調圖面
        </button>
        <button
          type="button"
          className="rounded border border-teal-700 bg-teal-50 px-2 py-1 text-[11px] font-medium text-teal-950 hover:bg-teal-100 disabled:opacity-40"
          disabled={!alignMode}
          onClick={lockAlignment}
        >
          鎖定對齊
        </button>
      </div>
    </section>
  );
}
