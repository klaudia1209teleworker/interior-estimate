"use client";

import {
  useEffect,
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
}

interface ViewState {
  offsetX: number;
  offsetY: number;
  zoom: number;
}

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

  ctx.fillStyle = "#1c2128";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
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
    ctx.fillStyle = "#2a323c";
    ctx.fillRect(0, 0, imageWidth || 800, imageHeight || 600);
    ctx.fillStyle = "#94a3b8";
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
    ctx.strokeStyle = floor.draft ? "#86efac" : "#22c55e";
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
          ? "#fdba74"
          : "#f97316"
        : wall.draft
          ? "#7dd3fc"
          : "#0ea5e9";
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
    ctx.strokeStyle = "#f8fafc";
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

export function AnnotationCanvas({
  imageUrl,
  imageWidth,
  imageHeight,
  tool,
  annotation,
  scale,
  wallHeightM,
  onAnnotationChange,
  onScaleChange,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [imgVersion, setImgVersion] = useState(0);
  const [view, setView] = useState<ViewState>({
    offsetX: 40,
    offsetY: 40,
    zoom: 0.6,
  });
  const [draftPoints, setDraftPoints] = useState<Point[]>([]);
  const [scaleDraft, setScaleDraft] = useState<Point | null>(null);
  const [panning, setPanning] = useState(false);
  const panStart = useRef<{ x: number; y: number; ox: number; oy: number } | null>(
    null,
  );
  const [hover, setHover] = useState<Point | null>(null);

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
        setView({
          offsetX: 40,
          offsetY: 40,
          zoom: Number.isFinite(fit) && fit > 0 ? fit : 0.5,
        });
      }
      setImgVersion((v) => v + 1);
    };
    img.src = imageUrl;
    return () => {
      cancelled = true;
    };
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

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 0.9 : 1.1;
    setView((v) => ({
      ...v,
      zoom: Math.min(4, Math.max(0.15, v.zoom * factor)),
    }));
  };

  return (
    <div className="relative h-full w-full overflow-hidden rounded-md border border-slate-700/80 bg-[#1c2128]">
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
        onWheel={onWheel}
      />
      <div className="pointer-events-none absolute bottom-3 left-3 rounded bg-slate-950/70 px-2 py-1 text-xs text-slate-300">
        滾輪縮放 · Alt／中鍵平移 · Enter／雙擊完成 · Esc 取消
      </div>
    </div>
  );
}
