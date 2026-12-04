"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createProject, deleteProject, listProjects } from "@/lib/db";
import type { ProjectRecord } from "@/lib/types";

export function ProjectList() {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectRecord[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    listProjects()
      .then((rows) => {
        if (!cancelled) setProjects(rows);
      })
      .catch(() => {
        if (!cancelled) setProjects([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function refresh() {
    try {
      const rows = await listProjects();
      setProjects(rows);
    } catch {
      setProjects([]);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10">
      <header className="space-y-2 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-teal-800">
          Interior Estimate
        </p>
        <h1 className="font-[family-name:var(--font-display)] text-3xl font-semibold tracking-tight text-slate-900">
          室內估價工期
        </h1>
        <p className="max-w-xl text-sm leading-relaxed text-slate-700">
          本機上傳平面圖、圖面辨識與人工標註面積，再串施工單價、預算、收款與單一專案甘特。資料存於瀏覽器
          IndexedDB；不上傳雲端辨識。
        </p>
      </header>

      <div className="flex items-center gap-3">
        <button
          type="button"
          className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600"
          onClick={async () => {
            const name = window.prompt("專案名稱", "新專案");
            if (name == null) return;
            const p = await createProject({ name });
            router.push(`/project/${p.id}`);
          }}
        >
          新建專案
        </button>
        <button
          type="button"
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100"
          onClick={() => void refresh()}
        >
          重新整理
        </button>
      </div>

      {projects == null ? (
        <p className="text-sm font-medium text-slate-700">載入中…</p>
      ) : projects.length === 0 ? (
        <p className="rounded-md border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-700">
          尚無專案。建立後即可上傳平面圖開始標註。
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 overflow-hidden rounded-md border border-slate-200 bg-white shadow-sm">
          {projects.map((p) => (
            <li
              key={p.id}
              className="flex items-center justify-between gap-3 bg-white px-4 py-3 hover:bg-slate-50"
            >
              <Link href={`/project/${p.id}`} className="min-w-0 flex-1">
                <div className="truncate font-medium text-slate-900">
                  {p.name}
                </div>
                <div className="truncate text-xs text-slate-600">
                  {p.clientName || "未填客戶"} · 開工 {p.startDate}
                </div>
              </Link>
              <button
                type="button"
                className="shrink-0 text-xs font-medium text-rose-700 hover:underline"
                onClick={async () => {
                  if (!window.confirm(`刪除「${p.name}」？`)) return;
                  await deleteProject(p.id);
                  await refresh();
                }}
              >
                刪除
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
