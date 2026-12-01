/**
 * PDF 多頁渲染快取（記憶體）：換頁／疊加共用，不改標註座標。
 */
import { loadPdfDocument, renderPdfPageToBlob } from "./pdf";

export interface RenderedPageImage {
  page: number;
  blob: Blob;
  width: number;
  height: number;
  url: string;
}

export class PageImageCache {
  private cache = new Map<number, RenderedPageImage>();
  private pdfBuffer: ArrayBuffer | null = null;
  private loading = new Map<number, Promise<RenderedPageImage>>();

  clear() {
    for (const entry of this.cache.values()) {
      URL.revokeObjectURL(entry.url);
    }
    this.cache.clear();
    this.loading.clear();
    this.pdfBuffer = null;
  }

  setSourceBuffer(buffer: ArrayBuffer) {
    // 換檔時清空
    this.clear();
    this.pdfBuffer = buffer.slice(0);
  }

  /** 圖片（單頁）直接放入 */
  putImage(blob: Blob, width: number, height: number) {
    this.clear();
    const url = URL.createObjectURL(blob);
    this.cache.set(1, { page: 1, blob, width, height, url });
  }

  /** 僅設定 PDF 原始 buffer（不清快取） */
  setPdfBuffer(buffer: ArrayBuffer) {
    this.pdfBuffer = buffer.slice(0);
  }

  /** 以既有渲染結果植入快取（避免換頁前重渲） */
  seed(page: number, blob: Blob, width: number, height: number) {
    const prev = this.cache.get(page);
    if (prev?.blob === blob && prev.width === width && prev.height === height) {
      return prev;
    }
    if (prev) URL.revokeObjectURL(prev.url);
    const url = URL.createObjectURL(blob);
    const entry: RenderedPageImage = { page, blob, width, height, url };
    this.cache.set(page, entry);
    return entry;
  }

  get(page: number): RenderedPageImage | undefined {
    return this.cache.get(page);
  }

  async ensure(
    page: number,
    fallbackBlob?: Blob,
  ): Promise<RenderedPageImage> {
    const hit = this.cache.get(page);
    if (hit) return hit;
    const inflight = this.loading.get(page);
    if (inflight) return inflight;

    const task = (async () => {
      let buffer = this.pdfBuffer;
      if (!buffer && fallbackBlob) {
        buffer = await fallbackBlob.arrayBuffer();
        this.pdfBuffer = buffer.slice(0);
      }
      if (!buffer) {
        throw new Error("尚無 PDF 資料可渲染頁面");
      }
      const { pdf } = await loadPdfDocument(buffer);
      const rendered = await renderPdfPageToBlob(pdf, page);
      const url = URL.createObjectURL(rendered.blob);
      const entry: RenderedPageImage = {
        page,
        blob: rendered.blob,
        width: rendered.width,
        height: rendered.height,
        url,
      };
      this.cache.set(page, entry);
      return entry;
    })();

    this.loading.set(page, task);
    try {
      return await task;
    } finally {
      this.loading.delete(page);
    }
  }
}
