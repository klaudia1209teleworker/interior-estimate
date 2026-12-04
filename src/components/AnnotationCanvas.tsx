"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  distancePx,
  floorLockButtonRect,
  hitTestFloor,
  hitTestFloorHandle,
  hitTestFloorLockButton,
  hitTestWall,
  hitTestWallVertex,
  insertPolygonVertex,
  isGroupFloor,
  isPolygonEditable,
  isRecognitionFloor,
  movePolygonEdge,
  removePolygonVertex,
  translatePolygon,
  wallLengthM,
  wallsAfterSpaceDeleted,
  wallScaledLengthM,
} from "@/lib/area";
import type { PageAlignment } from "@/lib/types";
import type {
  AnnotationRecord,
  EditorTool,
  FloorPolygon,
  Point,
  ScaleCalibration,
  WallSegment,
} from "@/lib/types";
import { newId } from "@/lib/units";

/** 右側／表單輸入中：勿攔截 Backspace／Delete／Enter／Space 等快捷鍵 */
function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  const tag = t.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    t.isContentEditable
  );
}

type FloorDrag =
  | {
      mode: "move";
      id: string;
      start: Point;
      origPoints: Point[];
    }
  | {
      mode: "vertex";
      id: string;
      index: number;
      origPoints: Point[];
    }
  | {
      mode: "edge";
      id: string;
      index: number;
      start: Point;
      origPoints: Point[];
    };

/** 點回起點閉合空間多邊形的螢幕容差 */
const SPACE_CLOSE_SCREEN_PX = 14;

type WallDrag =
  | {
      mode: "move";
      id: string;
      start: Point;
      origPoints: Point[];
    }
  | {
      mode: "vertex";
      id: string;
      index: number;
      origPoints: Point[];
    };

/** 螢幕像素容差 → 影像座標（牆線需比綠框邊控點更容易點到） */
const WALL_HIT_SCREEN_PX = 18;
const FLOOR_HANDLE_SCREEN_PX = 10;
const WALL_VERTEX_SCREEN_PX = 14;
/** 拖曳超過此距離（螢幕 px）即視為畫線；略降以利觸控／短拖 */
const STROKE_DRAG_MIN_SCREEN_PX = 6;

export interface OverlayPageImage {
  page: number;
  url: string;
  nativeWidth: number;
  nativeHeight: number;
  alignment: PageAlignment;
}

/** 穩定空陣列：勿用 `= []` 預設，否則每次 render 新參照會讓 overlay effect 無限 setState → 白屏／點不到 */
const EMPTY_OVERLAY_IMAGES: OverlayPageImage[] = [];

interface Props {
  /** 目前頁底圖 URL */
  imageUrl: string | null;
  /** 目前頁原始像素寬（對齊前） */
  pageNativeWidth: number;
  pageNativeHeight: number;
  /** 標註座標系（基準頁）寬高 */
  imageWidth: number;
  imageHeight: number;
  /** 目前頁對齊 */
  pageAlignment: PageAlignment;
  /** 半透明疊加頁（不含目前頁） */
  overlayImages?: OverlayPageImage[];
  /** 對齊微調模式：拖曳／縮放底圖，標註不動 */
  alignMode?: boolean;
  onAlignDraftChange?: (next: PageAlignment) => void;
  /**
   * 對齊模式下改為畫「對齊輔助線」（非內容牆）。
   * 輔助線僅在對齊微調且未疊加他頁時顯示。
   */
  alignGuideDraw?: boolean;
  /** 是否繪製對齊輔助線（疊加他頁或對齊結束後應為 false） */
  showAlignGuides?: boolean;
  tool: EditorTool;
  annotation: AnnotationRecord;
  scale?: ScaleCalibration;
  wallHeightM: number;
  metersPerPixel: number | null;
  selectedWallId: string | null;
  /** 選取／聯動高亮的空間（綠框 id） */
  selectedFloorId?: string | null;
  onSelectFloor?: (id: string | null) => void;
  /** 長度標籤小數位數（drawingMeta.lengthDecimalPlaces） */
  lengthDecimals?: 2 | 3;
  /** 圖層顯示：紫辨識區／綠空間／紅藍牆 */
  layerVisibility?: LayerVisibility;
  onSelectWall: (id: string | null) => void;
  onAnnotationChange: (next: AnnotationRecord) => void;
  onScaleChange: (scale: ScaleCalibration) => void;
  /** 縮放比例變更（0–1 起算的絕對 zoom，非百分比） */
  onZoomChange?: (zoom: number) => void;
  /** 空間閉合等完成後切回選取 */
  onToolChange?: (tool: EditorTool) => void;
}

/** 控制列可切換的標註圖層 */
export interface LayerVisibility {
  /** 1 圖片識別區（紫） */
  recognition: boolean;
  /** 2 空間（綠） */
  spaces: boolean;
  /** 3 牆面（紅藍） */
  walls: boolean;
}

export const DEFAULT_LAYER_VISIBILITY: LayerVisibility = {
  recognition: true,
  spaces: true,
  walls: true,
};

export interface AnnotationCanvasHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  /** 重設為載入時的適配縮放與偏移（不飄移） */
  resetView: () => void;
}

interface ViewState {
  offsetX: number;
  offsetY: number;
  zoom: number;
}

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 4;
const ZOOM_STEP = 1.2;

function canvasToImage(
  clientX: number,
  clientY: number,
  canvas: HTMLCanvasElement,
  view: ViewState,
): Point {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (clientX - rect.left - view.offsetX) / view.zoom,
    y: (clientY - rect.top - view.offsetY) / view.zoom,
  };
}

/** 以錨點為中心縮放，保持錨點下影像座標不變（避免飄移） */
function zoomAround(
  view: ViewState,
  nextZoom: number,
  anchorX: number,
  anchorY: number,
): ViewState {
  const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom));
  if (z === view.zoom) return view;
  const imgX = (anchorX - view.offsetX) / view.zoom;
  const imgY = (anchorY - view.offsetY) / view.zoom;
  return {
    zoom: z,
    offsetX: anchorX - imgX * z,
    offsetY: anchorY - imgY * z,
  };
}

function midpoint(points: Point[]): Point | null {
  if (points.length < 2) return null;
  let total = 0;
  const segLens: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const len = distancePx(points[i - 1], points[i]);
    segLens.push(len);
    total += len;
  }
  if (!(total > 0)) return points[0];
  let remain = total / 2;
  for (let i = 1; i < points.length; i++) {
    const len = segLens[i - 1];
    if (remain <= len) {
      const t = len > 0 ? remain / len : 0;
      const a = points[i - 1];
      const b = points[i];
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    remain -= len;
  }
  return points[points.length - 1];
}

function drawAlignedImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  alignment: PageAlignment,
  nativeWidth: number,
  nativeHeight: number,
  alpha: number,
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(alignment.offsetX, alignment.offsetY);
  ctx.scale(alignment.scale, alignment.scale);
  ctx.drawImage(img, 0, 0, nativeWidth, nativeHeight);
  ctx.restore();
}

function paint(
  canvas: HTMLCanvasElement,
  mainImg: HTMLImageElement | null,
  overlayImgs: { img: HTMLImageElement; meta: OverlayPageImage }[],
  props: {
    imageWidth: number;
    imageHeight: number;
    pageNativeWidth: number;
    pageNativeHeight: number;
    pageAlignment: PageAlignment;
    annotation: AnnotationRecord;
    scale?: ScaleCalibration;
    draftPoints: Point[];
    hover: Point | null;
    strokeStart: Point | null;
    scaleDraft: Point | null;
    tool: EditorTool;
    view: ViewState;
    metersPerPixel: number | null;
    selectedWallId: string | null;
    selectedFloorId: string | null;
    alignMode: boolean;
    showAlignGuides: boolean;
    lengthDecimals?: 2 | 3;
    layerVisibility: LayerVisibility;
  },
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = "#e8edf2";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(100, 116, 139, 0.14)";
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  const {
    view,
    imageWidth,
    imageHeight,
    annotation,
    scale,
    draftPoints,
    hover,
    strokeStart,
    scaleDraft,
    tool,
    pageAlignment,
    pageNativeWidth,
    pageNativeHeight,
    metersPerPixel,
    selectedWallId,
    selectedFloorId,
    alignMode,
    showAlignGuides,
    lengthDecimals = 2,
    layerVisibility,
  } = props;

  ctx.save();
  ctx.translate(view.offsetX, view.offsetY);
  ctx.scale(view.zoom, view.zoom);

  // 座標系邊框
  ctx.strokeStyle = "rgba(15, 23, 42, 0.2)";
  ctx.lineWidth = 1 / view.zoom;
  ctx.strokeRect(0, 0, imageWidth, imageHeight);

  // 疊加頁（較淡）
  for (const { img, meta } of overlayImgs) {
    drawAlignedImage(
      ctx,
      img,
      meta.alignment,
      meta.nativeWidth,
      meta.nativeHeight,
      0.35,
    );
  }

  if (mainImg) {
    drawAlignedImage(
      ctx,
      mainImg,
      pageAlignment,
      pageNativeWidth || mainImg.naturalWidth,
      pageNativeHeight || mainImg.naturalHeight,
      alignMode ? 0.85 : 1,
    );
  } else {
    ctx.fillStyle = "#dbe3ea";
    ctx.fillRect(0, 0, imageWidth || 800, imageHeight || 600);
    ctx.fillStyle = "#475569";
    ctx.font = `${16 / view.zoom}px sans-serif`;
    ctx.fillText("請先上傳平面圖", 24, 40);
  }

  // 紫＝辨識區；綠＝空間群組。依圖層開關；鎖定者沉底先畫；牆線在其上
  const floorsOrdered = [
    ...annotation.floors.filter((f) => f.locked && isRecognitionFloor(f)),
    ...annotation.floors.filter((f) => f.locked && isGroupFloor(f)),
    ...annotation.floors.filter((f) => !f.locked && isRecognitionFloor(f)),
    ...annotation.floors.filter((f) => !f.locked && isGroupFloor(f)),
  ].filter((f) =>
    isRecognitionFloor(f)
      ? layerVisibility.recognition
      : layerVisibility.spaces,
  );
  for (const floor of floorsOrdered) {
    if (floor.points.length < 2) continue;
    const isGroup = isGroupFloor(floor);
    // 聯動高亮含已鎖定空間；編輯控點仍僅未鎖定
    const selected = floor.id === selectedFloorId;
    const canEdit = selected && !floor.locked;
    const fill = isGroup
      ? floor.locked
        ? "rgba(21, 128, 61, 0.12)"
        : selected
          ? "rgba(22, 163, 74, 0.28)"
          : floor.draft
            ? "rgba(34, 197, 94, 0.12)"
            : "rgba(34, 197, 94, 0.18)"
      : floor.locked
        ? "rgba(88, 28, 135, 0.12)"
        : selected
          ? "rgba(126, 34, 206, 0.28)"
          : floor.draft
            ? "rgba(147, 51, 234, 0.12)"
            : "rgba(147, 51, 234, 0.2)";
    const stroke = isGroup
      ? floor.locked
        ? "#166534"
        : selected
          ? "#15803d"
          : floor.draft
            ? "#16a34a"
            : "#15803d"
      : floor.locked
        ? "#6b21a8"
        : selected
          ? "#581c87"
          : floor.draft
            ? "#7e22ce"
            : "#6b21a8";
    const accent = isGroup ? "#15803d" : "#581c87";
    const handleFill = isGroup ? "#16a34a" : "#7e22ce";
    ctx.beginPath();
    floor.points.forEach((p, i) =>
      i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y),
    );
    if (floor.points.length >= 3) ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = (selected ? 3 : floor.locked ? 1.5 : 2) / view.zoom;
    ctx.setLineDash(
      floor.locked
        ? []
        : floor.draft
          ? [8 / view.zoom, 6 / view.zoom]
          : [],
    );
    ctx.stroke();
    ctx.setLineDash([]);
    if (floor.points.length >= 3) {
      const p0 = floor.points[0];
      ctx.font = `600 ${11 / view.zoom}px ui-sans-serif, system-ui, sans-serif`;
      ctx.fillStyle = accent;
      const tag = floor.locked
        ? `${floor.label ?? (isGroup ? "空間" : "紫辨識區")} · 已鎖定`
        : (floor.label ?? (isGroup ? "空間" : "紫辨識區"));
      ctx.fillText(tag, p0.x + 6 / view.zoom, p0.y + 14 / view.zoom);
    }
    if (canEdit && floor.points.length >= 3) {
      const hs = 5 / view.zoom;
      for (let i = 0; i < floor.points.length; i++) {
        const a = floor.points[i];
        const b = floor.points[(i + 1) % floor.points.length];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        ctx.beginPath();
        ctx.rect(mid.x - hs * 0.7, mid.y - hs * 0.7, hs * 1.4, hs * 1.4);
        ctx.fillStyle = "#fff";
        ctx.fill();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.2 / view.zoom;
        ctx.stroke();
      }
      for (const p of floor.points) {
        ctx.beginPath();
        ctx.rect(p.x - hs, p.y - hs, hs * 2, hs * 2);
        ctx.fillStyle = handleFill;
        ctx.fill();
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1.2 / view.zoom;
        ctx.stroke();
      }
      const btn = floorLockButtonRect(floor, view.zoom);
      if (btn) {
        ctx.fillStyle = handleFill;
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1 / view.zoom;
        const r = 3 / view.zoom;
        ctx.beginPath();
        ctx.moveTo(btn.x + r, btn.y);
        ctx.arcTo(btn.x + btn.w, btn.y, btn.x + btn.w, btn.y + btn.h, r);
        ctx.arcTo(btn.x + btn.w, btn.y + btn.h, btn.x, btn.y + btn.h, r);
        ctx.arcTo(btn.x, btn.y + btn.h, btn.x, btn.y, r);
        ctx.arcTo(btn.x, btn.y, btn.x + btn.w, btn.y, r);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.font = `600 ${11 / view.zoom}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("鎖定", btn.x + btn.w / 2, btn.y + btn.h / 2 + 0.5 / view.zoom);
        ctx.textAlign = "start";
        ctx.textBaseline = "alphabetic";
      }
    }
  }

  for (const wall of annotation.walls) {
    if (wall.points.length < 2) continue;
    // 對齊輔助線：僅對齊微調且未疊加時顯示
    if (wall.alignGuide && !showAlignGuides) continue;
    // 內容牆受圖層「牆面」開關控制
    if (!wall.alignGuide && !layerVisibility.walls) continue;
    const linked =
      Boolean(selectedFloorId) &&
      wall.spaceId != null &&
      wall.spaceId === selectedFloorId;
    const selected = wall.id === selectedWallId || linked;
    const isGuide = Boolean(wall.alignGuide);
    ctx.beginPath();
    wall.points.forEach((p, i) =>
      i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y),
    );
    if (isGuide) {
      ctx.strokeStyle = selected ? "#a21caf" : "#c026d3";
      ctx.lineWidth = (selected ? 2.5 : 1.75) / view.zoom;
      ctx.setLineDash([5 / view.zoom, 4 / view.zoom]);
    } else {
      // 牆面單一色；聯動高亮用 teal；鎖定＝實線沉色
      const locked = Boolean(wall.locked);
      ctx.strokeStyle = selected
        ? "#0f766e"
        : locked
          ? "#1e293b"
          : wall.draft
            ? "#64748b"
            : "#334155";
      ctx.lineWidth =
        (2.75 + (selected ? 1.5 : 0) + (locked ? 0.5 : 0)) / view.zoom;
      ctx.setLineDash(
        locked || !wall.draft ? [] : [6 / view.zoom, 4 / view.zoom],
      );
    }
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.setLineDash([]);
    // 鎖定牆不顯示可拖端點（仍可選取高亮）
    if (!wall.locked || isGuide) {
      for (const p of wall.points) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, (selected ? 4.5 : 3.5) / view.zoom, 0, Math.PI * 2);
        ctx.fillStyle = selected
          ? isGuide
            ? "#c026d3"
            : "#0f766e"
          : "#fff";
        ctx.fill();
        ctx.strokeStyle = selected ? "#fff" : "#0f172a";
        ctx.lineWidth = 1 / view.zoom;
        ctx.stroke();
      }
    }
    if (isGuide) continue;
    const len = wallLengthM(wall, metersPerPixel);
    const mid = midpoint(wall.points);
    if (mid && len != null) {
      const overridden =
        wall.lengthOverrideM != null && wall.lengthOverrideM > 0;
      const label = `${len.toFixed(lengthDecimals)} m${overridden ? " ✎" : ""}`;
      ctx.font = `600 ${11 / view.zoom}px ui-sans-serif, system-ui, sans-serif`;
      ctx.fillStyle = selected ? "#0f766e" : "#0f172a";
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 3 / view.zoom;
      ctx.strokeText(label, mid.x + 6 / view.zoom, mid.y - 6 / view.zoom);
      ctx.fillText(label, mid.x + 6 / view.zoom, mid.y - 6 / view.zoom);
    }
  }

  if (scale) {
    ctx.beginPath();
    ctx.moveTo(scale.p1.x, scale.p1.y);
    ctx.lineTo(scale.p2.x, scale.p2.y);
    ctx.strokeStyle = "#ca8a04";
    ctx.lineWidth = 2.5 / view.zoom;
    ctx.stroke();
    ctx.fillStyle = "#a16207";
    ctx.font = `${12 / view.zoom}px sans-serif`;
    ctx.fillText(
      `${scale.realMeters} m`,
      (scale.p1.x + scale.p2.x) / 2 + 6 / view.zoom,
      (scale.p1.y + scale.p2.y) / 2 - 6 / view.zoom,
    );
  }

  const live = [...draftPoints];
  if (strokeStart && hover && !alignMode) {
    live.length = 0;
    live.push(strokeStart, hover);
  } else if (
    hover &&
    live.length > 0 &&
    !alignMode &&
    tool !== "pan" &&
    tool !== "select"
  ) {
    live.push(hover);
  }
  if (live.length > 0) {
    const isSpaceDraft = tool === "floor";
    const nearClose =
      isSpaceDraft &&
      draftPoints.length >= 3 &&
      hover != null &&
      distancePx(draftPoints[0], hover) <= SPACE_CLOSE_SCREEN_PX / view.zoom;
    ctx.beginPath();
    live.forEach((p, i) =>
      i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y),
    );
    if (nearClose) ctx.lineTo(draftPoints[0].x, draftPoints[0].y);
    ctx.strokeStyle = isSpaceDraft ? "#15803d" : "#0f172a";
    ctx.lineWidth = 2 / view.zoom;
    ctx.setLineDash([4 / view.zoom, 4 / view.zoom]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (isSpaceDraft && draftPoints.length >= 1) {
      for (let i = 0; i < draftPoints.length; i++) {
        const p = draftPoints[i];
        ctx.beginPath();
        ctx.arc(p.x, p.y, (i === 0 ? 5 : 3.5) / view.zoom, 0, Math.PI * 2);
        ctx.fillStyle = i === 0 ? "#16a34a" : "#fff";
        ctx.fill();
        ctx.strokeStyle = "#15803d";
        ctx.lineWidth = 1.2 / view.zoom;
        ctx.stroke();
      }
      if (nearClose) {
        ctx.font = `600 ${11 / view.zoom}px ui-sans-serif, system-ui, sans-serif`;
        ctx.fillStyle = "#15803d";
        ctx.fillText(
          "放開以閉合",
          draftPoints[0].x + 8 / view.zoom,
          draftPoints[0].y - 8 / view.zoom,
        );
      }
    }
    if (metersPerPixel != null && live.length >= 2 && !isSpaceDraft) {
      const px = live.reduce(
        (sum, p, i) => (i === 0 ? 0 : sum + distancePx(live[i - 1], p)),
        0,
      );
      const approx = px * metersPerPixel;
      const tip = live[live.length - 1];
      ctx.font = `600 ${11 / view.zoom}px ui-sans-serif, system-ui, sans-serif`;
      ctx.fillStyle = "#0f172a";
      ctx.fillText(
        `≈ ${approx.toFixed(lengthDecimals)} m`,
        tip.x + 8 / view.zoom,
        tip.y - 8 / view.zoom,
      );
    }
  }

  if (scaleDraft && hover && tool === "scale") {
    ctx.beginPath();
    ctx.moveTo(scaleDraft.x, scaleDraft.y);
    ctx.lineTo(hover.x, hover.y);
    ctx.strokeStyle = "#ca8a04";
    ctx.lineWidth = 2 / view.zoom;
    ctx.stroke();
  }

  ctx.restore();
}

export const AnnotationCanvas = forwardRef<AnnotationCanvasHandle, Props>(
  function AnnotationCanvas(
    {
      imageUrl,
      pageNativeWidth,
      pageNativeHeight,
      imageWidth,
      imageHeight,
      pageAlignment,
      overlayImages = EMPTY_OVERLAY_IMAGES,
      alignMode = false,
      onAlignDraftChange,
      alignGuideDraw = false,
      showAlignGuides = false,
      tool,
      annotation,
      scale,
      wallHeightM,
      metersPerPixel,
      selectedWallId,
      selectedFloorId = null,
      onSelectFloor,
      lengthDecimals = 2,
      layerVisibility = DEFAULT_LAYER_VISIBILITY,
      onSelectWall,
      onAnnotationChange,
      onScaleChange,
      onZoomChange,
      onToolChange,
    },
    ref,
  ) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const imgRef = useRef<HTMLImageElement | null>(null);
    const overlayRefs = useRef<Map<string, HTMLImageElement>>(new Map());
    const fitViewRef = useRef<ViewState>({
      offsetX: 40,
      offsetY: 40,
      zoom: 0.6,
    });
    const [imgVersion, setImgVersion] = useState(0);
    const [overlayVersion, setOverlayVersion] = useState(0);
    const [view, setView] = useState<ViewState>({
      offsetX: 40,
      offsetY: 40,
      zoom: 0.6,
    });
    const [draftPoints, setDraftPoints] = useState<Point[]>([]);
    const [scaleDraft, setScaleDraft] = useState<Point | null>(null);
    const [panning, setPanning] = useState(false);
    const panStart = useRef<{
      x: number;
      y: number;
      ox: number;
      oy: number;
    } | null>(null);
    const alignDrag = useRef<{
      x: number;
      y: number;
      ox: number;
      oy: number;
    } | null>(null);
    const floorDrag = useRef<FloorDrag | null>(null);
    /** 最近操作的空間頂點，供 Delete 刪點 */
    const activeFloorVertex = useRef<{ id: string; index: number } | null>(
      null,
    );
    const wallDrag = useRef<WallDrag | null>(null);
    const strokeDrag = useRef<{
      kind: "interior" | "exterior";
      start: Point;
      moved: boolean;
      pointerId: number;
    } | null>(null);
    const annotationRef = useRef(annotation);
    annotationRef.current = annotation;
    const toolRef = useRef(tool);
    toolRef.current = tool;
    const viewRef = useRef(view);
    viewRef.current = view;
    const strokeWinCleanup = useRef<(() => void) | null>(null);
    const spaceHeld = useRef(false);
    const [spacePan, setSpacePan] = useState(false);
    const [hover, setHover] = useState<Point | null>(null);
    const [guideDraft, setGuideDraft] = useState<Point[]>([]);
    /** 拖曳畫牆時起點（供即時預覽） */
    const [strokeStart, setStrokeStart] = useState<Point | null>(null);

    function setSelectedFloorId(id: string | null) {
      onSelectFloor?.(id);
    }

    // 隱藏圖層時清掉對應選取
    useEffect(() => {
      if (!layerVisibility.walls && selectedWallId) onSelectWall(null);
    }, [layerVisibility.walls, selectedWallId, onSelectWall]);
    useEffect(() => {
      if (!selectedFloorId) return;
      const f = annotation.floors.find((x) => x.id === selectedFloorId);
      if (!f) {
        onSelectFloor?.(null);
        return;
      }
      const show = isRecognitionFloor(f)
        ? layerVisibility.recognition
        : layerVisibility.spaces;
      if (!show) onSelectFloor?.(null);
    }, [
      annotation.floors,
      layerVisibility.recognition,
      layerVisibility.spaces,
      selectedFloorId,
      onSelectFloor,
    ]);

    useEffect(() => {
      if (!alignMode || !alignGuideDraw) setGuideDraft([]);
    }, [alignMode, alignGuideDraw]);

    // 進入畫牆／地板工具時清綠框選取，避免鎖定鈕／控點殘留干擾
    useEffect(() => {
      if (tool === "interiorWall" || tool === "exteriorWall" || tool === "floor") {
        onSelectFloor?.(null);
        setDraftPoints([]);
        setStrokeStart(null);
        strokeDrag.current = null;
      }
    }, [tool, onSelectFloor]);

    // Space 按住＝臨時平移；放開恢復原工具（不改 tool state）
    useEffect(() => {
      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.code !== "Space" && ev.key !== " ") return;
        if (isTypingTarget(ev.target)) return;
        if (ev.repeat) return;
        ev.preventDefault();
        // 進平移時中止進行中的畫線，避免手勢打架
        strokeDrag.current = null;
        setStrokeStart(null);
        strokeWinCleanup.current?.();
        strokeWinCleanup.current = null;
        spaceHeld.current = true;
        setSpacePan(true);
      };
      const onKeyUp = (ev: KeyboardEvent) => {
        if (ev.code !== "Space" && ev.key !== " ") return;
        spaceHeld.current = false;
        setSpacePan(false);
        setPanning(false);
        panStart.current = null;
      };
      const onBlur = () => {
        spaceHeld.current = false;
        setSpacePan(false);
        setPanning(false);
        panStart.current = null;
      };
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("keyup", onKeyUp);
      window.addEventListener("blur", onBlur);
      return () => {
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
      };
    }, []);

    function updateFloorPoints(
      id: string,
      points: Point[],
      minSidePx = 4,
    ): boolean {
      // 任意多邊形編輯時略放寬最短邊，避免加點／拖點被拒
      if (!isPolygonEditable(points, minSidePx)) return false;
      const ann = annotationRef.current;
      onAnnotationChange({
        ...ann,
        floors: ann.floors.map((f) =>
          f.id === id
            ? { ...f, points, autoGenerated: false }
            : f,
        ),
        updatedAt: Date.now(),
      });
      return true;
    }

    function updateWallPoints(id: string, points: Point[]) {
      if (points.length < 2) return;
      const ann = annotationRef.current;
      const target = ann.walls.find((w) => w.id === id);
      if (target?.locked) return;
      onAnnotationChange({
        ...ann,
        walls: ann.walls.map((w) => (w.id === id ? { ...w, points } : w)),
        updatedAt: Date.now(),
      });
    }

    function commitAlignGuide(points: Point[]) {
      if (points.length < 2) return;
      const ann = annotationRef.current;
      const guide: WallSegment = {
        id: newId(),
        kind: "interior",
        points,
        heightM: wallHeightM,
        alignGuide: true,
        draft: true,
        label: "對齊輔助線",
      };
      onAnnotationChange({
        ...ann,
        walls: [...ann.walls, guide],
        updatedAt: Date.now(),
      });
      setGuideDraft([]);
    }

    function editWallLength(wallId: string) {
      const ann = annotationRef.current;
      const wall = ann.walls.find((w) => w.id === wallId);
      if (!wall || wall.alignGuide || wall.locked) return;
      const scaled = wallScaledLengthM(wall, metersPerPixel);
      const def =
        wall.lengthOverrideM != null && wall.lengthOverrideM > 0
          ? wall.lengthOverrideM.toFixed(lengthDecimals)
          : scaled != null && scaled > 0
            ? scaled.toFixed(lengthDecimals)
            : "";
      const raw = window.prompt(
        "此牆段實際長度（公尺）？\n確定＝覆寫；留空＝改回比例推算；取消＝不修改",
        def,
      );
      if (raw == null) return;
      const lengthOverrideM =
        raw.trim() === ""
          ? undefined
          : Number.isFinite(Number(raw)) && Number(raw) > 0
            ? Number(raw)
            : wall.lengthOverrideM;
      onAnnotationChange({
        ...ann,
        walls: ann.walls.map((w) =>
          w.id === wallId ? { ...w, lengthOverrideM } : w,
        ),
        updatedAt: Date.now(),
      });
    }

    function applyView(next: ViewState) {
      setView(next);
      queueMicrotask(() => onZoomChange?.(next.zoom));
    }

    function zoomByFactor(factor: number) {
      const canvas = canvasRef.current;
      const ax = canvas ? canvas.clientWidth / 2 : 0;
      const ay = canvas ? canvas.clientHeight / 2 : 0;
      setView((v) => {
        const next = zoomAround(v, v.zoom * factor, ax, ay);
        queueMicrotask(() => onZoomChange?.(next.zoom));
        return next;
      });
    }

    useImperativeHandle(ref, () => ({
      zoomIn: () => zoomByFactor(ZOOM_STEP),
      zoomOut: () => zoomByFactor(1 / ZOOM_STEP),
      resetView: () => applyView({ ...fitViewRef.current }),
    }));

    useEffect(() => {
      let cancelled = false;
      if (!imageUrl) {
        imgRef.current = null;
        queueMicrotask(() => {
          if (!cancelled) setImgVersion((v) => v + 1);
        });
        return () => {
          cancelled = true;
        };
      }
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        imgRef.current = img;
        const canvas = canvasRef.current;
        if (canvas && imageWidth > 0 && imageHeight > 0) {
          const fit = Math.min(
            (canvas.clientWidth - 80) / imageWidth,
            (canvas.clientHeight - 80) / imageHeight,
            1.2,
          );
          const next: ViewState = {
            offsetX: 40,
            offsetY: 40,
            zoom: Number.isFinite(fit) && fit > 0 ? fit : 0.5,
          };
          fitViewRef.current = next;
          applyView(next);
        }
        setImgVersion((v) => v + 1);
      };
      img.src = imageUrl;
      return () => {
        cancelled = true;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- 僅在底圖／座標系變更時重設適配視圖
    }, [imageUrl, imageWidth, imageHeight]);

    useEffect(() => {
      let cancelled = false;
      const nextMap = new Map<string, HTMLImageElement>();
      let pending = overlayImages.length;
      if (pending === 0) {
        // 無疊加：清 refs；僅在先前有圖時 bump version，避免空陣列預設觸發無限重繪
        if (overlayRefs.current.size > 0) {
          overlayRefs.current = nextMap;
          setOverlayVersion((v) => v + 1);
        } else {
          overlayRefs.current = nextMap;
        }
        return;
      }
      for (const meta of overlayImages) {
        const img = new Image();
        img.onload = () => {
          if (cancelled) return;
          nextMap.set(meta.url, img);
          pending -= 1;
          if (pending <= 0) {
            overlayRefs.current = nextMap;
            setOverlayVersion((v) => v + 1);
          }
        };
        img.onerror = () => {
          if (cancelled) return;
          pending -= 1;
          if (pending <= 0) {
            overlayRefs.current = nextMap;
            setOverlayVersion((v) => v + 1);
          }
        };
        img.src = meta.url;
      }
      return () => {
        cancelled = true;
      };
    }, [overlayImages]);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const overlays = overlayImages
        .map((meta) => {
          const img = overlayRefs.current.get(meta.url);
          return img ? { img, meta } : null;
        })
        .filter((x): x is { img: HTMLImageElement; meta: OverlayPageImage } =>
          Boolean(x),
        );
      paint(canvas, imgRef.current, overlays, {
        imageWidth,
        imageHeight,
        pageNativeWidth,
        pageNativeHeight,
        pageAlignment,
        annotation,
        scale,
        draftPoints,
        hover,
        strokeStart,
        scaleDraft,
        tool,
        view,
        metersPerPixel,
        selectedWallId,
        selectedFloorId,
        alignMode,
        showAlignGuides,
        lengthDecimals,
        layerVisibility,
      });
    }, [
      alignMode,
      annotation,
      draftPoints,
      hover,
      imageHeight,
      imageWidth,
      imgVersion,
      layerVisibility,
      lengthDecimals,
      metersPerPixel,
      overlayImages,
      overlayVersion,
      pageAlignment,
      pageNativeHeight,
      pageNativeWidth,
      scale,
      scaleDraft,
      selectedFloorId,
      selectedWallId,
      showAlignGuides,
      strokeStart,
      tool,
      view,
    ]);

    // 容器尺寸變化（含 flex／overflow 鎖定後）需重繪；僅聽 window.resize 不夠
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const repaint = () => {
        if (canvas.clientWidth < 2 || canvas.clientHeight < 2) return;
        const overlays = overlayImages
          .map((meta) => {
            const img = overlayRefs.current.get(meta.url);
            return img ? { img, meta } : null;
          })
          .filter(
            (x): x is { img: HTMLImageElement; meta: OverlayPageImage } =>
              Boolean(x),
          );
        paint(canvas, imgRef.current, overlays, {
          imageWidth,
          imageHeight,
          pageNativeWidth,
          pageNativeHeight,
          pageAlignment,
          annotation,
          scale,
          draftPoints,
          hover,
          strokeStart,
          scaleDraft,
          tool,
          view,
          metersPerPixel,
          selectedWallId,
          selectedFloorId,
          alignMode,
          showAlignGuides,
          lengthDecimals,
          layerVisibility,
        });
      };
      const ro = new ResizeObserver(() => repaint());
      ro.observe(canvas);
      window.addEventListener("resize", repaint);
      return () => {
        ro.disconnect();
        window.removeEventListener("resize", repaint);
      };
    }, [
      alignMode,
      annotation,
      draftPoints,
      hover,
      imageHeight,
      imageWidth,
      layerVisibility,
      lengthDecimals,
      metersPerPixel,
      overlayImages,
      pageAlignment,
      pageNativeHeight,
      pageNativeWidth,
      scale,
      scaleDraft,
      selectedFloorId,
      selectedWallId,
      showAlignGuides,
      strokeStart,
      tool,
      view,
    ]);

    // 停用滾輪／觸控板縮放視圖；對齊模式改為縮放底圖對齊
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        if (!alignMode || !onAlignDraftChange) return;
        const factor = e.deltaY > 0 ? 1 / 1.08 : 1.08;
        const nextScale = Math.min(
          4,
          Math.max(0.2, pageAlignment.scale * factor),
        );
        onAlignDraftChange({ ...pageAlignment, scale: nextScale });
      };
      canvas.addEventListener("wheel", onWheel, { passive: false });
      return () => canvas.removeEventListener("wheel", onWheel);
    }, [alignMode, onAlignDraftChange, pageAlignment]);

    /**
     * 新增牆段：直接寫入，長度先依比例推算。
     * 不在 pointerup 同步彈 prompt；不強制切回選取（連續畫）。
     * 長度請用選取後雙擊或右側列表覆寫。
     */
    function commitWall(points: Point[], kind: "interior" | "exterior") {
      if (points.length < 2) return;
      if (distancePx(points[0], points[points.length - 1]) < 1) return;
      const ann = annotationRef.current;
      const bindSpace =
        selectedFloorId &&
        ann.floors.some(
          (f) => f.id === selectedFloorId && isGroupFloor(f),
        )
          ? selectedFloorId
          : undefined;
      const wall: WallSegment = {
        id: newId(),
        kind,
        points: points.map((p) => ({ ...p })),
        heightM: wallHeightM,
        draft: false,
        spaceId: bindSpace,
      };
      onAnnotationChange({
        ...ann,
        walls: [...ann.walls, wall],
        updatedAt: Date.now(),
      });
    }

    function clearStrokeWindowListeners() {
      strokeWinCleanup.current?.();
      strokeWinCleanup.current = null;
    }

    function commitFloor(points: Point[]) {
      if (points.length < 3) return;
      const ann = annotationRef.current;
      const n =
        ann.floors.filter((f) => isGroupFloor(f)).length + 1;
      const floor: FloorPolygon = {
        id: newId(),
        kind: "group",
        autoGenerated: false,
        userNamed: false,
        points: points.map((p) => ({ ...p })),
        draft: false,
        label: `空間 ${n}`,
      };
      onAnnotationChange({
        ...ann,
        floors: [...ann.floors, floor],
        updatedAt: Date.now(),
      });
      onSelectFloor?.(floor.id);
      onSelectWall(null);
      onToolChange?.("select");
      activeFloorVertex.current = null;
    }

    function finishDraft(points = draftPoints, currentTool = tool) {
      if (currentTool === "interiorWall") {
        commitWall(points, "interior");
        setDraftPoints([]);
      } else if (currentTool === "exteriorWall") {
        commitWall(points, "exterior");
        setDraftPoints([]);
      } else if (currentTool === "floor") {
        if (points.length >= 3) commitFloor(points);
        setDraftPoints([]);
      }
    }

    useEffect(() => {
      const onKey = (ev: KeyboardEvent) => {
        // 右側名稱／數值欄位編輯中：清空文字只改欄位，絕不刪空間／牆
        if (isTypingTarget(ev.target)) return;

        if (ev.key === "Escape") {
          setDraftPoints([]);
          setScaleDraft(null);
          setGuideDraft([]);
          setStrokeStart(null);
          strokeDrag.current = null;
          floorDrag.current = null;
          wallDrag.current = null;
          activeFloorVertex.current = null;
          if (tool === "floor") {
            onToolChange?.("select");
          }
          if (!alignMode) {
            onSelectWall(null);
            setSelectedFloorId(null);
          }
        }
        if (ev.key === "Enter") {
          if (alignMode && alignGuideDraw) {
            commitAlignGuide(guideDraft);
            return;
          }
          if (!alignMode) finishDraft(draftPoints, tool);
        }
        if (
          (ev.key === "Backspace" || ev.key === "Delete") &&
          !alignMode
        ) {
          // 繪製中：刪最後一點
          if (tool === "floor" && draftPoints.length > 0) {
            ev.preventDefault();
            setDraftPoints((prev) => prev.slice(0, -1));
            return;
          }
          if (tool !== "select") return;
          // 已選空間：優先刪作用中頂點（≥4 點），否則刪整塊
          if (selectedFloorId) {
            const floor = annotation.floors.find((f) => f.id === selectedFloorId);
            const active = activeFloorVertex.current;
            if (
              floor &&
              !floor.locked &&
              active &&
              active.id === selectedFloorId &&
              floor.points.length > 3
            ) {
              ev.preventDefault();
              const next = removePolygonVertex(floor.points, active.index);
              if (next !== floor.points && isPolygonEditable(next, 4)) {
                updateFloorPoints(floor.id, next);
                activeFloorVertex.current = null;
                return;
              }
            }
            // 刪空間：草稿牆（同 spaceId）刪除；已確認牆清 spaceId
            onAnnotationChange({
              ...annotation,
              floors: annotation.floors.filter((f) => f.id !== selectedFloorId),
              walls: wallsAfterSpaceDeleted(
                annotation.walls,
                selectedFloorId,
              ),
              updatedAt: Date.now(),
            });
            onSelectFloor?.(null);
            activeFloorVertex.current = null;
            return;
          }
          if (selectedWallId) {
            const wall = annotation.walls.find((w) => w.id === selectedWallId);
            if (wall?.locked) return;
            onAnnotationChange({
              ...annotation,
              walls: annotation.walls.filter((w) => w.id !== selectedWallId),
              updatedAt: Date.now(),
            });
            onSelectWall(null);
          }
        }
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- 綁定最新 draft／tool
    }, [
      alignGuideDraw,
      alignMode,
      annotation,
      draftPoints,
      guideDraft,
      onAnnotationChange,
      onSelectWall,
      selectedFloorId,
      selectedWallId,
      tool,
      wallHeightM,
      metersPerPixel,
    ]);

    const releaseCanvasCapture = (pointerId: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      try {
        if (canvas.hasPointerCapture(pointerId)) {
          canvas.releasePointerCapture(pointerId);
        }
      } catch {
        /* 已釋放或瀏覽器不支援時忽略 */
      }
    };

    const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      if (e.button !== 0 && e.button !== 1) return;
      canvas.setPointerCapture(e.pointerId);

      const pt = canvasToImage(e.clientX, e.clientY, canvas, view);
      const wallTol = WALL_HIT_SCREEN_PX / view.zoom;
      const vertexTol = WALL_VERTEX_SCREEN_PX / view.zoom;
      const floorHandleTol = FLOOR_HANDLE_SCREEN_PX / view.zoom;

      // 對齊模式：畫輔助線 或 平移底圖
      if (alignMode) {
        if (alignGuideDraw) {
          setGuideDraft((prev) => [...prev, pt]);
          return;
        }
        if (onAlignDraftChange) {
          alignDrag.current = {
            x: e.clientX,
            y: e.clientY,
            ox: pageAlignment.offsetX,
            oy: pageAlignment.offsetY,
          };
        }
        return;
      }

      // 平移：Space＋拖曳（主）／中鍵；不再依賴工具列 pan
      if (spaceHeld.current || spacePan || e.button === 1) {
        e.preventDefault();
        setPanning(true);
        panStart.current = {
          x: e.clientX,
          y: e.clientY,
          ox: view.offsetX,
          oy: view.offsetY,
        };
        return;
      }

      if (tool === "select") {
        const ann = annotationRef.current;

        // 0) 已選框：框線上「鎖定」按鈕（圖層開啟時）
        if (selectedFloorId) {
          const selectedFloor = ann.floors.find((f) => f.id === selectedFloorId);
          const floorVisible =
            selectedFloor &&
            (isRecognitionFloor(selectedFloor)
              ? layerVisibility.recognition
              : layerVisibility.spaces);
          if (
            selectedFloor &&
            floorVisible &&
            !selectedFloor.locked &&
            hitTestFloorLockButton(selectedFloor, pt, view.zoom)
          ) {
            onAnnotationChange({
              ...ann,
              floors: ann.floors.map((f) =>
                f.id === selectedFloor.id ? { ...f, locked: true } : f,
              ),
              updatedAt: Date.now(),
            });
            setSelectedFloorId(null);
            onSelectWall(null);
            return;
          }
        }

        // 1) 已選牆端點（鎖定牆不可改端點）
        if (selectedWallId && layerVisibility.walls) {
          const selected = ann.walls.find((w) => w.id === selectedWallId);
          if (
            selected &&
            !selected.locked &&
            (!selected.alignGuide || showAlignGuides)
          ) {
            const vi = hitTestWallVertex(selected, pt, vertexTol);
            if (vi != null) {
              setSelectedFloorId(null);
              wallDrag.current = {
                mode: "vertex",
                id: selected.id,
                index: vi,
                origPoints: selected.points.map((p) => ({ ...p })),
              };
              return;
            }
          }
        }

        // 2) 牆線（優先於框控點；受牆面圖層開關；鎖定僅選取不拖移）
        const wallsForHit = ann.walls.filter((w) =>
          w.alignGuide ? showAlignGuides : layerVisibility.walls,
        );
        const wallHit = hitTestWall(wallsForHit, pt, wallTol, {
          includeAlignGuides: showAlignGuides,
        });
        if (wallHit) {
          setSelectedFloorId(null);
          onSelectWall(wallHit.id);
          if (!wallHit.locked) {
            wallDrag.current = {
              mode: "move",
              id: wallHit.id,
              start: pt,
              origPoints: wallHit.points.map((p) => ({ ...p })),
            };
          }
          return;
        }

        // 3) 已選框控點（僅未鎖定；圖層開啟）
        if (selectedFloorId) {
          const selected = ann.floors.find(
            (f) => f.id === selectedFloorId && !f.locked,
          );
          const selVisible =
            selected &&
            (isRecognitionFloor(selected)
              ? layerVisibility.recognition
              : layerVisibility.spaces);
          if (selected && selVisible) {
            const handle = hitTestFloorHandle(selected, pt, floorHandleTol);
            if (handle?.kind === "vertex") {
              // Alt／Option＋點頂點：刪點（空間≥4；紫框同）
              if (e.altKey && selected.points.length > 3) {
                const next = removePolygonVertex(
                  selected.points,
                  handle.index,
                );
                if (
                  next !== selected.points &&
                  updateFloorPoints(selected.id, next, 2)
                ) {
                  activeFloorVertex.current = null;
                }
                return;
              }
              activeFloorVertex.current = {
                id: selected.id,
                index: handle.index,
              };
              floorDrag.current = {
                mode: "vertex",
                id: selected.id,
                index: handle.index,
                origPoints: selected.points.map((p) => ({ ...p })),
              };
              return;
            }
            if (handle?.kind === "edge") {
              // 綠空間：邊中點＝插入頂點後拖曳；紫辨識區仍整邊平移
              if (isGroupFloor(selected)) {
                const a = selected.points[handle.index];
                const b =
                  selected.points[(handle.index + 1) % selected.points.length];
                const mid = {
                  x: (a.x + b.x) / 2,
                  y: (a.y + b.y) / 2,
                };
                const withVertex = insertPolygonVertex(
                  selected.points,
                  handle.index,
                  mid,
                );
                const newIndex = handle.index + 1;
                if (!updateFloorPoints(selected.id, withVertex, 2)) return;
                activeFloorVertex.current = {
                  id: selected.id,
                  index: newIndex,
                };
                floorDrag.current = {
                  mode: "vertex",
                  id: selected.id,
                  index: newIndex,
                  origPoints: withVertex.map((p) => ({ ...p })),
                };
                return;
              }
              floorDrag.current = {
                mode: "edge",
                id: selected.id,
                index: handle.index,
                start: pt,
                origPoints: selected.points.map((p) => ({ ...p })),
              };
              return;
            }
          }
        }

        // 4) 框本體（僅顯示中的圖層）
        const floorsForHit = ann.floors.filter((f) =>
          isRecognitionFloor(f)
            ? layerVisibility.recognition
            : layerVisibility.spaces,
        );
        const floorHit = hitTestFloor(floorsForHit, pt, floorHandleTol);
        if (floorHit) {
          setSelectedFloorId(floorHit.id);
          onSelectWall(null);
          floorDrag.current = {
            mode: "move",
            id: floorHit.id,
            start: pt,
            origPoints: floorHit.points.map((p) => ({ ...p })),
          };
          return;
        }

        setSelectedFloorId(null);
        onSelectWall(null);
        return;
      }

      if (tool === "scale") {
        if (!scaleDraft) {
          setScaleDraft(pt);
        } else {
          const px = distancePx(scaleDraft, pt);
          if (px < 2) return;
          const raw = window.prompt("這段線的實際長度（公尺）？", "1");
          const meters = Number(raw);
          if (Number.isFinite(meters) && meters > 0) {
            onScaleChange({ p1: scaleDraft, p2: pt, realMeters: meters });
          }
          setScaleDraft(null);
        }
        return;
      }

      const activeTool = toolRef.current;
      if (activeTool === "interiorWall" || activeTool === "exteriorWall") {
        const kind = activeTool === "interiorWall" ? "interior" : "exterior";
        clearStrokeWindowListeners();
        strokeDrag.current = {
          kind,
          start: pt,
          moved: false,
          pointerId: e.pointerId,
        };
        setStrokeStart(pt);
        setHover(pt);
        // 在 window 結束手勢：避免 pointerup 落在 canvas 外／overflow 隔離後丟失
        const onWinUp = (ev: PointerEvent) => {
          if (ev.pointerId !== e.pointerId) return;
          const c = canvasRef.current;
          if (c) finishStroke(ev.clientX, ev.clientY, c);
          else {
            strokeDrag.current = null;
            setStrokeStart(null);
          }
          clearStrokeWindowListeners();
          releaseCanvasCapture(ev.pointerId);
        };
        window.addEventListener("pointerup", onWinUp, true);
        window.addEventListener("pointercancel", onWinUp, true);
        strokeWinCleanup.current = () => {
          window.removeEventListener("pointerup", onWinUp, true);
          window.removeEventListener("pointercancel", onWinUp, true);
        };
        return;
      }

      if (activeTool === "floor") {
        const closeTol = SPACE_CLOSE_SCREEN_PX / Math.max(view.zoom, 0.01);
        setDraftPoints((prev) => {
          // 點回起點閉合（≥3 點）
          if (prev.length >= 3 && distancePx(prev[0], pt) <= closeTol) {
            const closed = prev.map((p) => ({ ...p }));
            queueMicrotask(() => {
              commitFloor(closed);
              setDraftPoints([]);
            });
            return prev;
          }
          return [...prev, pt];
        });
      }
    };

    function finishStroke(
      clientX: number,
      clientY: number,
      canvas: HTMLCanvasElement,
    ) {
      const stroke = strokeDrag.current;
      if (!stroke) return;
      clearStrokeWindowListeners();
      const end = canvasToImage(clientX, clientY, canvas, viewRef.current);
      const minPx = STROKE_DRAG_MIN_SCREEN_PX / Math.max(viewRef.current.zoom, 0.01);
      if (stroke.moved && distancePx(stroke.start, end) >= minPx) {
        commitWall([stroke.start, end], stroke.kind);
        setDraftPoints([]);
      } else {
        // 點擊模式：兩點即成一段（備援）；多於兩點仍可 Enter／雙擊收折線
        setDraftPoints((prev) => {
          const next = [...prev, stroke.start];
          if (next.length >= 2) {
            const pts = next.map((p) => ({ ...p }));
            queueMicrotask(() => {
              commitWall(pts, stroke.kind);
              setDraftPoints([]);
            });
            return [];
          }
          return next;
        });
      }
      strokeDrag.current = null;
      setStrokeStart(null);
    }

    const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const pt = canvasToImage(e.clientX, e.clientY, canvas, view);

      if (alignMode && alignDrag.current && onAlignDraftChange) {
        const start = alignDrag.current;
        const dx = (e.clientX - start.x) / view.zoom;
        const dy = (e.clientY - start.y) / view.zoom;
        onAlignDraftChange({
          ...pageAlignment,
          offsetX: start.ox + dx,
          offsetY: start.oy + dy,
        });
        return;
      }

      const pan = panStart.current;
      if (panning && pan) {
        const dx = e.clientX - pan.x;
        const dy = e.clientY - pan.y;
        const { ox, oy } = pan;
        setView((v) => ({
          ...v,
          offsetX: ox + dx,
          offsetY: oy + dy,
        }));
        return;
      }

      // 拖牆：不依賴 tool 字串（避免 re-render 期間被誤判）
      const wdrag = wallDrag.current;
      if (wdrag) {
        if (wdrag.mode === "move") {
          updateWallPoints(
            wdrag.id,
            translatePolygon(
              wdrag.origPoints,
              pt.x - wdrag.start.x,
              pt.y - wdrag.start.y,
            ),
          );
        } else {
          const next = wdrag.origPoints.map((p, i) =>
            i === wdrag.index ? { x: pt.x, y: pt.y } : { ...p },
          );
          updateWallPoints(wdrag.id, next);
        }
        return;
      }

      const drag = floorDrag.current;
      if (drag) {
        if (drag.mode === "move") {
          updateFloorPoints(
            drag.id,
            translatePolygon(
              drag.origPoints,
              pt.x - drag.start.x,
              pt.y - drag.start.y,
            ),
            2,
          );
        } else if (drag.mode === "vertex") {
          const next = drag.origPoints.map((p, i) =>
            i === drag.index ? { x: pt.x, y: pt.y } : { ...p },
          );
          if (updateFloorPoints(drag.id, next, 2)) {
            activeFloorVertex.current = { id: drag.id, index: drag.index };
          }
        } else {
          updateFloorPoints(
            drag.id,
            movePolygonEdge(
              drag.origPoints,
              drag.index,
              pt.x - drag.start.x,
              pt.y - drag.start.y,
            ),
            2,
          );
        }
        return;
      }

      const stroke = strokeDrag.current;
      if (stroke) {
        const minPx = STROKE_DRAG_MIN_SCREEN_PX / view.zoom;
        if (distancePx(stroke.start, pt) >= minPx) stroke.moved = true;
        setHover(pt);
        return;
      }

      setHover(pt);
    };

    const endPointerGesture = () => {
      setPanning(false);
      panStart.current = null;
      alignDrag.current = null;
      floorDrag.current = null;
      wallDrag.current = null;
    };

    const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      // stroke 多半由 window capture 結束；此處兜底
      if (strokeDrag.current && canvas) {
        finishStroke(e.clientX, e.clientY, canvas);
      }
      endPointerGesture();
      releaseCanvasCapture(e.pointerId);
    };

    const onPointerCancel = (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (strokeDrag.current && canvas) {
        finishStroke(e.clientX, e.clientY, canvas);
      }
      endPointerGesture();
      releaseCanvasCapture(e.pointerId);
    };

    return (
      <div className="relative h-full w-full overflow-hidden rounded-md border border-slate-300 bg-[#e8edf2]">
        <canvas
          ref={canvasRef}
          className="h-full w-full touch-none"
          style={{
            cursor:
              alignMode && alignGuideDraw
                ? "crosshair"
                : alignMode
                  ? "move"
                  : spacePan || panning
                    ? "grab"
                    : tool === "select"
                      ? "default"
                      : "crosshair",
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onDoubleClick={() => {
            if (spacePan || spaceHeld.current) return;
            if (alignMode && alignGuideDraw) {
              commitAlignGuide(guideDraft);
              return;
            }
            if (tool === "select" && selectedWallId) {
              editWallLength(selectedWallId);
              return;
            }
            if (!alignMode) finishDraft();
          }}
        />
        <div className="pointer-events-none absolute bottom-3 left-3 rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-900 shadow-sm">
          {alignMode
            ? "對齊模式：拖曳平移底圖 · 滾輪縮放底圖 · 完成後請按「鎖定對齊」"
            : spacePan
                ? "平移中：按住 Space 拖曳 · 放開恢復原工具"
                : tool === "select"
                  ? "選取：未鎖牆可拖／拉端點；綠空間拉頂點、邊中點加點、Alt＋點刪點 · Delete 刪未鎖項 · Space＋拖曳平移"
                  : tool === "floor"
                    ? "繪空間：逐點點選（≥3）· 點回起點／Enter／雙擊閉合 · Backspace 退點 · Esc 取消"
                    : tool === "interiorWall" || tool === "exteriorWall"
                      ? "畫牆：拖曳或點兩下成一段；右側底部也可新增 · Space＋拖曳平移"
                      : "Space＋拖曳平移 · ＋／－縮放 · Enter／雙擊完成 · Esc 取消"}
        </div>
      </div>
    );
  },
);
