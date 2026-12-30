// Browser-side fetch helper for private API routes. A 401 means the session ended: tell the shell, which
// shows the session-expired dialog (unsaved form text stays in memory because nothing navigates away).
export const SESSION_EXPIRED_EVENT = "ad:session-expired";

export const notifySessionExpired = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
};

export type ApiResult<T> = { ok: boolean; status: number; data: T | null; error: string };

const MESSAGES: Record<number, string> = {
  400: "Some of the information is not valid.",
  401: "Your session has ended. Sign in again to continue.",
  403: "The request was refused. Reload the page and try again.",
  404: "That item no longer exists.",
  409: "That action is not allowed right now.",
  429: "Too many requests. Wait a moment and try again.",
};

export async function apiFetch<T = unknown>(url: string, init: { method?: string; body?: unknown } = {}): Promise<ApiResult<T>> {
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: init.body === undefined ? undefined : { "content-type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  }).catch(() => null);
  if (!res) return { ok: false, status: 0, data: null, error: "Could not reach the server. Check your connection and try again." };
  if (res.status === 401) notifySessionExpired();
  const data = res.status === 204 ? null : ((await res.json().catch(() => null)) as T | null);
  const serverError = (data as { error?: unknown } | null)?.error;
  const error = res.ok ? "" : typeof serverError === "string" && !["Invalid input", "Invalid id", "duplicate"].includes(serverError) ? serverError : (MESSAGES[res.status] ?? "Something went wrong. Try again.");
  return { ok: res.ok, status: res.status, data, error };
}
