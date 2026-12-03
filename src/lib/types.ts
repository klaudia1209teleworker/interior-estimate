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
  /**
   * 長度顯示小數位數（公尺）。預設 2；可改 3。
   * 寫入 drawingMeta，套用牆長標籤／右側列表／面積相關顯示。
   */
  lengthDecimalPlaces?: 2 | 3;
  /** 使用者確認時間 */
  confirmedAt?: number;
}

export interface WallSegment {
  id: string;
  kind: WallKind;
  points: Point[];
  /** 預設牆高（公尺），用於面積 = 長度 × 高 */
  heightM: number;
  /**
   * 手動確認／覆寫的實際長度（公尺）。
   * 有值時面積以此為準；否則用紙幅比例或手動比例尺由像素推算。
   */
  lengthOverrideM?: number;
  draft?: boolean;
  label?: string;
  /**
   * 對齊輔助線（僅對齊微調用，非內容牆）。
   * 疊加他頁或對齊完成後應隱藏／清除；不計入面積。
   * 未設或 false＝內容標註（主牆／一般牆）。
   */
  alignGuide?: boolean;
}

export interface FloorPolygon {
  id: string;
  points: Point[];
  draft?: boolean;
  label?: string;
  /**
   * 識別區域鎖定：微調後鎖定，才作為後續辨識範圍與地板分組容器；
   * 鎖定後沉底層且不可再選取（不擋牆線）。
   * 地板面積只認鎖定區內**牆線閉合**多邊形，框本身不計面積。
   */
  locked?: boolean;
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
  /**
   * 標註座標系基準頁（1-based）。換頁只換底圖，標註座標綁此基準尺寸。
   * 預設第 1 頁；可自選。
   */
  basePage?: number;
  /** 標註座標系寬（px）；由基準頁鎖定，換頁不改 */
  coordWidth?: number;
  /** 標註座標系高（px） */
  coordHeight?: number;
  /** 與目前頁一併半透明疊加的其他頁碼（1-based，不含目前頁） */
  overlayPages?: number[];
  /**
   * 各頁相對標註座標系的對齊（原點對齊為預設 offset0／scale1）。
   * 使用者可平移縮放底圖後「鎖定對齊」。
   */
  pageAlignments?: PageAlignment[];
  updatedAt: number;
}

/** 單頁底圖相對標註座標系的對齊變換 */
export interface PageAlignment {
  page: number;
  offsetX: number;
  offsetY: number;
  /** 相對 1:1 像素的縮放；預設 1 */
  scale: number;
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

/** 單一鎖定區域的地板面積（由區內牆線閉合算出） */
export interface RegionFloorArea {
  floorId: string;
  label?: string;
  wallCount: number;
  /** 區內牆線是否成功閉合成多邊形 */
  closed: boolean;
  areaM2: number;
  areaPing: number;
}

export interface AreaSummary {
  interiorWallM2: number;
  exteriorWallM2: number;
  /** 鎖定區域牆線閉合面積加總（覆寫除外） */
  floorM2: number;
  interiorWallPing: number;
  exteriorWallPing: number;
  floorPing: number;
  /** 各鎖定區域明細 */
  regions: RegionFloorArea[];
  /** 是否使用覆寫值 */
  usedOverrides: {
    interiorWall: boolean;
    exteriorWall: boolean;
    floor: boolean;
  };
}
