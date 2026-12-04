"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function ProjectError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("project page error", error);
  }, [error]);

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-[#e8edf2] px-4 text-slate-800">
      <p className="text-sm font-medium">專案頁載入失敗</p>
      <p className="max-w-md text-center text-xs text-slate-600">
        {error.message || "未知錯誤"}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded border border-teal-700 bg-teal-700 px-3 py-1.5 text-xs font-medium text-white"
          onClick={reset}
        >
          重試
        </button>
        <Link
          href="/"
          className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
        >
          回到列表
        </Link>
      </div>
    </div>
  );
}
