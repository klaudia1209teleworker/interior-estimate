"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { distancePx } from "@/lib/area";
import type {
  AnnotationRecord,
  EditorTool,
  FloorPolygon,
  Point,
  ScaleCalibration,
  WallSegment,
} from "@/lib/types";
import { newId } from "@/lib/units";

interface Props {
  imageUrl: string | null;
  imageWidth: number;
  imageHeight: number;
  tool: EditorTool;
  annotation: AnnotationRecord;
  scale?: ScaleCalibration;
  wallHeightM: number;
  onAnnotationChange: (next: AnnotationRecord) => void;
  onScaleChange: (scale: ScaleCalibration) => void;
  /** 縮放比例變更（0–1 起算的絕對 zoom，非百分比） */
  onZoomChange?: (zoom: number) => void;
}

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

function paint(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement | null,
  props: {
    imageWidth: number;
    imageHeight: number;
    annotation: AnnotationRecord;
    scale?: ScaleCalibration;
    draftPoints: Point[];
    hover: Point | null;
    scaleDraft: Point | null;
    tool: EditorTool;
    view: ViewState;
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

  const { view, imageWidth, imageHeight, annotation, scale, draftPoints, hover, scaleDraft, tool } =
    props;

  ctx.save();
  ctx.translate(view.offsetX, view.offsetY);
  ctx.scale(view.zoom, view.zoom);

  if (img) {
    ctx.drawImage(img, 0, 0, imageWidth, imageHeight);
  } else {
    ctx.fillStyle = "#dbe3ea";
    ctx.fillRect(0, 0, imageWidth || 800, imageHeight || 600);
    ctx.fillStyle = "#475569";
    ctx.font = "16px sans-serif";
    ctx.fillText("請先上傳平面圖", 24, 40);
  }

  for (const floor of annotation.floors) {
    if (floor.points.length < 2) continue;
    ctx.beginPath();
    floor.points.forEach((p, i) =>
      i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y),
    );
    if (floor.points.length >= 3) ctx.closePath();
    ctx.fillStyle = floor.draft
      ? "rgba(34, 197, 94, 0.12)"
      : "rgba(34, 197, 94, 0.22)";
    ctx.fill();
    ctx.strokeStyle = floor.draft ? "#15803d" : "#166534";
    ctx.lineWidth = 2 / view.zoom;
    ctx.setLineDash(floor.draft ? [8 / view.zoom, 6 / view.zoom] : []);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  for (const wall of annotation.walls) {
    if (wall.points.length < 2) continue;
    ctx.beginPath();
    wall.points.forEach((p, i) =>
      i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y),
    );
    ctx.strokeStyle =
      wall.kind === "exterior"
        ? wall.draft
          ? "#c2410c"
          : "#ea580c"
        : wall.draft
          ? "#0369a1"
          : "#0284c7";
    ctx.lineWidth = (wall.kind === "exterior" ? 3.5 : 2.5) / view.zoom;
    ctx.setLineDash(wall.draft ? [6 / view.zoom, 4 / view.zoom] : []);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.setLineDash([]);
    for (const p of wall.points) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.5 / view.zoom, 0, Math.PI * 2);
      ctx.fillStyle = "#fff";
      ctx.fill();
    }
  }

  if (scale) {
    ctx.beginPath();
    ctx.moveTo(scale.p1.x, scale.p1.y);
    ctx.lineTo(scale.p2.x, scale.p2.y);
    ctx.strokeStyle = "#eab308";
    ctx.lineWidth = 2.5 / view.zoom;
    ctx.stroke();
    ctx.fillStyle = "#eab308";
    ctx.font = `${12 / view.zoom}px sans-serif`;
    ctx.fillText(
      `${scale.realMeters} m`,
      (scale.p1.x + scale.p2.x) / 2 + 6 / view.zoom,
      (scale.p1.y + scale.p2.y) / 2 - 6 / view.zoom,
    );
  }

  const live = [...draftPoints];
  if (hover && live.length > 0 && tool !== "pan" && tool !== "select") {
    live.push(hover);
  }
  if (live.length > 0) {
    ctx.beginPath();
    live.forEach((p, i) =>
      i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y),
    );
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2 / view.zoom;
    ctx.setLineDash([4 / view.zoom, 4 / view.zoom]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (scaleDraft && hover && tool === "scale") {
    ctx.beginPath();
    ctx.moveTo(scaleDraft.x, scaleDraft.y);
    ctx.lineTo(hover.x, hover.y);
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 2 / view.zoom;
    ctx.stroke();
  }

  ctx.restore();
}

export const AnnotationCanvas = forwardRef<AnnotationCanvasHandle, Props>(
  function AnnotationCanvas(
    {
      imageUrl,
      imageWidth,
      imageHeight,
      tool,
      annotation,
      scale,
      wallHeightM,
      onAnnotationChange,
      onScaleChange,
      onZoomChange,
    },
    ref,
  ) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const imgRef = useRef<HTMLImageElement | null>(null);
    const fitViewRef = useRef<ViewState>({
      offsetX: 40,
      offsetY: 40,
      zoom: 0.6,
    });
    const [imgVersion, setImgVersion] = useState(0);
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
    const [hover, setHover] = useState<Point | null>(null);

    function applyView(next: ViewState) {
      setView(next);
      onZoomChange?.(next.zoom);
    }

    function zoomByFactor(factor: number) {
      const canvas = canvasRef.current;
      const ax = canvas ? canvas.clientWidth / 2 : 0;
      const ay = canvas ? canvas.clientHeight / 2 : 0;
      setView((v) => {
        const next = zoomAround(v, v.zoom * factor, ax, ay);
        onZoomChange?.(next.zoom);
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
        // 下一幀標記重繪，避免在 effect 同步 setState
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
      // eslint-disable-next-line react-hooks/exhaustive-deps -- 僅在底圖變更時重設適配視圖
    }, [imageUrl, imageWidth, imageHeight]);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      paint(canvas, imgRef.current, {
        imageWidth,
        imageHeight,
        annotation,
        scale,
        draftPoints,
        hover,
        scaleDraft,
        tool,
        view,
      });
    }, [
      annotation,
      draftPoints,
      hover,
      imageHeight,
      imageWidth,
      imgVersion,
      scale,
      scaleDraft,
      tool,
      view,
    ]);

    useEffect(() => {
      const onResize = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        paint(canvas, imgRef.current, {
          imageWidth,
          imageHeight,
          annotation,
          scale,
          draftPoints,
          hover,
          scaleDraft,
          tool,
          view,
        });
      };
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
    }, [
      annotation,
      draftPoints,
      hover,
      imageHeight,
      imageWidth,
      scale,
      scaleDraft,
      tool,
      view,
    ]);

    // 停用滾輪／觸控板縮放（僅擋事件，不改 zoom，避免飄移）
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
      };
      canvas.addEventListener("wheel", onWheel, { passive: false });
      return () => canvas.removeEventListener("wheel", onWheel);
    }, []);

    function commitWall(points: Point[], kind: "interior" | "exterior") {
      if (points.length < 2) return;
      const wall: WallSegment = {
        id: newId(),
        kind,
        points,
        heightM: wallHeightM,
        draft: false,
      };
      onAnnotationChange({
        ...annotation,
        walls: [...annotation.walls, wall],
        updatedAt: Date.now(),
      });
    }

    function commitFloor(points: Point[]) {
      if (points.length < 3) return;
      const floor: FloorPolygon = {
        id: newId(),
        points,
        draft: false,
      };
      onAnnotationChange({
        ...annotation,
        floors: [...annotation.floors, floor],
        updatedAt: Date.now(),
      });
    }

    function finishDraft(points = draftPoints, currentTool = tool) {
      if (currentTool === "interiorWall") {
        commitWall(points, "interior");
        setDraftPoints([]);
      } else if (currentTool === "exteriorWall") {
        commitWall(points, "exterior");
        setDraftPoints([]);
      } else if (currentTool === "floor") {
        commitFloor(points);
        setDraftPoints([]);
      }
    }

    useEffect(() => {
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key === "Escape") {
          setDraftPoints([]);
          setScaleDraft(null);
        }
        if (ev.key === "Enter") {
          finishDraft(draftPoints, tool);
        }
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- 綁定最新 draft／tool
    }, [annotation, draftPoints, tool, wallHeightM, onAnnotationChange]);

    const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.setPointerCapture(e.pointerId);

      if (tool === "pan" || e.button === 1 || e.altKey) {
        setPanning(true);
        panStart.current = {
          x: e.clientX,
          y: e.clientY,
          ox: view.offsetX,
          oy: view.offsetY,
        };
        return;
      }

      const pt = canvasToImage(e.clientX, e.clientY, canvas, view);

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

      if (tool === "interiorWall" || tool === "exteriorWall" || tool === "floor") {
        setDraftPoints((prev) => [...prev, pt]);
      }
    };

    const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const start = panStart.current;
      if (panning && start) {
        // 先快取 start，避免 setView updater 延遲執行時 panStart 已被 pointerup 清空
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        const { ox, oy } = start;
        setView((v) => ({
          ...v,
          offsetX: ox + dx,
          offsetY: oy + dy,
        }));
        return;
      }
      setHover(canvasToImage(e.clientX, e.clientY, canvas, view));
    };

    const onPointerUp = () => {
      setPanning(false);
      panStart.current = null;
    };

    return (
      <div className="relative h-full w-full overflow-hidden rounded-md border border-slate-300 bg-[#e8edf2]">
        <canvas
          ref={canvasRef}
          className="h-full w-full touch-none"
          style={{
            cursor:
              tool === "pan" || panning
                ? "grab"
                : tool === "select"
                  ? "default"
                  : "crosshair",
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onDoubleClick={() => finishDraft()}
        />
        <div className="pointer-events-none absolute bottom-3 left-3 rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-900 shadow-sm">
          請用工具列 ＋／－ 縮放 · Alt／中鍵平移 · Enter／雙擊完成 · Esc 取消
        </div>
      </div>
    );
  },
);
