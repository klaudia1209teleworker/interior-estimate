"use client";

import { useState } from "react";
import {
  imageFileToSize,
  loadPdfDocument,
  renderPdfPageToBlob,
} from "@/lib/pdf";
import { resolveBasePage } from "@/lib/page-align";
import { emptyAnnotation, saveAnnotation } from "@/lib/db";
import type { FloorPlanRecord } from "@/lib/types";
import { newId } from "@/lib/units";

interface Props {
  projectId: string;
  floorPlan: FloorPlanRecord | null;
  onSaved: (plan: FloorPlanRecord) => Promise<void>;
}

export function UploadPanel({ projectId, floorPlan, onSaved }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pdfPages, setPdfPages] = useState<number | null>(
    floorPlan?.mimeType === "application/pdf" ? floorPlan.pageCount : null,
  );

  async function handleFile(file: File) {
    setBusy(true);
    setMessage(null);
    try {
      const isPdf =
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf");

      if (isPdf) {
        const buffer = await file.arrayBuffer();
        const { pdf, pageCount } = await loadPdfDocument(buffer);
        setPdfPages(pageCount);
        const basePage = 1;
        const rendered = await renderPdfPageToBlob(pdf, basePage);
        const plan: FloorPlanRecord = {
          id: floorPlan?.id ?? newId(),
          projectId,
          mimeType: "application/pdf",
          fileName: file.name,
          blob: file,
          page: basePage,
          pageCount,
          pageImageBlob: rendered.blob,
          pageWidth: rendered.width,
          pageHeight: rendered.height,
          drawingMeta: floorPlan?.drawingMeta,
          scale: floorPlan?.scale,
          basePage,
          coordWidth: rendered.width,
          coordHeight: rendered.height,
          overlayPages: [],
          pageAlignments: floorPlan?.pageAlignments,
          updatedAt: Date.now(),
        };
        await onSaved(plan);
        if (!floorPlan) {
          await saveAnnotation(emptyAnnotation(projectId, plan.id));
        }
        setMessage(
          `已載入 PDF（共 ${pageCount} 頁）。標註座標系＝第 ${basePage} 頁；換頁共用標註。`,
        );
      } else {
        const size = await imageFileToSize(file);
        const plan: FloorPlanRecord = {
          id: floorPlan?.id ?? newId(),
          projectId,
          mimeType: file.type || "image/png",
          fileName: file.name,
          blob: file,
          page: 1,
          pageCount: 1,
          pageImageBlob: file,
          pageWidth: size.width,
          pageHeight: size.height,
          drawingMeta: floorPlan?.drawingMeta,
          scale: floorPlan?.scale,
          basePage: 1,
          coordWidth: size.width,
          coordHeight: size.height,
          overlayPages: [],
          pageAlignments: undefined,
          updatedAt: Date.now(),
        };
        setPdfPages(null);
        await onSaved(plan);
        if (!floorPlan) {
          await saveAnnotation(emptyAnnotation(projectId, plan.id));
        }
        setMessage(`已載入圖片 ${size.width}×${size.height}`);
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "上傳失敗");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold tracking-wide text-slate-800">
        平面圖上傳
      </h2>
      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-6 text-center text-sm text-slate-700 hover:border-teal-600/60 hover:bg-white">
        <span>{busy ? "處理中…" : "選擇 PDF 或圖片"}</span>
        <span className="text-xs text-slate-500">
          可使用 public/sample-floorplan.pdf 測試
        </span>
        <input
          type="file"
          accept="application/pdf,image/*"
          className="hidden"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
          }}
        />
      </label>

      {(pdfPages || floorPlan?.pageCount) &&
        (pdfPages ?? floorPlan?.pageCount ?? 0) > 1 && (
          <p className="text-[11px] text-slate-600">
            多頁控制請見下方「多頁疊合」：換頁共用標註、可疊加與鎖定對齊。
          </p>
        )}

      {floorPlan && (
        <p className="truncate text-xs text-slate-600">
          目前：{floorPlan.fileName}
          {floorPlan.mimeType === "application/pdf"
            ? ` · 第 ${floorPlan.page} 頁／共 ${floorPlan.pageCount} · 基準第 ${resolveBasePage(floorPlan)} 頁`
            : ""}
        </p>
      )}
      {message && <p className="text-xs text-teal-700">{message}</p>}
    </section>
  );
}
