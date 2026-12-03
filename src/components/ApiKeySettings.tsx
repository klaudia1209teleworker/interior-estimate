"use client";

import { useState } from "react";
import {
  clearStoredOpenAiApiKey,
  getStoredOpenAiApiKey,
  maskApiKey,
  setStoredOpenAiApiKey,
} from "@/lib/openai-api-key";

interface Props {
  /** compact：專案頁頂部精簡列；default：首頁完整區塊 */
  variant?: "default" | "compact";
  onChanged?: (hasKey: boolean) => void;
}

function readInitialMasked(): string | null {
  const existing = getStoredOpenAiApiKey();
  return existing ? maskApiKey(existing) : null;
}

export function ApiKeySettings({ variant = "default", onChanged }: Props) {
  const [draft, setDraft] = useState("");
  const [savedMasked, setSavedMasked] = useState<string | null>(readInitialMasked);
  const [message, setMessage] = useState<string | null>(null);
  const [showInput, setShowInput] = useState(() => !readInitialMasked());

  function save() {
    const trimmed = draft.trim();
    if (!trimmed) {
      setMessage("請先貼上 OpenAI API key");
      return;
    }
    setStoredOpenAiApiKey(trimmed);
    setSavedMasked(maskApiKey(trimmed));
    setDraft("");
    setShowInput(false);
    setMessage("已儲存於本機瀏覽器（localStorage）。不會寫入 git 或伺服器檔案。");
    onChanged?.(true);
  }

  function clear() {
    clearStoredOpenAiApiKey();
    setSavedMasked(null);
    setDraft("");
    setShowInput(true);
    setMessage("已清除本機 API key。若無 .env.local 備援，Vision 將改用本機啟發式。");
    onChanged?.(false);
  }

  if (variant === "compact") {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <span className="whitespace-nowrap">
          OpenAI key：
          {savedMasked ? (
            <span className="text-teal-700">{savedMasked}</span>
          ) : (
            <span className="text-amber-800">未設定</span>
          )}
        </span>
        {!showInput ? (
          <button
            type="button"
            className="rounded border border-slate-300 px-2 py-0.5 text-slate-700 hover:bg-slate-100"
            onClick={() => {
              setShowInput(true);
              setMessage(null);
            }}
          >
            {savedMasked ? "更換" : "設定"}
          </button>
        ) : (
          <>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="sk-…"
              className="w-44 rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-900"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button
              type="button"
              className="rounded bg-teal-800 px-2 py-0.5 text-teal-50 hover:bg-teal-700"
              onClick={save}
            >
              儲存
            </button>
            {savedMasked && (
              <button
                type="button"
                className="rounded border border-slate-300 px-2 py-0.5 text-slate-700 hover:bg-slate-100"
                onClick={() => {
                  setShowInput(false);
                  setDraft("");
                  setMessage(null);
                }}
              >
                取消
              </button>
            )}
          </>
        )}
        {savedMasked && (
          <button
            type="button"
            className="rounded border border-rose-300 px-2 py-0.5 text-rose-700 hover:bg-rose-50"
            onClick={clear}
          >
            清除
          </button>
        )}
        {message && (
          <span className="basis-full text-[11px] text-sky-800">{message}</span>
        )}
      </div>
    );
  }

  return (
    <section className="space-y-3 rounded-md border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-800">
          OpenAI API key（Vision 導入）
        </h2>
        {savedMasked ? (
          <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[10px] text-teal-700">
            已儲存 · {savedMasked}
          </span>
        ) : (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800">
            未設定
          </span>
        )}
      </div>

      <p className="text-[11px] leading-relaxed text-slate-600">
        用途：雲端 Vision 自動辨識平面圖牆／地板草稿。金鑰<strong className="font-medium text-slate-700">
          僅存本機瀏覽器
        </strong>
        （localStorage），不會寫入 git、也不會存到伺服器檔案。請勿在共用電腦留下 key；清除瀏覽資料即消失。
        未設定時可回退開發用 <code className="text-slate-500">.env.local</code>
        ；兩者皆無則改用本機啟發式（品質較弱）。
      </p>

      {(showInput || !savedMasked) && (
        <label className="block text-xs text-slate-600">
          API key
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="sk-…"
            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-sm text-slate-900"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
      )}

      <div className="flex flex-wrap gap-2">
        {(showInput || !savedMasked) && (
          <button
            type="button"
            className="rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-600"
            onClick={save}
          >
            儲存於本機
          </button>
        )}
        {savedMasked && !showInput && (
          <button
            type="button"
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-100"
            onClick={() => {
              setShowInput(true);
              setMessage(null);
            }}
          >
            更換 key
          </button>
        )}
        {savedMasked && (
          <button
            type="button"
            className="rounded-md border border-rose-300 px-3 py-1.5 text-xs text-rose-700 hover:bg-rose-50"
            onClick={clear}
          >
            清除
          </button>
        )}
        {showInput && savedMasked && (
          <button
            type="button"
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100"
            onClick={() => {
              setShowInput(false);
              setDraft("");
              setMessage(null);
            }}
          >
            取消
          </button>
        )}
      </div>

      {message && (
        <p className="text-[11px] text-sky-800">{message}</p>
      )}
    </section>
  );
}
