"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { computeAreaSummary } from "@/lib/area";
import {
  emptyAnnotation,
  getAnnotationByFloorPlan,
  getFloorPlanByProject,
  getProject,
  saveAnnotation,
  saveFloorPlan,
  saveProject,
} from "@/lib/db";
import type {
  AnnotationRecord,
  AreaSummary,
  FloorPlanRecord,
  ProjectRecord,
} from "@/lib/types";

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      project: ProjectRecord;
      floorPlan: FloorPlanRecord | null;
      annotation: AnnotationRecord | null;
    };

export function useProjectWorkspace(projectId: string) {
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [pageImageUrl, setPageImageUrl] = useState<string | null>(null);
  // 本地可編輯覆寫（在 ready 後與 persist 同步）
  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [floorPlan, setFloorPlan] = useState<FloorPlanRecord | null>(null);
  const [annotation, setAnnotation] = useState<AnnotationRecord | null>(null);
  /** 追蹤目前 object URL 對應的 blob，避免 meta-only 儲存誤 revoke */
  const pageBlobRef = useRef<Blob | undefined>(undefined);

  const applyPageUrl = useCallback((blob?: Blob) => {
    if (blob === pageBlobRef.current && blob != null) {
      // 同一份底圖：保留現有 URL，勿 revoke（否則緊接的辨識會載入失效 URL）
      return;
    }
    pageBlobRef.current = blob;
    setPageImageUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return blob ? URL.createObjectURL(blob) : null;
    });
  }, []);

  const reload = useCallback(async () => {
    try {
      const p = await getProject(projectId);
      if (!p) {
        setLoad({ status: "error", message: "找不到專案" });
        setProject(null);
        setFloorPlan(null);
        setAnnotation(null);
        applyPageUrl(undefined);
        return;
      }
      const fp = (await getFloorPlanByProject(projectId)) ?? null;
      let ann: AnnotationRecord | null = null;
      if (fp) {
        ann = (await getAnnotationByFloorPlan(fp.id)) ?? null;
        if (!ann) {
          ann = emptyAnnotation(projectId, fp.id);
          await saveAnnotation(ann);
        }
      }
      setProject(p);
      setFloorPlan(fp);
      setAnnotation(ann);
      applyPageUrl(fp?.pageImageBlob);
      setLoad({
        status: "ready",
        project: p,
        floorPlan: fp,
        annotation: ann,
      });
    } catch (e) {
      setLoad({
        status: "error",
        message: e instanceof Error ? e.message : "載入失敗",
      });
    }
  }, [applyPageUrl, projectId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const p = await getProject(projectId);
        if (cancelled) return;
        if (!p) {
          setLoad({ status: "error", message: "找不到專案" });
          return;
        }
        const fp = (await getFloorPlanByProject(projectId)) ?? null;
        if (cancelled) return;
        let ann: AnnotationRecord | null = null;
        if (fp) {
          ann = (await getAnnotationByFloorPlan(fp.id)) ?? null;
          if (!ann) {
            ann = emptyAnnotation(projectId, fp.id);
            await saveAnnotation(ann);
          }
        }
        if (cancelled) return;
        setProject(p);
        setFloorPlan(fp);
        setAnnotation(ann);
        applyPageUrl(fp?.pageImageBlob);
        setLoad({
          status: "ready",
          project: p,
          floorPlan: fp,
          annotation: ann,
        });
      } catch (e) {
        if (cancelled) return;
        setLoad({
          status: "error",
          message: e instanceof Error ? e.message : "載入失敗",
        });
      }
    })();
    return () => {
      cancelled = true;
      pageBlobRef.current = undefined;
      setPageImageUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, [applyPageUrl, projectId]);

  const persistProject = useCallback(async (next: ProjectRecord) => {
    setProject(next);
    await saveProject(next);
  }, []);

  const persistFloorPlan = useCallback(async (next: FloorPlanRecord) => {
    setFloorPlan(next);
    // 僅換底圖時重建 URL；只改 drawingMeta／對齊等不得 revoke
    applyPageUrl(next.pageImageBlob);
    await saveFloorPlan(next);
  }, [applyPageUrl]);

  const persistAnnotation = useCallback(async (next: AnnotationRecord) => {
    // 綠框空間改由「＋空間」手動繪製；不再依閉合牆自動同步寫入
    setAnnotation(next);
    await saveAnnotation(next);
  }, []);

  let areaSummary: AreaSummary | null = null;
  if (annotation && floorPlan) {
    try {
      areaSummary = computeAreaSummary(annotation, floorPlan, false);
    } catch (e) {
      // 避免面積計算拋錯導致整頁白屏；左側畫布與右側其他分頁仍可運作
      console.error("computeAreaSummary failed", e);
    }
  }

  return {
    project,
    floorPlan,
    annotation,
    pageImageUrl,
    areaSummary,
    loading: load.status === "loading",
    error: load.status === "error" ? load.message : null,
    reload,
    persistProject,
    persistFloorPlan,
    persistAnnotation,
  };
}
