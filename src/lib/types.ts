/** 室內估價工期 — 核心型別 */

export type WallKind = "interior" | "exterior";
export type AreaKind = "interiorWall" | "exteriorWall" | "floor";
export type EditorTool =
  | "pan"
  | "scale"
  | "interiorWall"
  | "exteriorWall"
  | "floor"
  | "select";

export interface Point {
  x: number;
  y: number;
}

export interface ScaleCalibration {
  /** 畫布上兩點（像素） */
  p1: Point;
  p2: Point;
  /** 實際長度（公尺） */
  realMeters: number;
}

/** ISO 紙幅或自訂 */
export type PaperSizeId = "A0" | "A1" | "A2" | "A3" | "A4" | "A5" | "custom";
export type PaperOrientation = "portrait" | "landscape";

/**
 * 圖面基本資料（上傳／選頁後、標註前必填）
 * 用紙幅實體尺寸 × 繪圖比例換算實際公尺；手動兩點比例尺可覆寫校正。
 */
export interface DrawingMeta {
  paperSize: PaperSizeId;
  orientation: PaperOrientation;
  /** paperSize === "custom" 時的紙寬（mm） */
  customWidthMm?: number;
  /** paperSize === "custom" 時的紙高（mm） */
  customHeightMm?: number;
  /** 繪圖比例分母：50 表示 1:50 */
  scaleDenominator: number;
  /** 使用者確認時間 */
  confirmedAt?: number;
}

export interface WallSegment {
  id: string;
  kind: WallKind;
  points: Point[];
  /** 預設牆高（公尺），用於面積 = 長度 × 高 */
  heightM: number;
  draft?: boolean;
  label?: string;
}

export interface FloorPolygon {
  id: string;
  points: Point[];
  draft?: boolean;
  label?: string;
}

export interface AreaOverride {
  interiorWallM2?: number;
  exteriorWallM2?: number;
  floorM2?: number;
}

export interface FloorPlanRecord {
  id: string;
  projectId: string;
  /** mime：application/pdf | image/* */
  mimeType: string;
  fileName: string;
  /** 原始檔（PDF 或圖） */
  blob: Blob;
  /** 選定頁（1-based）；圖片固定 1 */
  page: number;
  pageCount: number;
  /** 渲染後底圖（PNG blob） */
  pageImageBlob?: Blob;
  pageWidth?: number;
  pageHeight?: number;
  /** 紙幅＋繪圖比例（標註前必填） */
  drawingMeta?: DrawingMeta;
  /**
   * 手動兩點比例尺（覆寫／校正）。
   * 若存在且有效，面積換算優先採用此值，而非 drawingMeta。
   */
  scale?: ScaleCalibration;
  updatedAt: number;
}

export interface AnnotationRecord {
  id: string;
  projectId: string;
  floorPlanId: string;
  walls: WallSegment[];
  floors: FloorPolygon[];
  overrides: AreaOverride;
  updatedAt: number;
}

export type WorkAreaLink = AreaKind | "none";

export interface WorkItem {
  id: string;
  name: string;
  unitPrice: number;
  /** 工期（天） */
  durationDays: number;
  areaLink: WorkAreaLink;
  /** 手動數量覆寫（若有則不依面積） */
  quantityOverride?: number;
  note?: string;
}

export interface PaymentRecord {
  id: string;
  amount: number;
  paidAt: string; // YYYY-MM-DD
  note?: string;
}

export interface ScheduleItem {
  workItemId: string;
  startOffsetDays: number;
}

export interface ProjectRecord {
  id: string;
  name: string;
  clientName: string;
  startDate: string; // YYYY-MM-DD
  defaultWallHeightM: number;
  workItems: WorkItem[];
  payments: PaymentRecord[];
  schedule: ScheduleItem[];
  createdAt: number;
  updatedAt: number;
}

export interface AreaSummary {
  interiorWallM2: number;
  exteriorWallM2: number;
  floorM2: number;
  interiorWallPing: number;
  exteriorWallPing: number;
  floorPing: number;
  /** 是否使用覆寫值 */
  usedOverrides: {
    interiorWall: boolean;
    exteriorWall: boolean;
    floor: boolean;
  };
}
