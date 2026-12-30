"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/client/api-client";
import { BTN } from "./ui";

export default function HealthTest({ provider, configured, name }: { provider: "pagespeed" | "gemini"; configured: boolean; name: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  async function run() {
    setBusy(true);
    setResult(null);
    const res = await apiFetch<{ ok: boolean; message: string }>("/api/settings/health/test", { method: "POST", body: { provider } });
    setBusy(false);
    setResult(res.ok && res.data ? { ok: res.data.ok, text: res.data.message } : { ok: false, text: res.error });
  }
  return (
    <div className="mt-3">
      <button type="button" onClick={run} disabled={busy || !configured} className={BTN}>
        {busy ? "Testing..." : `Test ${name} connection`}
      </button>
      <p className="mt-1 text-sm text-ink-soft">{configured ? "Makes one real request and uses your free quota. Limited to 3 per hour." : "Add the key to the server environment to enable this test."}</p>
      <p role="status" className={`mt-1 text-sm font-semibold ${result ? (result.ok ? "text-pass" : "text-fail") : ""}`}>
        {result?.text}
      </p>
    </div>
  );
}
