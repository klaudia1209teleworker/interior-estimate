/**
 * 使用者自備 OpenAI API key：僅存瀏覽器 localStorage，不上 git／不上伺服器磁碟。
 * Vision 優先使用此 key；無則由本機 API 回退 .env.local（代開發用）。
 */

const STORAGE_KEY = "interior-estimate:openai-api-key";

export function getStoredOpenAiApiKey(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const trimmed = raw?.trim() ?? "";
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

export function setStoredOpenAiApiKey(key: string): void {
  if (typeof window === "undefined") return;
  const trimmed = key.trim();
  if (!trimmed) {
    clearStoredOpenAiApiKey();
    return;
  }
  window.localStorage.setItem(STORAGE_KEY, trimmed);
}

export function clearStoredOpenAiApiKey(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_KEY);
}

/** 僅顯示前後各幾個字，供 UI 狀態提示（勿整段回顯） */
export function maskApiKey(key: string): string {
  const t = key.trim();
  if (t.length <= 8) return "••••••••";
  return `${t.slice(0, 4)}…${t.slice(-4)}`;
}

export function hasStoredOpenAiApiKey(): boolean {
  return Boolean(getStoredOpenAiApiKey());
}
