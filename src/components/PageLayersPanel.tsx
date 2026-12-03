"use client";

import {
  clearPageAlignment,
  getPageAlignment,
  isAlignmentLocked,
  resolveBasePage,
} from "@/lib/page-align";
import type { FloorPlanRecord, PageAlignment } from "@/lib/types";

interface Props {
  floorPlan: FloorPlanRecord;
  alignMode: boolean;
  alignGuideDraw: boolean;
  alignDraft: PageAlignment | null;
  onAlignModeChange: (on: boolean) => void;
  onAlignGuideDrawChange: (on: boolean) => void;
  onAlignDraftChange: (next: PageAlignment) => void;
  /** 鎖定對齊或開始疊加時清除對齊輔助線 */
  onClearAlignGuides: () => void;
  onSave: (next: FloorPlanRecord) => void;
  onChangePage: (page: number) => void;
}

export function PageLayersPanel({
  floorPlan,
  alignMode,
  alignGuideDraw,
  alignDraft,
  onAlignModeChange,
  onAlignGuideDrawChange,
  onAlignDraftChange,
  onClearAlignGuides,
  onSave,
  onChangePage,
}: Props) {
  if (floorPlan.mimeType !== "application/pdf" || floorPlan.pageCount <= 1) {
    return null;
  }

  const basePage = resolveBasePage(floorPlan);
  const current = floorPlan.page;
  const overlays = new Set(floorPlan.overlayPages ?? []);
  const locked = isAlignmentLocked(floorPlan, current);
  const draft = alignDraft ?? getPageAlignment(floorPlan, current);

  function setBasePage(page: number) {
    onSave({
      ...floorPlan,
      basePage: page,
      // 切換基準頁時，若尚無座標系則等該頁渲染後由外層鎖定尺寸
      updatedAt: Date.now(),
    });
  }

  /** 下拉選一頁疊加；選「不疊加」清除。MVP 單頁疊加（資料仍為 overlayPages[]）。 */
  function setOverlayPage(page: number | null) {
    onSave({
      ...floorPlan,
      overlayPages:
        page == null || page === floorPlan.page
          ? []
          : [page],
    });
  }

  const overlaySelected =
    [...overlays].find((p) => p !== current) ?? "";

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
    onClearAlignGuides();
    onSave({ ...floorPlan, pageAlignments: list });
    onAlignGuideDrawChange(false);
    onAlignModeChange(false);
  }

  function resetAlignment() {
    onSave({
      ...floorPlan,
      pageAlignments: clearPageAlignment(floorPlan, current),
    });
    onAlignDraftChange({ page: current, offsetX: 0, offsetY: 0, scale: 1 });
    onAlignModeChange(false);
  }

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-slate-800">多頁疊合</h2>
      <p className="text-[11px] leading-relaxed text-slate-600">
        標註綁基準頁座標系；換頁只換底圖，內容牆線留在畫板上。預設同尺寸原點對齊；可微調後鎖定。疊加他頁請用下拉選頁；疊加時保留內容牆，對齊輔助線會清除／隱藏。
      </p>

      <label className="flex items-center justify-between gap-2 text-xs text-slate-700">
        <span>基準頁</span>
        <select
          className="rounded border border-slate-300 bg-white px-2 py-1 text-slate-900"
          value={basePage}
          onChange={(e) => setBasePage(Number(e.target.value))}
        >
          {Array.from({ length: floorPlan.pageCount }, (_, i) => i + 1).map(
            (p) => (
              <option key={p} value={p}>
                第 {p} 頁{p === 1 ? "（預設）" : ""}
              </option>
            ),
          )}
        </select>
      </label>

      <label className="flex items-center justify-between gap-2 text-xs text-slate-700">
        <span>目前底圖頁</span>
        <select
          className="rounded border border-slate-300 bg-white px-2 py-1 text-slate-900"
          value={current}
          onChange={(e) => onChangePage(Number(e.target.value))}
        >
          {Array.from({ length: floorPlan.pageCount }, (_, i) => i + 1).map(
            (p) => (
              <option key={p} value={p}>
                第 {p} 頁{p === basePage ? " · 基準" : ""}
              </option>
            ),
          )}
        </select>
      </label>

      <label className="flex items-center justify-between gap-2 text-xs text-slate-700">
        <span>疊加顯示其他頁</span>
        {floorPlan.pageCount <= 1 ? (
          <span className="text-[11px] text-slate-500">無其他頁</span>
        ) : (
          <select
            className="rounded border border-slate-300 bg-white px-2 py-1 text-slate-900"
            value={overlaySelected === "" ? "" : String(overlaySelected)}
            onChange={(e) => {
              const v = e.target.value;
              setOverlayPage(v === "" ? null : Number(v));
            }}
          >
            <option value="">不疊加</option>
            {Array.from({ length: floorPlan.pageCount }, (_, i) => i + 1)
              .filter((p) => p !== current)
              .map((p) => (
                <option key={p} value={p}>
                  第 {p} 頁{p === basePage ? " · 基準" : ""}
                </option>
              ))}
          </select>
        )}
      </label>

      <div className="space-y-1.5 rounded border border-slate-200 bg-white px-2 py-2">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-700">
          <span className="font-medium text-slate-900">底圖對齊（第 {current} 頁）</span>
          {locked ? (
            <span className="text-teal-700">已鎖定</span>
          ) : (
            <span className="text-slate-500">原點對齊</span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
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
                onAlignGuideDrawChange(false);
                onAlignModeChange(false);
              }
            }}
          >
            {alignMode ? "取消微調" : "微調對齊"}
          </button>
          <button
            type="button"
            className={`rounded border px-2 py-1 text-[11px] font-medium disabled:opacity-40 ${
              alignGuideDraw
                ? "border-fuchsia-700 bg-fuchsia-700 text-white"
                : "border-slate-300 bg-white text-slate-900 hover:bg-slate-100"
            }`}
            disabled={!alignMode}
            title="僅對齊用，非內容牆；鎖定或疊加後清除"
            onClick={() => onAlignGuideDrawChange(!alignGuideDraw)}
          >
            {alignGuideDraw ? "輔助線繪製中" : "畫對齊輔助線"}
          </button>
          <button
            type="button"
            className="rounded border border-teal-700 bg-teal-50 px-2 py-1 text-[11px] font-medium text-teal-950 hover:bg-teal-100 disabled:opacity-40"
            disabled={!alignMode}
            onClick={lockAlignment}
          >
            鎖定對齊
          </button>
          <button
            type="button"
            className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-100"
            onClick={resetAlignment}
          >
            重設為原點
          </button>
        </div>
        {alignMode && (
          <p className="text-[10px] text-slate-600">
            {alignGuideDraw
              ? "點選畫對齊輔助線（紫虛線）；雙擊／Enter 完成。內容牆（紅／藍）不會被清掉。"
              : "拖曳平移底圖、滾輪縮放；內容標註固定在基準座標系。"}{" "}
            偏移 {draft.offsetX.toFixed(0)},{draft.offsetY.toFixed(0)} · 縮放{" "}
            {draft.scale.toFixed(2)}
          </p>
        )}
      </div>
    </section>
  );
}
