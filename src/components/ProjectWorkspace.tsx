"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import {
  AnnotationCanvas,
  type AnnotationCanvasHandle,
} from "@/components/AnnotationCanvas";
import { ApiKeySettings } from "@/components/ApiKeySettings";
import { AreaSummaryPanel } from "@/components/AreaSummaryPanel";
import { BudgetPanel } from "@/components/BudgetPanel";
import { ConstructionPanel } from "@/components/ConstructionPanel";
import { DrawingMetaPanel } from "@/components/DrawingMetaPanel";
import { GanttPanel } from "@/components/GanttPanel";
import { PaymentPanel } from "@/components/PaymentPanel";
import { UploadPanel } from "@/components/UploadPanel";
import { useProjectWorkspace } from "@/hooks/useProjectWorkspace";
import { runLocalAutoDraft } from "@/lib/auto-draft";
import {
  describeDrawingMeta,
  isDrawingMetaComplete,
  resolveScaleSource,
} from "@/lib/drawing-meta";
import { loadHtmlImage } from "@/lib/pdf";
import type { DrawingMeta, EditorTool } from "@/lib/types";
import {
  imageSourceToJpegDataUrl,
  requestVisionDraft,
  VisionDraftError,
} from "@/lib/vision-draft";

const TOOLS: { id: EditorTool; label: string }[] = [
  { id: "pan", label: "平移" },
  { id: "scale", label: "比例尺" },
  { id: "exteriorWall", label: "外牆" },
  { id: "interiorWall", label: "內牆" },
  { id: "floor", label: "地板" },
];

/** 工具列次要／outline 鈕：白底深字高對比 */
const TOOLBAR_BTN =
  "rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40";
const TOOLBAR_BTN_ACTIVE = "rounded border border-teal-700 bg-teal-700 px-2.5 py-1.5 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-40";
const TOOLBAR_BTN_ACCENT =
  "rounded border border-sky-500 bg-sky-50 px-2.5 py-1.5 text-xs font-medium text-sky-950 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-40";

type SideTab = "plan" | "work" | "budget" | "pay" | "gantt";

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

  const [tool, setTool] = useState<EditorTool>("pan");
  const [tab, setTab] = useState<SideTab>("plan");
  const [autoMsg, setAutoMsg] = useState<string | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);
  const [zoomPct, setZoomPct] = useState(100);
  const autoBusyRef = useRef(false);
  const canvasRef = useRef<AnnotationCanvasHandle>(null);

  const metaReady = isDrawingMetaComplete(floorPlan?.drawingMeta);
  const scaleSource = floorPlan ? resolveScaleSource(floorPlan) : "none";
  const canAnnotate = Boolean(floorPlan?.pageImageBlob) && metaReady;

  const draftCount = useMemo(() => {
    if (!annotation) return 0;
    return (
      annotation.walls.filter((w) => w.draft).length +
      annotation.floors.filter((f) => f.draft).length
    );
  }, [annotation]);

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center text-slate-600">
        載入中…
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-slate-700">
        <p>{error ?? "找不到專案"}</p>
        <Link href="/" className="text-teal-700 underline">
          回到列表
        </Link>
      </div>
    );
  }

  function selectTool(next: EditorTool) {
    if (!canAnnotate && next !== "pan") {
      setAutoMsg("請先於右側完成「圖面基本資料」（紙幅與繪圖比例）");
      setTab("plan");
      return;
    }
    setTool(next);
  }

  /**
   * mode=vision：優先雲端 Vision，失敗／缺 key 回退本機啟發式
   * mode=local：僅本機啟發式
   * metaOverride：剛確認圖面資料時傳入，避免 state 尚未刷新
   */
  async function runAutoImport(
    mode: "vision" | "local",
    metaOverride?: DrawingMeta,
  ) {
    if (!project) return;
    const meta = metaOverride ?? floorPlan?.drawingMeta;
    if (!isDrawingMetaComplete(meta)) {
      setAutoMsg("請先完成圖面基本資料後再執行自動導入");
      setTab("plan");
      return;
    }
    if (!pageImageUrl || !floorPlan?.pageWidth || !floorPlan.pageHeight) {
      setAutoMsg("請先上傳並顯示底圖");
      return;
    }
    if (!annotation) {
      setAutoMsg("標註資料尚未就緒");
      return;
    }
    if (autoBusyRef.current) return;

    const wallHeightM = project.defaultWallHeightM;
    const width = floorPlan.pageWidth;
    const height = floorPlan.pageHeight;
    const currentAnn = annotation;

    autoBusyRef.current = true;
    setAutoBusy(true);
    setAutoMsg(
      mode === "vision"
        ? "正在以雲端 Vision 辨識平面圖…"
        : "正在執行本機啟發式底稿…",
    );

    try {
      const img = await loadHtmlImage(pageImageUrl);
      let result;
      let usedFallback = false;
      let fallbackReason = "";

      if (mode === "vision") {
        try {
          const thumb = await imageSourceToJpegDataUrl(img, width, height);
          result = await requestVisionDraft({
            imageDataUrl: thumb.dataUrl,
            drawingMeta: meta,
            imageWidth: width,
            imageHeight: height,
            wallHeightM,
          });
        } catch (e) {
          usedFallback = true;
          if (e instanceof VisionDraftError) {
            fallbackReason =
              e.code === "MISSING_API_KEY"
                ? "尚未設定 OpenAI API key（請於頁首或首頁設定），改用本機啟發式（品質較弱）。"
                : `${e.message}，改用本機啟發式（品質較弱）。`;
          } else {
            fallbackReason = "雲端 Vision 失敗，改用本機啟發式。";
          }
          setAutoMsg(`${fallbackReason}執行中…`);
          result = await runLocalAutoDraft(img, {
            wallHeightM,
            sourceWidth: width,
            sourceHeight: height,
          });
        }
      } else {
        result = await runLocalAutoDraft(img, {
          wallHeightM,
          sourceWidth: width,
          sourceHeight: height,
        });
      }

      await persistAnnotation({
        ...currentAnn,
        walls: [
          ...currentAnn.walls.filter((w) => !w.draft),
          ...result.walls,
        ],
        floors: [
          ...currentAnn.floors.filter((f) => !f.draft),
          ...result.floors,
        ],
        updatedAt: Date.now(),
      });
      setAutoMsg(
        usedFallback ? `${fallbackReason}${result.note}` : result.note,
      );
    } catch (e) {
      setAutoMsg(e instanceof Error ? e.message : "自動導入失敗");
    } finally {
      autoBusyRef.current = false;
      setAutoBusy(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white/95 px-4 py-3">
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
        <div className="basis-full sm:ml-auto sm:basis-auto">
          <ApiKeySettings variant="compact" />
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <main className="flex min-h-[50vh] min-w-0 flex-1 flex-col gap-2 p-3">
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-white p-2">
            {TOOLS.map((t) => {
              const locked = !canAnnotate && t.id !== "pan";
              return (
                <button
                  key={t.id}
                  type="button"
                  disabled={locked}
                  title={
                    locked ? "請先完成圖面基本資料" : undefined
                  }
                  className={
                    tool === t.id ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN
                  }
                  onClick={() => selectTool(t.id)}
                >
                  {t.label}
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
            <span
              className="mx-0.5 hidden h-5 w-px bg-slate-200 sm:inline-block"
              aria-hidden
            />
            <button
              type="button"
              disabled={autoBusy || !pageImageUrl || !canAnnotate}
              className={TOOLBAR_BTN_ACCENT}
              title="優先雲端 Vision；缺 key 或失敗時回退本機啟發式"
              onClick={() => void runAutoImport("vision")}
            >
              {autoBusy ? "導入中…" : "Vision 導入"}
            </button>
            <button
              type="button"
              disabled={autoBusy || !pageImageUrl || !canAnnotate}
              className={TOOLBAR_BTN}
              title="僅本機啟發式，不上傳圖面"
              onClick={() => void runAutoImport("local")}
            >
              本機啟發式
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
            <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-950">
              已上傳底圖。請先於右側填寫並確認「圖面基本資料」（紙幅、繪圖比例），確認後會自動嘗試 Vision
              導入，亦可手動標註。
            </p>
          )}
          {metaReady && floorPlan?.drawingMeta && (
            <p className="rounded border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-900">
              圖面：{describeDrawingMeta(floorPlan.drawingMeta)}
              {scaleSource === "manual" ? " · 目前以手動比例尺覆寫" : ""}
            </p>
          )}
          {autoMsg && (
            <p className="rounded border border-sky-200 bg-sky-50 px-2 py-1.5 text-xs text-sky-950">
              {autoMsg}
            </p>
          )}
          <div className="min-h-0 flex-1">
            {annotation ? (
              <AnnotationCanvas
                ref={canvasRef}
                imageUrl={pageImageUrl}
                imageWidth={floorPlan?.pageWidth ?? 800}
                imageHeight={floorPlan?.pageHeight ?? 600}
                tool={canAnnotate ? tool : "pan"}
                annotation={annotation}
                scale={floorPlan?.scale}
                wallHeightM={project.defaultWallHeightM}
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
              />
            ) : (
              <div className="flex h-full items-center justify-center rounded-md border border-dashed border-slate-300 bg-white text-sm text-slate-600">
                請先於右側上傳平面圖
              </div>
            )}
          </div>
        </main>

        <aside className="flex w-full shrink-0 flex-col border-t border-slate-200 bg-white lg:w-80 lg:border-l lg:border-t-0">
          <nav className="flex flex-wrap gap-1 border-b border-slate-200 p-2">
            {(
              [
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
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-3">
            {tab === "plan" && (
              <>
                <UploadPanel
                  projectId={projectId}
                  floorPlan={floorPlan}
                  onSaved={async (plan) => {
                    await persistFloorPlan(plan);
                    await reload();
                  }}
                />
                {floorPlan?.pageImageBlob && (
                  <DrawingMetaPanel
                    key={`${floorPlan.id}-${floorPlan.page}-${floorPlan.drawingMeta?.confirmedAt ?? "new"}`}
                    floorPlan={floorPlan}
                    onSave={async (meta) => {
                      await persistFloorPlan({
                        ...floorPlan,
                        drawingMeta: meta,
                      });
                      setAutoMsg(
                        "圖面基本資料已確認，正在嘗試雲端 Vision 導入…",
                      );
                      await runAutoImport("vision", meta);
                    }}
                  />
                )}
                <AreaSummaryPanel
                  summary={areaSummary}
                  scaleSource={scaleSource}
                  annotation={annotation}
                  draftCount={draftCount}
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
                      walls: annotation.walls.map((w) => ({
                        ...w,
                        draft: false,
                      })),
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
                      walls: annotation.walls.filter((w) => !w.draft),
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
                onChange={(next) => void persistProject(next)}
              />
            )}
            {tab === "budget" && (
              <BudgetPanel project={project} summary={areaSummary} />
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
        </aside>
      </div>
    </div>
  );
}
