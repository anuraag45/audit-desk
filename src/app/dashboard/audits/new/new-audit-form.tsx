"use client";

import { useReducer, useState } from "react";
import ScanProgress from "@/components/report/scan-progress";
import type { AuditEvent } from "@/lib/audit-runner";
import { initialScan, scanReducer } from "@/lib/report/scan";
import { BROKEN_STREAM_MESSAGE, readAuditStream, SERVER_ERROR_MESSAGE } from "@/lib/report/stream";

// Two separate requests on purpose: create the audit (fast), then run the speed test (slow).
// The first streams one JSON line per real event (NDJSON), the rows on screen follow those events.
export default function NewAuditForm() {
  const [status, setStatus] = useState("");
  const [slug, setSlug] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scan, dispatch] = useReducer(scanReducer, undefined, initialScan);
  const [started, setStarted] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setSlug(null);
    setStatus("Running audit...");
    dispatch({ type: "reset" });
    setStarted(true);
    const res = await fetch("/api/audits", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/x-ndjson" },
      body: JSON.stringify({ url: form.get("url"), businessName: form.get("businessName"), vertical: form.get("vertical") }),
    }).catch(() => null);
    if (!res?.ok || !res.body) {
      setStatus(res?.status === 429 ? "Rate limit reached. Try again later." : res?.status === 401 ? "Please sign in again." : "Could not create the audit. Check the URL and name.");
      setStarted(false);
      return setBusy(false);
    }

    const outcome = await readAuditStream(res.body, (ev) => dispatch(ev as unknown as AuditEvent));
    if (outcome.kind !== "done") {
      dispatch({ type: "abort" });
      setStatus(outcome.kind === "error" ? SERVER_ERROR_MESSAGE : BROKEN_STREAM_MESSAGE);
      return setBusy(false);
    }
    const { id, slug: newSlug } = outcome;
    setSlug(newSlug);
    setStatus("Audit saved. Speed test running (up to a minute)...");
    dispatch({ type: "speed", state: "start" });
    const speed = await fetch(`/api/audits/${id}/speed`, { method: "POST" }).catch(() => null);
    const data = speed?.ok ? ((await speed.json()) as { speedState: string; check?: { status?: "pass" | "fail" | "unknown" } }) : null;
    dispatch({ type: "speed", state: "end", status: data?.check?.status ?? null });
    setStatus(data?.speedState === "done" ? "Speed test finished." : "Speed test could not be completed (shown as could not verify in the report).");
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="mt-6 max-w-xl space-y-3">
      <label className="block">
        Website URL
        <input name="url" type="url" required maxLength={2048} placeholder="https://example-clinic.com" className="mt-1 block w-full rounded border p-2" />
      </label>
      <label className="block">
        Business name
        <input name="businessName" required maxLength={120} className="mt-1 block w-full rounded border p-2" />
      </label>
      <label className="block">
        Type
        <select name="vertical" defaultValue="dental" className="mt-1 block rounded border p-2">
          <option value="dental">Dental clinic</option>
          <option value="other">Other</option>
        </select>
      </label>
      <button disabled={busy} className="min-h-11 rounded px-4 py-2 text-white" style={{ background: "var(--accent)" }}>
        {busy ? "Working..." : "Run audit"}
      </button>
      {started && <ScanProgress scan={scan} />}
      {status && <p role="status">{status}</p>}
      {slug && (
        <p>
          <a className="underline" href={`/r/${slug}`} target="_blank" rel="noreferrer">
            Open public report
          </a>
        </p>
      )}
    </form>
  );
}
