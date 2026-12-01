"use client";

import { useState } from "react";
import {
  imageFileToSize,
  loadPdfDocument,
  renderPdfPageToBlob,
} from "@/lib/pdf";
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
  const [pendingPdf, setPendingPdf] = useState<{
    blob: Blob;
    fileName: string;
    pageCount: number;
    buffer: ArrayBuffer;
  } | null>(null);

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
        setPendingPdf({
          blob: file,
          fileName: file.name,
          pageCount,
          buffer,
        });
        // 預設渲染第 1 頁
        const rendered = await renderPdfPageToBlob(pdf, 1);
        const plan: FloorPlanRecord = {
          id: floorPlan?.id ?? newId(),
          projectId,
          mimeType: "application/pdf",
          fileName: file.name,
          blob: file,
          page: 1,
          pageCount,
          pageImageBlob: rendered.blob,
          pageWidth: rendered.width,
          pageHeight: rendered.height,
          drawingMeta: floorPlan?.drawingMeta,
          scale: floorPlan?.scale,
          updatedAt: Date.now(),
        };
        await onSaved(plan);
        const existing = floorPlan
          ? null
          : emptyAnnotation(projectId, plan.id);
        if (existing) await saveAnnotation(existing);
        setMessage(`已載入 PDF（共 ${pageCount} 頁），目前第 1 頁`);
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
          updatedAt: Date.now(),
        };
        setPendingPdf(null);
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

  async function selectPage(page: number) {
    if (!floorPlan && !pendingPdf) return;
    setBusy(true);
    setMessage(null);
    try {
      const srcBlob = pendingPdf?.blob ?? floorPlan!.blob;
      const buffer = pendingPdf?.buffer ?? (await srcBlob.arrayBuffer());
      const { pdf, pageCount } = await loadPdfDocument(buffer);
      const rendered = await renderPdfPageToBlob(pdf, page);
      const plan: FloorPlanRecord = {
        id: floorPlan?.id ?? newId(),
        projectId,
        mimeType: "application/pdf",
        fileName: pendingPdf?.fileName ?? floorPlan!.fileName,
        blob: srcBlob,
        page,
        pageCount,
        pageImageBlob: rendered.blob,
        pageWidth: rendered.width,
        pageHeight: rendered.height,
        drawingMeta: floorPlan?.drawingMeta,
        scale: floorPlan?.scale,
        updatedAt: Date.now(),
      };
      await onSaved(plan);
      setMessage(`已切換至第 ${page} 頁`);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "選頁失敗");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold tracking-wide text-slate-200">
        平面圖上傳
      </h2>
      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-md border border-dashed border-slate-600 bg-slate-900/50 px-3 py-6 text-center text-sm text-slate-300 hover:border-teal-600/60 hover:bg-slate-900">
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
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-slate-400">頁碼</span>
            <input
              type="number"
              min={1}
              max={pdfPages ?? floorPlan?.pageCount ?? 1}
              defaultValue={floorPlan?.page ?? 1}
              className="w-20 rounded border border-slate-600 bg-slate-900 px-2 py-1 text-slate-100"
              onBlur={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n)) void selectPage(n);
              }}
            />
            <span className="text-xs text-slate-500">
              / {pdfPages ?? floorPlan?.pageCount}
            </span>
            <button
              type="button"
              className="rounded bg-teal-800/80 px-2 py-1 text-xs text-teal-50 hover:bg-teal-700"
              disabled={busy}
              onClick={() => {
                const input = document.querySelector<HTMLInputElement>(
                  'input[type="number"]',
                );
                const n = Number(input?.value ?? floorPlan?.page ?? 1);
                void selectPage(n);
              }}
            >
              套用頁面
            </button>
          </div>
        )}

      {floorPlan && (
        <p className="truncate text-xs text-slate-400">
          目前：{floorPlan.fileName}
          {floorPlan.mimeType === "application/pdf"
            ? ` · 第 ${floorPlan.page} 頁`
            : ""}
        </p>
      )}
      {message && <p className="text-xs text-teal-300/90">{message}</p>}
    </section>
  );
}
