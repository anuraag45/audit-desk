"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

type Toast = { id: number; kind: "success" | "error" | "info"; message: string };
type ToastApi = { success: (message: string) => void; error: (message: string) => void; info: (message: string) => void };

const Ctx = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const api = useContext(Ctx);
  if (!api) throw new Error("useToast must be used inside <ToastProvider>");
  return api;
}

// Messages are announced politely in one live region. Success closes itself after 5 s; errors stay until dismissed.
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (kind: Toast["kind"], message: string) => {
      const id = next.current++;
      setToasts((t) => [...t.slice(-3), { id, kind, message }]);
      if (kind !== "error") setTimeout(() => dismiss(id), kind === "info" ? 8000 : 5000);
    },
    [dismiss],
  );
  const api = useMemo<ToastApi>(() => ({ success: (m) => push("success", m), info: (m) => push("info", m), error: (m) => push("error", m) }), [push]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <div aria-live="polite" aria-atomic="false" className="pointer-events-none fixed inset-x-3 bottom-3 z-50 flex flex-col items-end gap-2 sm:left-auto sm:w-96">
        {toasts.map((t) => (
          <div key={t.id} className={`pointer-events-auto flex w-full items-start gap-3 border-2 bg-paper p-3 text-sm text-ink ${t.kind === "error" ? "border-fail" : t.kind === "info" ? "border-ink" : "border-pass"}`}>
            <p className="flex-1">
              <span className="font-semibold">{t.kind === "error" ? "Error: " : t.kind === "info" ? "Working: " : "Done: "}</span>
              {t.message}
            </p>
            <button type="button" onClick={() => dismiss(t.id)} className="flex min-h-11 min-w-11 items-center justify-center text-ink hover:bg-paper-2" aria-label="Dismiss message">
              <span aria-hidden>&times;</span>
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
