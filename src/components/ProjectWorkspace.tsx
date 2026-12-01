"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AnnotationCanvas } from "@/components/AnnotationCanvas";
import { AreaSummaryPanel } from "@/components/AreaSummaryPanel";
import { UploadPanel } from "@/components/UploadPanel";
import {
  BudgetPanel,
  ConstructionPanel,
  GanttPanel,
  PaymentPanel,
} from "@/components/WorkBudgetPanels";
import { useProjectWorkspace } from "@/hooks/useProjectWorkspace";
import { runLocalAutoDraft } from "@/lib/auto-draft";
import { loadHtmlImage } from "@/lib/pdf";
import type { EditorTool } from "@/lib/types";

const TOOLS: { id: EditorTool; label: string }[] = [
  { id: "pan", label: "平移" },
  { id: "scale", label: "比例尺" },
  { id: "exteriorWall", label: "外牆" },
  { id: "interiorWall", label: "內牆" },
  { id: "floor", label: "地板" },
];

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

  const draftCount = useMemo(() => {
    if (!annotation) return 0;
    return (
      annotation.walls.filter((w) => w.draft).length +
      annotation.floors.filter((f) => f.draft).length
    );
  }, [annotation]);

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center text-slate-400">
        載入中…
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-slate-300">
        <p>{error ?? "找不到專案"}</p>
        <Link href="/" className="text-teal-400 underline">
          回到列表
        </Link>
      </div>
    );
  }

  async function runAutoDraft() {
    if (!project) return;
    if (!pageImageUrl || !floorPlan?.pageWidth || !floorPlan.pageHeight) {
      setAutoMsg("請先上傳並顯示底圖");
      return;
    }
    if (!annotation) {
      setAutoMsg("標註資料尚未就緒");
      return;
    }
    const wallHeightM = project.defaultWallHeightM;
    const width = floorPlan.pageWidth;
    const height = floorPlan.pageHeight;
    const currentAnn = annotation;
    setAutoBusy(true);
    setAutoMsg(null);
    try {
      const img = await loadHtmlImage(pageImageUrl);
      const result = await runLocalAutoDraft(img, {
        wallHeightM,
        sourceWidth: width,
        sourceHeight: height,
      });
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
      setAutoMsg(result.note);
    } catch (e) {
      setAutoMsg(e instanceof Error ? e.message : "自動底稿失敗");
    } finally {
      setAutoBusy(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-800 bg-slate-950/80 px-4 py-3">
        <Link href="/" className="text-sm text-slate-400 hover:text-teal-300">
          ← 專案列表
        </Link>
        <input
          className="min-w-[12rem] flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-base font-semibold text-slate-50"
          value={project.name}
          onChange={(e) =>
            void persistProject({ ...project, name: e.target.value })
          }
        />
        <input
          className="w-40 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm text-slate-200"
          placeholder="客戶"
          value={project.clientName}
          onChange={(e) =>
            void persistProject({ ...project, clientName: e.target.value })
          }
        />
        <label className="flex items-center gap-1 text-xs text-slate-400">
          牆高 m
          <input
            type="number"
            step="0.1"
            className="w-16 rounded border border-slate-700 bg-slate-900 px-1 py-1 text-slate-100"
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

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <main className="flex min-h-[50vh] min-w-0 flex-1 flex-col gap-2 p-3">
          <div className="flex flex-wrap items-center gap-2">
            {TOOLS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`rounded px-2.5 py-1.5 text-xs font-medium ${
                  tool === t.id
                    ? "bg-teal-700 text-white"
                    : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
                onClick={() => setTool(t.id)}
              >
                {t.label}
              </button>
            ))}
            <button
              type="button"
              disabled={autoBusy || !pageImageUrl}
              className="rounded border border-sky-700/70 bg-sky-950/50 px-2.5 py-1.5 text-xs text-sky-100 hover:bg-sky-900/60 disabled:opacity-40"
              onClick={() => void runAutoDraft()}
            >
              {autoBusy ? "自動底稿…" : "本機自動底稿"}
            </button>
            <button
              type="button"
              className="rounded border border-slate-600 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              onClick={() => void reload()}
            >
              重新載入
            </button>
          </div>
          {autoMsg && (
            <p className="text-xs text-sky-200/90">{autoMsg}</p>
          )}
          <div className="min-h-0 flex-1">
            {annotation ? (
              <AnnotationCanvas
                imageUrl={pageImageUrl}
                imageWidth={floorPlan?.pageWidth ?? 800}
                imageHeight={floorPlan?.pageHeight ?? 600}
                tool={tool}
                annotation={annotation}
                scale={floorPlan?.scale}
                wallHeightM={project.defaultWallHeightM}
                onAnnotationChange={(next) => void persistAnnotation(next)}
                onScaleChange={(scale) => {
                  if (!floorPlan) return;
                  void persistFloorPlan({ ...floorPlan, scale });
                }}
              />
            ) : (
              <div className="flex h-full items-center justify-center rounded-md border border-dashed border-slate-700 text-sm text-slate-500">
                請先於右側上傳平面圖
              </div>
            )}
          </div>
        </main>

        <aside className="flex w-full shrink-0 flex-col border-t border-slate-800 bg-slate-950 lg:w-80 lg:border-l lg:border-t-0">
          <nav className="flex flex-wrap gap-1 border-b border-slate-800 p-2">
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
                    ? "bg-slate-100 text-slate-900"
                    : "text-slate-400 hover:bg-slate-800"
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
                <AreaSummaryPanel
                  summary={areaSummary}
                  hasScale={Boolean(floorPlan?.scale)}
                  annotation={annotation}
                  draftCount={draftCount}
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
              <BudgetPanel
                project={project}
                summary={areaSummary}
                onChange={(next) => void persistProject(next)}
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
                summary={areaSummary}
                onChange={(next) => void persistProject(next)}
              />
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
