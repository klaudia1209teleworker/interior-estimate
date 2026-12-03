"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";

let workerReady = false;

async function ensurePdfjs() {
  const pdfjs = await import("pdfjs-dist");
  if (!workerReady) {
    // 本機 public worker（勿改用雲端 CDN）
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    workerReady = true;
  }
  return pdfjs;
}

export async function loadPdfDocument(data: ArrayBuffer): Promise<{
  pdf: PDFDocumentProxy;
  pageCount: number;
}> {
  const pdfjs = await ensurePdfjs();
  const pdf = await pdfjs.getDocument({ data: data.slice(0) }).promise;
  return { pdf, pageCount: pdf.numPages };
}

export async function renderPdfPageToBlob(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  scale = 1.5,
): Promise<{ blob: Blob; width: number; height: number }> {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("無法建立 canvas context");

  await page.render({ canvas, canvasContext: ctx, viewport }).promise;

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("轉檔失敗"))),
      "image/png",
    );
  });

  return { blob, width: canvas.width, height: canvas.height };
}

export async function blobToObjectUrl(blob: Blob): Promise<string> {
  return URL.createObjectURL(blob);
}

export async function imageFileToSize(
  blob: Blob,
): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadHtmlImage(url);
    return { width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("圖片載入失敗"));
    img.src = src;
  });
}
