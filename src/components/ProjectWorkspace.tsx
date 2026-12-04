"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AnnotationCanvas,
  DEFAULT_LAYER_VISIBILITY,
  type AnnotationCanvasHandle,
  type LayerVisibility,
  type OverlayPageImage,
} from "@/components/AnnotationCanvas";
import { AreaSummaryPanel } from "@/components/AreaSummaryPanel";
import { BudgetPanel } from "@/components/BudgetPanel";
import { ConstructionPanel } from "@/components/ConstructionPanel";
import { DrawingMetaPanel } from "@/components/DrawingMetaPanel";
import { GanttPanel } from "@/components/GanttPanel";
import { PageLayersPanel } from "@/components/PageLayersPanel";
import { PaymentPanel } from "@/components/PaymentPanel";
import { RegionGroupPanel } from "@/components/RegionGroupPanel";
import { UploadPanel } from "@/components/UploadPanel";
import { WallListPanel } from "@/components/WallListPanel";
import { useProjectWorkspace } from "@/hooks/useProjectWorkspace";
import {
  isGroupFloor,
  isRecognitionFloor,
  mergeWallsFromSpaces,
  resolveMetersPerPixel,
  spacesFromRecognition,
  stripAlignGuides,
  wallsAfterSpaceDeleted,
  wallsFromSpaceBoundaries,
} from "@/lib/area";
import {
  runLocalAutoDraft,
  runLocalSpacesFromRecognition,
} from "@/lib/auto-draft";
import {
  describeDrawingMeta,
  isDrawingMetaComplete,
  resolveLengthDecimalPlaces,
  resolveScaleSource,
} from "@/lib/drawing-meta";
import {
  getPageAlignment,
  resolveBasePage,
  resolveCoordSize,
} from "@/lib/page-align";
import { PageImageCache } from "@/lib/page-images";
import { loadHtmlImage } from "@/lib/pdf";
import type {
  DrawingMeta,
  EditorTool,
  FloorPolygon,
  PageAlignment,
} from "@/lib/types";
import { newId } from "@/lib/units";

/** 功能列僅選取；比例尺在「圖面資料」、牆／空間用右側 FAB */
const TOOLS: { id: EditorTool; label: string }[] = [
  { id: "select", label: "選取" },
];

/** 工具列次要／outline 鈕：白底深字高對比 */
const TOOLBAR_BTN =
  "rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40";
const TOOLBAR_BTN_ACTIVE =
  "rounded border border-teal-700 bg-teal-700 px-2.5 py-1.5 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-40";
const TOOLBAR_BTN_ACCENT =
  "rounded border border-sky-500 bg-sky-50 px-2.5 py-1.5 text-xs font-medium text-sky-950 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-40";

type SideTab = "meta" | "plan" | "work" | "budget" | "pay" | "gantt";

export function ProjectWorkspace({ projectId }: { projectId: string }) {
  const {
    project,
    floorPlan,
    annotation,
    pageImageUrl,
    areaSummary,
    loading,
    error,
    reload,
    persistProject,
    persistFloorPlan,
    persistAnnotation,
  } = useProjectWorkspace(projectId);

  const [tool, setTool] = useState<EditorTool>("select");
  const [layerVisibility, setLayerVisibility] = useState<LayerVisibility>(
    DEFAULT_LAYER_VISIBILITY,
  );
  /** 預設開「圖面資料」以便上傳／填比例 */
  const [tab, setTab] = useState<SideTab>("meta");
  const [autoMsg, setAutoMsg] = useState<string | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);
  const [zoomPct, setZoomPct] = useState(100);
  const [selectedWallId, setSelectedWallId] = useState<string | null>(null);
  const [selectedFloorId, setSelectedFloorId] = useState<string | null>(null);
  const [alignMode, setAlignMode] = useState(false);
  const [alignGuideDraw, setAlignGuideDraw] = useState(false);
  const [alignDraft, setAlignDraft] = useState<PageAlignment | null>(null);
  const [overlayImages, setOverlayImages] = useState<OverlayPageImage[]>([]);
  const [pageBusy, setPageBusy] = useState(false);
  const autoBusyRef = useRef(false);
  const pageImageUrlRef = useRef<string | null>(null);
  const canvasRef = useRef<AnnotationCanvasHandle>(null);
  const pageCacheRef = useRef(new PageImageCache());

  useEffect(() => {
    pageImageUrlRef.current = pageImageUrl;
  }, [pageImageUrl]);

  const metaReady = isDrawingMetaComplete(floorPlan?.drawingMeta);
  const scaleSource = floorPlan ? resolveScaleSource(floorPlan) : "none";
  const canAnnotate = Boolean(floorPlan?.pageImageBlob) && metaReady;
  const metersPerPixel = floorPlan ? resolveMetersPerPixel(floorPlan) : null;
  const coord = floorPlan ? resolveCoordSize(floorPlan) : null;
  const lengthDecimals = resolveLengthDecimalPlaces(floorPlan?.drawingMeta);

  const draftCount = useMemo(() => {
    if (!annotation) return 0;
    return (
      annotation.walls.filter((w) => w.draft && !w.alignGuide).length +
      annotation.floors.filter((f) => f.draft).length
    );
  }, [annotation]);

  /** 三步流程進度（UI 提示） */
  const flowSteps = useMemo(() => {
    const recognitionN =
      annotation?.floors.filter(
        (f) => isRecognitionFloor(f) && f.points.length >= 3,
      ).length ?? 0;
    const spaceN =
      annotation?.floors.filter(
        (f) => isGroupFloor(f) && f.points.length >= 3,
      ).length ?? 0;
    const wallN =
      annotation?.walls.filter((w) => !w.alignGuide).length ?? 0;
    return [
      {
        id: 1,
        label: "辨識區",
        done: recognitionN > 0,
        detail: recognitionN > 0 ? `${recognitionN} 紫` : "未做",
      },
      {
        id: 2,
        label: "空間",
        done: spaceN > 0,
        detail: spaceN > 0 ? `${spaceN} 綠` : "未做",
      },
      {
        id: 3,
        label: "牆面",
        done: wallN > 0,
        detail: wallN > 0 ? `${wallN} 段` : "未做",
      },
    ] as const;
  }, [annotation]);

  /** 無空間則不可「依空間建牆」 */
  const hasSpacesForWalls = flowSteps[1].done;

  /** 施工／預算：可綁定的空間選項 */
  const workSpaceOptions = useMemo(
    () =>
      (annotation?.floors ?? [])
        .filter((f) => isGroupFloor(f) && f.points.length >= 3)
        .map((f, i) => ({
          id: f.id,
          label: f.label?.trim() || `空間 ${i + 1}`,
          locked: Boolean(f.locked),
        })),
    [annotation],
  );

  const activeAlignment: PageAlignment = useMemo(() => {
    if (!floorPlan) return { page: 1, offsetX: 0, offsetY: 0, scale: 1 };
    if (alignMode && alignDraft) return alignDraft;
    return getPageAlignment(floorPlan, floorPlan.page);
  }, [alignDraft, alignMode, floorPlan]);

  // 上傳／換檔時重建快取
  useEffect(() => {
    const cache = pageCacheRef.current;
    return () => cache.clear();
  }, [projectId]);

  useEffect(() => {
    if (!floorPlan?.pageImageBlob) return;
    const cache = pageCacheRef.current;
    if (floorPlan.mimeType !== "application/pdf") {
      cache.putImage(
        floorPlan.pageImageBlob,
        floorPlan.pageWidth ?? 0,
        floorPlan.pageHeight ?? 0,
      );
      return;
    }
    cache.seed(
      floorPlan.page,
      floorPlan.pageImageBlob,
      floorPlan.pageWidth ?? 0,
      floorPlan.pageHeight ?? 0,
    );
    // 背景備妥 PDF buffer，供換頁／疊加
    void floorPlan.blob.arrayBuffer().then((buf) => {
      cache.setPdfBuffer(buf);
    });
  }, [floorPlan]);

  // 載入疊加頁影像
  useEffect(() => {
    let cancelled = false;
    async function loadOverlays() {
      if (!floorPlan || floorPlan.mimeType !== "application/pdf") {
        setOverlayImages([]);
        return;
      }
      const pages = (floorPlan.overlayPages ?? []).filter(
        (p) => p !== floorPlan.page,
      );
      if (pages.length === 0) {
        setOverlayImages([]);
        return;
      }
      try {
        const cache = pageCacheRef.current;
        const items: OverlayPageImage[] = [];
        for (const page of pages) {
          const rendered = await cache.ensure(page, floorPlan.blob);
          if (cancelled) return;
          items.push({
            page,
            url: rendered.url,
            nativeWidth: rendered.width,
            nativeHeight: rendered.height,
            alignment: getPageAlignment(floorPlan, page),
          });
        }
        if (!cancelled) setOverlayImages(items);
      } catch {
        if (!cancelled) setOverlayImages([]);
      }
    }
    void loadOverlays();
    return () => {
      cancelled = true;
    };
  }, [floorPlan]);

  // 基準頁變更時，鎖定座標系為該頁尺寸
  async function ensureBaseCoord(nextPlan: typeof floorPlan, basePage: number) {
    if (!nextPlan || nextPlan.mimeType !== "application/pdf") return nextPlan;
    try {
      const rendered = await pageCacheRef.current.ensure(
        basePage,
        nextPlan.blob,
      );
      return {
        ...nextPlan,
        basePage,
        coordWidth: rendered.width,
        coordHeight: rendered.height,
      };
    } catch {
      return { ...nextPlan, basePage };
    }
  }

  async function changePage(page: number) {
    if (!floorPlan || floorPlan.mimeType !== "application/pdf") return;
    if (page < 1 || page > floorPlan.pageCount) return;
    setPageBusy(true);
    setAlignMode(false);
    setAlignDraft(null);
    try {
      const rendered = await pageCacheRef.current.ensure(page, floorPlan.blob);
      const basePage = resolveBasePage(floorPlan);
      let next = {
        ...floorPlan,
        page,
        pageImageBlob: rendered.blob,
        pageWidth: rendered.width,
        pageHeight: rendered.height,
        basePage,
        coordWidth: floorPlan.coordWidth,
        coordHeight: floorPlan.coordHeight,
        overlayPages: (floorPlan.overlayPages ?? []).filter((p) => p !== page),
      };
      // 若尚無座標系，以基準頁鎖定
      if (!next.coordWidth || !next.coordHeight) {
        const base = await pageCacheRef.current.ensure(basePage, floorPlan.blob);
        next = {
          ...next,
          coordWidth: base.width,
          coordHeight: base.height,
        };
      }
      await persistFloorPlan(next);
      setAutoMsg(`已切換至第 ${page} 頁（標註保留於基準座標系）`);
    } catch (e) {
      setAutoMsg(e instanceof Error ? e.message : "換頁失敗");
    } finally {
      setPageBusy(false);
    }
  }

  async function saveFloorPlanWithLayers(next: NonNullable<typeof floorPlan>) {
    // 若基準頁變更，更新座標系
    const prevBase = floorPlan ? resolveBasePage(floorPlan) : 1;
    const nextBase = resolveBasePage(next);
    let plan = next;
    if (nextBase !== prevBase || !next.coordWidth || !next.coordHeight) {
      plan = (await ensureBaseCoord(next, nextBase)) ?? next;
    }
    await persistFloorPlan(plan);
  }

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center bg-[#e8edf2] text-slate-800">
        載入中…
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-[#e8edf2] text-slate-800">
        <p>{error ?? "找不到專案"}</p>
        <Link href="/" className="font-medium text-teal-800 underline">
          回到列表
        </Link>
      </div>
    );
  }

  function selectTool(next: EditorTool) {
    if (!canAnnotate) {
      setAutoMsg("請先於右側「圖面資料」完成紙幅與繪圖比例");
      setTab("meta");
      return;
    }
    if (alignMode) {
      setAlignMode(false);
      setAlignGuideDraw(false);
    }
    setTool(next);
  }

  /** 右側 FAB：新增一段牆於圖心；若已選空間則寫入 spaceId */
  function addWallFromPanel() {
    if (!annotation || !canAnnotate) {
      setAutoMsg("請先完成圖面資料後再新增牆線");
      setTab("meta");
      return;
    }
    const w = coord?.width ?? floorPlan?.pageWidth ?? 800;
    const h = coord?.height ?? floorPlan?.pageHeight ?? 600;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const half = Math.max(48, Math.min(w, h) * 0.12);
    const bindSpace =
      selectedFloorId &&
      annotation.floors.some(
        (f) => f.id === selectedFloorId && isGroupFloor(f),
      )
        ? selectedFloorId
        : undefined;
    const wall = {
      id: newId(),
      kind: "interior" as const,
      points: [
        { x: cx - half, y: cy },
        { x: cx + half, y: cy },
      ],
      heightM: project?.defaultWallHeightM ?? 2.8,
      draft: false as const,
      spaceId: bindSpace,
    };
    void persistAnnotation({
      ...annotation,
      walls: [...annotation.walls, wall],
      updatedAt: Date.now(),
    });
    setSelectedWallId(wall.id);
    if (bindSpace) setSelectedFloorId(bindSpace);
    setTool("select");
    setTab("plan");
    setAutoMsg(
      bindSpace
        ? "已新增牆線並歸屬目前空間：請拖移／拉端點調整"
        : "已新增牆線：請拖移調整；可在右側列表歸屬空間",
    );
  }

  function selectWall(id: string | null) {
    setSelectedWallId(id);
    if (!id || !annotation) return;
    const w = annotation.walls.find((x) => x.id === id);
    if (w?.spaceId) {
      const space = annotation.floors.find(
        (f) => f.id === w.spaceId && isGroupFloor(f),
      );
      if (space) setSelectedFloorId(space.id);
    }
  }

  function selectFloor(id: string | null) {
    setSelectedFloorId(id);
    if (id) setSelectedWallId(null);
  }

  /** 右側 FAB：進入逐點繪製任意多邊形空間 */
  function addSpaceFromPanel() {
    if (!annotation || !canAnnotate) {
      setAutoMsg("請先完成圖面資料後再新增空間");
      setTab("meta");
      return;
    }
    setSelectedWallId(null);
    setSelectedFloorId(null);
    setTool("floor");
    setTab("plan");
    setAutoMsg(
      "繪製空間：在圖上逐點點選（≥3 點）· 點回起點／Enter／雙擊閉合 · 之後可拉頂點、邊中點加點、Alt＋點刪點，再命名鎖定",
    );
  }

  function clearAlignGuides() {
    if (!annotation) return;
    void persistAnnotation(stripAlignGuides(annotation));
  }

  /**
   * 圖面辨識：僅本機演算（不上傳、無需 API key）。
   * metaOverride：剛確認圖面資料時傳入，避免 state 尚未刷新。
   */
  /** 步驟 1：僅更新紫識別區；不碰綠框空間與牆線 */
  async function runFloorplanRecognition(metaOverride?: DrawingMeta) {
    if (!project) return;
    const meta = metaOverride ?? floorPlan?.drawingMeta;
    if (!isDrawingMetaComplete(meta)) {
      setAutoMsg("請先完成圖面資料後再執行圖面辨識");
      setTab("meta");
      return;
    }
    const size = floorPlan ? resolveCoordSize(floorPlan) : null;
    // 用 ref 取最新 URL，避免 persist 後 closure 仍握著已 revoke 的舊網址
    const imageUrl = pageImageUrlRef.current ?? pageImageUrl;
    if (!imageUrl || !size) {
      setAutoMsg("請先上傳並顯示底圖");
      return;
    }
    if (!annotation) {
      setAutoMsg("標註資料尚未就緒");
      return;
    }
    if (autoBusyRef.current) return;

    const width = size.width;
    const height = size.height;
    const currentAnn = annotation;

    autoBusyRef.current = true;
    setAutoBusy(true);
    setAutoMsg("步驟1：正在辨識紫識別區…");

    try {
      const img = await loadHtmlImage(imageUrl);
      const lockedRegions = currentAnn.floors.filter(
        (f) => isRecognitionFloor(f) && f.locked,
      );
      const referenceSpaces = currentAnn.floors.filter(
        (f) => isGroupFloor(f) && f.points.length >= 3,
      );
      const result = await runLocalAutoDraft(img, {
        wallHeightM: project.defaultWallHeightM,
        sourceWidth: width,
        sourceHeight: height,
        lockedRegions,
        referenceSpaces,
      });

      // 保留全部綠框空間與既有牆；只替換未鎖定的紫識別區草稿
      const keepSpaces = currentAnn.floors.filter((f) => isGroupFloor(f));
      const keepLockedRecognition = currentAnn.floors.filter(
        (f) => isRecognitionFloor(f) && f.locked,
      );
      await persistAnnotation({
        ...currentAnn,
        // 步驟1不改牆（舊專案牆線原樣保留）
        walls: currentAnn.walls,
        floors:
          lockedRegions.length > 0
            ? [...keepLockedRecognition, ...keepSpaces]
            : [...keepSpaces, ...result.floors],
        updatedAt: Date.now(),
      });
      setAutoMsg(result.note);
      setTab("plan");
    } catch (e) {
      setAutoMsg(e instanceof Error ? e.message : "圖面辨識失敗");
    } finally {
      autoBusyRef.current = false;
      setAutoBusy(false);
    }
  }

  /** 步驟 2：由紫識別區產生綠框空間（亦可「＋空間」手繪）；啟發式貼合已標綠框尺度 */
  async function createSpacesFromRecognitionRegions() {
    if (!annotation || !canAnnotate) {
      setAutoMsg("請先完成圖面資料");
      setTab("meta");
      return;
    }
    const recognition = annotation.floors.filter(
      (f) => isRecognitionFloor(f) && f.points.length >= 3,
    );
    if (recognition.length === 0) {
      setAutoMsg("尚無紫識別區。請先執行「圖面辨識／更新並重新辨識圖面」（步驟1）");
      setTab("meta");
      return;
    }
    if (autoBusyRef.current) return;

    const size = floorPlan ? resolveCoordSize(floorPlan) : null;
    const imageUrl = pageImageUrlRef.current ?? pageImageUrl;
    const referenceSpaces = annotation.floors.filter(
      (f) => isGroupFloor(f) && f.points.length >= 3,
    );

    let freshSpaces: FloorPolygon[] | undefined;
    let note: string | undefined;
    if (imageUrl && size) {
      autoBusyRef.current = true;
      setAutoBusy(true);
      setAutoMsg("步驟2：正在依識別區切分空間…");
      try {
        const img = await loadHtmlImage(imageUrl);
        const result = await runLocalSpacesFromRecognition(img, {
          sourceWidth: size.width,
          sourceHeight: size.height,
          recognition,
          referenceSpaces,
        });
        if (result.spaces.length > 0) {
          freshSpaces = result.spaces;
          note = result.note;
        }
      } catch (e) {
        setAutoMsg(
          e instanceof Error ? e.message : "從辨識產空間失敗，改用識別區對應",
        );
      } finally {
        autoBusyRef.current = false;
        setAutoBusy(false);
      }
    }

    const { floors, added } = spacesFromRecognition(
      annotation.floors,
      freshSpaces,
    );
    void persistAnnotation({
      ...annotation,
      floors,
      updatedAt: Date.now(),
    });
    setTool("select");
    setTab("plan");
    setAutoMsg(
      added > 0
        ? `${note ?? `步驟2：已從辨識區產生 ${added} 個空間（綠）`}。可微調／命名／鎖定，或再「＋空間」手繪。`
        : "步驟2：沒有可產生的空間（可能辨識區為空）",
    );
  }

  /** 步驟 3：依空間邊界建立牆線；無空間則不建牆（手動＋牆線仍可用） */
  function buildWallsFromSpaces() {
    if (!annotation || !canAnnotate || !project) {
      setAutoMsg("請先完成圖面資料");
      setTab("meta");
      return;
    }
    const spaces = annotation.floors.filter(
      (f) => isGroupFloor(f) && !f.draft && f.points.length >= 3,
    );
    if (spaces.length === 0) {
      setAutoMsg(
        "尚無空間，不建立牆面。請先「從辨識區產生空間」或「＋空間」手繪（步驟2）；或用「＋牆線」手動。",
      );
      setTab("plan");
      return;
    }
    const generated = wallsFromSpaceBoundaries(
      annotation.floors,
      project.defaultWallHeightM,
      annotation.walls,
    );
    if (generated.length === 0) {
      setAutoMsg(
        "有空間但無法從邊界建立牆線（邊長過短，或邊界已由鎖定／手動牆覆蓋）。",
      );
      return;
    }
    const { walls, added } = mergeWallsFromSpaces(
      annotation.walls,
      generated,
    );
    void persistAnnotation({
      ...annotation,
      walls,
      updatedAt: Date.now(),
    });
    setTool("select");
    setTab("plan");
    setAutoMsg(
      added > 0
        ? `步驟3：已為空間補建 ${added} 段牆線草稿（鎖定／手動牆保留；端點已貼合已調牆，共邊去重）。可再「＋牆線」補線。`
        : "步驟3：各空間邊界已有對應牆（鎖定／手動／共邊），未新增重複牆段。新空間若仍無牆，請確認已閉合且邊長足夠。",
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-slate-200 bg-white/95 px-4 py-3">
        <Link href="/" className="text-sm text-slate-600 hover:text-teal-700">
          ← 專案列表
        </Link>
        <input
          className="min-w-[12rem] flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-base font-semibold text-slate-900"
          value={project.name}
          onChange={(e) =>
            void persistProject({ ...project, name: e.target.value })
          }
        />
        <input
          className="w-40 rounded border border-slate-300 bg-white px-2 py-1 text-sm text-slate-800"
          placeholder="客戶"
          value={project.clientName}
          onChange={(e) =>
            void persistProject({ ...project, clientName: e.target.value })
          }
        />
        <label className="flex items-center gap-1 text-xs text-slate-600">
          牆高 m
          <input
            type="number"
            step="0.1"
            className="w-16 rounded border border-slate-300 bg-white px-1 py-1 text-slate-900"
            value={project.defaultWallHeightM}
            onChange={(e) =>
              void persistProject({
                ...project,
                defaultWallHeightM: Number(e.target.value) || 2.8,
              })
            }
          />
        </label>
      </header>

      {/* 左圖／右側欄：高度鎖定於視窗；僅右側 overflow-y 捲動，不帶動左圖 */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden p-3 max-lg:min-h-[42vh]">
          <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-white p-2">
            {TOOLS.map((t) => {
              const locked = !canAnnotate;
              return (
                <button
                  key={t.id}
                  type="button"
                  disabled={locked || pageBusy}
                  title={locked ? "請先完成圖面資料" : undefined}
                  className={
                    tool === t.id ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN
                  }
                  onClick={() => selectTool(t.id)}
                >
                  {t.label}
                </button>
              );
            })}
            <span className="hidden text-[10px] text-slate-500 sm:inline">
              Space＋拖曳平移
            </span>
            <span
              className="mx-0.5 hidden h-5 w-px bg-slate-200 sm:inline-block"
              aria-hidden
            />
            <span className="text-[10px] font-medium text-slate-600">圖層</span>
            {(
              [
                ["recognition", "識別區", "紫", "border-violet-600 bg-violet-600 text-white", "border-violet-300 bg-violet-50 text-violet-900"],
                ["spaces", "空間", "綠", "border-emerald-600 bg-emerald-600 text-white", "border-emerald-300 bg-emerald-50 text-emerald-900"],
                ["walls", "牆面", "單色", "border-slate-700 bg-slate-800 text-white", "border-slate-300 bg-white text-slate-800"],
              ] as const
            ).map(([key, label, tint, onCls, offCls]) => {
              const on = layerVisibility[key];
              return (
                <button
                  key={key}
                  type="button"
                  title={`顯示／隱藏${label}（${tint}）`}
                  aria-pressed={on}
                  className={`rounded border px-2 py-1 text-[11px] font-medium ${
                    on ? onCls : offCls
                  }`}
                  onClick={() =>
                    setLayerVisibility((prev) => ({
                      ...prev,
                      [key]: !prev[key],
                    }))
                  }
                >
                  {on ? "●" : "○"} {label}
                </button>
              );
            })}
            <span
              className="mx-0.5 hidden h-5 w-px bg-slate-200 sm:inline-block"
              aria-hidden
            />
            <button
              type="button"
              disabled={!annotation}
              className={TOOLBAR_BTN}
              title="縮小（以畫布中心為準）"
              aria-label="縮小"
              onClick={() => canvasRef.current?.zoomOut()}
            >
              －
            </button>
            <span className="min-w-[3.25rem] rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-center text-[11px] font-semibold tabular-nums text-slate-900">
              {zoomPct}%
            </span>
            <button
              type="button"
              disabled={!annotation}
              className={TOOLBAR_BTN}
              title="放大（以畫布中心為準）"
              aria-label="放大"
              onClick={() => canvasRef.current?.zoomIn()}
            >
              ＋
            </button>
            <button
              type="button"
              disabled={!annotation}
              className={TOOLBAR_BTN}
              title="重設為適配視圖"
              onClick={() => canvasRef.current?.resetView()}
            >
              重設
            </button>
            {floorPlan && (
              <>
                <span
                  className="mx-0.5 hidden h-5 w-px bg-slate-200 sm:inline-block"
                  aria-hidden
                />
                <label
                  className="flex items-center gap-1.5 text-[11px] text-slate-700"
                  title={floorPlan.fileName}
                >
                  <span className="shrink-0 font-medium text-slate-600">
                    平面圖
                  </span>
                  <span className="max-w-[7rem] truncate text-slate-800 sm:max-w-[10rem]">
                    {floorPlan.fileName}
                  </span>
                  {floorPlan.mimeType === "application/pdf" &&
                  floorPlan.pageCount > 1 ? (
                    <select
                      className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] text-slate-900 disabled:opacity-40"
                      value={floorPlan.page}
                      disabled={pageBusy}
                      aria-label="切換底圖頁"
                      onChange={(e) => void changePage(Number(e.target.value))}
                    >
                      {Array.from(
                        { length: floorPlan.pageCount },
                        (_, i) => i + 1,
                      ).map((p) => (
                        <option key={p} value={p}>
                          第 {p} 頁
                          {p === resolveBasePage(floorPlan) ? " · 基準" : ""}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-[10px] text-slate-600">
                      {floorPlan.pageCount > 1
                        ? `第 ${floorPlan.page} 頁`
                        : "單頁"}
                    </span>
                  )}
                </label>
              </>
            )}
            <span
              className="mx-0.5 hidden h-5 w-px bg-slate-200 sm:inline-block"
              aria-hidden
            />
            <button
              type="button"
              disabled={autoBusy || !pageImageUrl || !canAnnotate}
              className={TOOLBAR_BTN_ACCENT}
              title="步驟1：本機只辨識紫識別區（不上傳）；不自動產空間／牆"
              onClick={() => void runFloorplanRecognition()}
            >
              {autoBusy ? "辨識中…" : "圖面辨識"}
            </button>
            <button
              type="button"
              className={TOOLBAR_BTN}
              onClick={() => void reload()}
            >
              重新載入
            </button>
          </div>
          {floorPlan?.pageImageBlob && !metaReady && (
            <p className="shrink-0 rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-950">
              已上傳底圖。請先於右側「圖面資料」確認紙幅與比例（步驟1 紫識別區）；再於「底圖／面積」做步驟2 空間、步驟3 牆。
            </p>
          )}
          {metaReady && floorPlan?.drawingMeta && (
            <p className="shrink-0 rounded border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-900">
              圖面：{describeDrawingMeta(floorPlan.drawingMeta)}
              {scaleSource === "manual" ? " · 目前以手動比例尺覆寫" : ""}
              {floorPlan.mimeType === "application/pdf"
                ? ` · 底圖第 ${floorPlan.page} 頁 · 基準第 ${resolveBasePage(floorPlan)} 頁`
                : ""}
            </p>
          )}
          {autoMsg && (
            <p className="shrink-0 rounded border border-sky-200 bg-sky-50 px-2 py-1.5 text-xs text-sky-950">
              {autoMsg}
            </p>
          )}
          {/*
            絕對填滿：避免 flex-1 + overflow-hidden 下 h-full canvas
            高度循環／塌成 0，導致 pointer hit 失效無法畫牆。
            外層仍 overflow-hidden，右側滾動不會撐動左圖。
          */}
          <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
            <div className="absolute inset-0">
              {annotation ? (
                <AnnotationCanvas
                  ref={canvasRef}
                  imageUrl={pageImageUrl}
                  pageNativeWidth={floorPlan?.pageWidth ?? 800}
                  pageNativeHeight={floorPlan?.pageHeight ?? 600}
                  imageWidth={coord?.width ?? floorPlan?.pageWidth ?? 800}
                  imageHeight={coord?.height ?? floorPlan?.pageHeight ?? 600}
                  pageAlignment={activeAlignment}
                  overlayImages={overlayImages}
                  alignMode={alignMode}
                  onAlignDraftChange={(next) => setAlignDraft(next)}
                  alignGuideDraw={alignGuideDraw}
                  showAlignGuides={
                    alignMode && (floorPlan?.overlayPages?.length ?? 0) === 0
                  }
                  tool={canAnnotate && !alignMode ? tool : "select"}
                  annotation={annotation}
                  layerVisibility={layerVisibility}
                  scale={floorPlan?.scale}
                  wallHeightM={project.defaultWallHeightM}
                  metersPerPixel={metersPerPixel}
                  selectedWallId={selectedWallId}
                  selectedFloorId={selectedFloorId}
                  lengthDecimals={lengthDecimals}
                  onSelectWall={(id) => {
                    selectWall(id);
                    if (id) {
                      setTool("select");
                      setTab("plan");
                    }
                  }}
                  onSelectFloor={selectFloor}
                  onZoomChange={(z) =>
                    setZoomPct(Math.max(1, Math.round(z * 100)))
                  }
                  onAnnotationChange={(next) => {
                    if (!canAnnotate) return;
                    void persistAnnotation(next);
                  }}
                  onScaleChange={(scale) => {
                    if (!floorPlan || !canAnnotate) return;
                    void persistFloorPlan({ ...floorPlan, scale });
                  }}
                  onToolChange={(next) => setTool(next)}
                />
              ) : (
                <div className="flex h-full items-center justify-center rounded-md border border-dashed border-slate-300 bg-white text-sm text-slate-600">
                  請先於右側上傳平面圖
                </div>
              )}
            </div>
          </div>
        </main>

        <aside className="flex min-h-0 w-full shrink-0 flex-col overflow-hidden border-t border-slate-200 bg-white max-lg:max-h-[58vh] lg:w-80 lg:border-l lg:border-t-0">
          <nav className="flex shrink-0 flex-wrap gap-1 border-b border-slate-200 p-2">
            {(
              [
                ["meta", "圖面資料"],
                ["plan", "底圖／面積"],
                ["work", "施工"],
                ["budget", "預算"],
                ["pay", "收款"],
                ["gantt", "甘特"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`rounded px-2 py-1 text-[11px] ${
                  tab === id
                    ? "bg-teal-700 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain p-3">
            {tab === "meta" && (
              <>
                <UploadPanel
                  projectId={projectId}
                  floorPlan={floorPlan}
                  onSaved={async (plan) => {
                    pageCacheRef.current.clear();
                    await persistFloorPlan(plan);
                    await reload();
                  }}
                />
                {floorPlan?.pageImageBlob ? (
                  <DrawingMetaPanel
                    key={floorPlan.id}
                    floorPlan={floorPlan}
                    busy={autoBusy}
                    onSave={async (meta) => {
                      // persist 僅改 meta 時不得 revoke 底圖 URL（見 useProjectWorkspace.applyPageUrl）
                      await persistFloorPlan({
                        ...floorPlan,
                        drawingMeta: meta,
                      });
                      setAutoMsg("步驟1：正在辨識紫識別區…");
                      await runFloorplanRecognition(meta);
                    }}
                    onPatchSettings={async (meta) => {
                      await persistFloorPlan({
                        ...floorPlan,
                        drawingMeta: meta,
                      });
                    }}
                  />
                ) : (
                  <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900">
                    請先上傳 PDF 或圖片，再填寫紙幅、繪圖比例與設定值。
                  </p>
                )}
                {floorPlan?.scale && (
                  <section className="space-y-1.5 rounded border border-slate-200 bg-white px-2 py-2">
                    <h3 className="text-xs font-semibold text-slate-800">
                      手動比例尺（覆寫）
                    </h3>
                    <p className="text-[11px] text-slate-600">
                      目前以手動兩點比例尺覆寫紙幅比例。可清除改回紙幅＋繪圖比例。
                    </p>
                    <button
                      type="button"
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-800 hover:bg-slate-100"
                      onClick={() =>
                        void persistFloorPlan({
                          ...floorPlan,
                          scale: undefined,
                        })
                      }
                    >
                      清除手動比例尺
                    </button>
                  </section>
                )}
              </>
            )}
            {tab === "plan" && (
              <>
                {floorPlan && (
                  <PageLayersPanel
                    floorPlan={floorPlan}
                    alignMode={alignMode}
                    alignGuideDraw={alignGuideDraw}
                    alignDraft={alignDraft}
                    onAlignModeChange={(on) => {
                      setAlignMode(on);
                      if (!on) setAlignGuideDraw(false);
                    }}
                    onAlignGuideDrawChange={setAlignGuideDraw}
                    onAlignDraftChange={setAlignDraft}
                    onClearAlignGuides={clearAlignGuides}
                    onSave={(next) => {
                      const hadOverlay =
                        (floorPlan.overlayPages?.length ?? 0) > 0;
                      const willOverlay =
                        (next.overlayPages?.length ?? 0) > 0;
                      if (!hadOverlay && willOverlay) clearAlignGuides();
                      void saveFloorPlanWithLayers(next);
                    }}
                  />
                )}
                <section className="space-y-2 rounded border border-slate-200 bg-slate-50 px-2 py-2">
                  <h2 className="text-sm font-semibold text-slate-800">
                    圖面流程（三步）
                  </h2>
                  <ol className="flex flex-wrap gap-1.5">
                    {flowSteps.map((s) => (
                      <li
                        key={s.id}
                        className={`rounded border px-2 py-1 text-[10px] font-medium ${
                          s.done
                            ? "border-teal-600 bg-teal-50 text-teal-900"
                            : "border-slate-300 bg-white text-slate-600"
                        }`}
                      >
                        {s.id}. {s.label}
                        <span className="ml-1 font-normal opacity-80">
                          {s.detail}
                        </span>
                      </li>
                    ))}
                  </ol>
                  <p className="text-[10px] leading-relaxed text-slate-600">
                    ①「更新並重新辨識／圖面辨識」只產紫框。②從辨識產空間或＋空間手繪。③依空間建牆或＋牆線。
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={!canAnnotate || autoBusy}
                      className="rounded border border-violet-600 bg-violet-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-violet-700 disabled:opacity-40"
                      onClick={() => void runFloorplanRecognition()}
                    >
                      1·辨識區
                    </button>
                    <button
                      type="button"
                      disabled={!canAnnotate}
                      className="rounded border border-emerald-600 bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-700 disabled:opacity-40"
                      onClick={createSpacesFromRecognitionRegions}
                    >
                      2·從辨識產空間
                    </button>
                    <button
                      type="button"
                      disabled={!canAnnotate || !hasSpacesForWalls}
                      title={
                        hasSpacesForWalls
                          ? "依空間邊界建牆"
                          : "尚無空間，不建立牆面"
                      }
                      className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-white hover:bg-slate-900 disabled:opacity-40"
                      onClick={buildWallsFromSpaces}
                    >
                      3·依空間建牆
                    </button>
                  </div>
                </section>
                <RegionGroupPanel
                  annotation={annotation}
                  disabled={!canAnnotate}
                  selectedFloorId={selectedFloorId}
                  onSelectFloor={selectFloor}
                  onChange={(floors) => {
                    if (!annotation || !canAnnotate) return;
                    void persistAnnotation({
                      ...annotation,
                      floors,
                      updatedAt: Date.now(),
                    });
                  }}
                  onDeleteSpace={(spaceId) => {
                    if (!annotation || !canAnnotate) return;
                    void persistAnnotation({
                      ...annotation,
                      floors: annotation.floors.filter((f) => f.id !== spaceId),
                      walls: wallsAfterSpaceDeleted(
                        annotation.walls,
                        spaceId,
                      ),
                      updatedAt: Date.now(),
                    });
                    if (selectedFloorId === spaceId) setSelectedFloorId(null);
                  }}
                  onCreateFromRecognition={createSpacesFromRecognitionRegions}
                />
                <WallListPanel
                  annotation={annotation}
                  metersPerPixel={metersPerPixel}
                  selectedWallId={selectedWallId}
                  selectedFloorId={selectedFloorId}
                  lengthDecimals={lengthDecimals}
                  onSelectWall={(id) => {
                    selectWall(id);
                    if (id) setTool("select");
                  }}
                  onWallsChange={(walls) => {
                    if (!annotation || !canAnnotate) return;
                    void persistAnnotation({
                      ...annotation,
                      walls,
                      updatedAt: Date.now(),
                    });
                  }}
                  onBuildFromSpaces={
                    hasSpacesForWalls ? buildWallsFromSpaces : undefined
                  }
                />
                <AreaSummaryPanel
                  summary={areaSummary}
                  scaleSource={scaleSource}
                  annotation={annotation}
                  draftCount={draftCount}
                  lengthDecimals={lengthDecimals}
                  onClearManualScale={
                    floorPlan?.scale
                      ? () => {
                          void persistFloorPlan({
                            ...floorPlan,
                            scale: undefined,
                          });
                        }
                      : undefined
                  }
                  onOverridesChange={(overrides) => {
                    if (!annotation) return;
                    void persistAnnotation({ ...annotation, overrides });
                  }}
                  onConfirmDrafts={() => {
                    if (!annotation) return;
                    void persistAnnotation({
                      ...annotation,
                      // 確認＝鎖定牆（計入彙總、不可拖移）；對齊空間鎖定語意
                      walls: annotation.walls.map((w) =>
                        w.alignGuide
                          ? { ...w, draft: false }
                          : { ...w, draft: false, locked: true },
                      ),
                      floors: annotation.floors.map((f) => ({
                        ...f,
                        draft: false,
                      })),
                    });
                  }}
                  onClearDrafts={() => {
                    if (!annotation) return;
                    void persistAnnotation({
                      ...annotation,
                      walls: annotation.walls.filter(
                        (w) => !w.draft || w.locked,
                      ),
                      floors: annotation.floors.filter((f) => !f.draft),
                    });
                  }}
                />
              </>
            )}
            {tab === "work" && (
              <ConstructionPanel
                project={project}
                summary={areaSummary}
                spaces={workSpaceOptions}
                onChange={(next) => void persistProject(next)}
              />
            )}
            {tab === "budget" && (
              <BudgetPanel
                project={project}
                summary={areaSummary}
                spaces={workSpaceOptions}
              />
            )}
            {tab === "pay" && (
              <PaymentPanel
                project={project}
                summary={areaSummary}
                onChange={(next) => void persistProject(next)}
              />
            )}
            {tab === "gantt" && (
              <GanttPanel
                project={project}
                onChange={(next) => void persistProject(next)}
              />
            )}
          </div>
          {/* ＋牆線／＋空間：懸浮於右側欄底部（不隨分頁內容捲走） */}
          <div className="shrink-0 border-t border-slate-200 bg-white/95 p-2 shadow-[0_-6px_16px_rgba(15,23,42,0.06)] backdrop-blur-sm">
            <p className="mb-1.5 text-[10px] text-slate-500">
              手動備援：＋空間（步驟2）逐點繪製；＋牆線（步驟3）於圖心
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={!canAnnotate}
                title={
                  canAnnotate
                    ? "新增牆線於圖心"
                    : "請先完成圖面資料"
                }
                className="min-w-0 flex-1 rounded border border-slate-800 bg-slate-800 px-2 py-1.5 text-[11px] font-medium text-white hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => {
                  setTab("plan");
                  addWallFromPanel();
                }}
              >
                ＋ 牆線
              </button>
              <button
                type="button"
                disabled={!canAnnotate}
                title={
                  canAnnotate
                    ? "逐點繪製任意多邊形空間"
                    : "請先完成圖面資料"
                }
                className="min-w-0 flex-1 rounded border border-emerald-700 bg-emerald-700 px-2 py-1.5 text-[11px] font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => {
                  setTab("plan");
                  addSpaceFromPanel();
                }}
              >
                ＋ 空間
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
