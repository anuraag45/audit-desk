"use client";

import Link from "next/link";
import { useReducer, useRef, useState } from "react";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { notifySessionExpired } from "@/lib/client/api-client";
import ScanProgress from "@/components/report/scan-progress";
import type { AuditEvent } from "@/lib/audit-runner";
import { initialScan, scanReducer } from "@/lib/report/scan";
import { BROKEN_STREAM_MESSAGE, readAuditStream, SERVER_ERROR_MESSAGE } from "@/lib/report/stream";

// Two separate requests on purpose: create the audit (fast), then run the speed test (slow).
// The first streams one JSON line per real event (NDJSON), the rows on screen follow those events.
type Existing = { id: string; businessName: string; createdAt: string; status: string; slug: string };
type Values = { url: string; businessName: string; vertical: string };

export default function NewAuditForm({ defaults }: { defaults: { url: string; name: string; type: string } }) {
  const [status, setStatus] = useState("");
  const [slug, setSlug] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scan, dispatch] = useReducer(scanReducer, undefined, initialScan);
  const [started, setStarted] = useState(false);
  const [duplicate, setDuplicate] = useState<Existing | null>(null);
  const [auditId, setAuditId] = useState<string | null>(null);
  const pending = useRef<Values | null>(null);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const values = { url: String(form.get("url")), businessName: String(form.get("businessName")), vertical: String(form.get("vertical")) };
    pending.current = values;
    return run(values, false);
  }

  async function run(values: Values, allowDuplicate: boolean) {
    setBusy(true);
    setAuditId(null);
    setSlug(null);
    setStatus("Running audit...");
    dispatch({ type: "reset" });
    setStarted(true);
    const res = await fetch("/api/audits", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/x-ndjson" },
      body: JSON.stringify({ ...values, ...(allowDuplicate ? { allowDuplicate: true } : {}) }),
    }).catch(() => null);
    if (res?.status === 409) {
      const body = (await res.json().catch(() => null)) as { error?: string; existing?: Existing } | null;
      if (body?.error === "duplicate" && body.existing) {
        setDuplicate(body.existing);
        setStatus("");
        setStarted(false);
        return setBusy(false);
      }
    }
    if (res?.status === 401) notifySessionExpired();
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
    setAuditId(id);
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
        <input name="url" type="url" required maxLength={2048} defaultValue={defaults.url} placeholder="https://example-clinic.com" className="mt-1 block w-full rounded border p-2" />
      </label>
      <label className="block">
        Business name
        <input name="businessName" required maxLength={120} defaultValue={defaults.name} className="mt-1 block w-full rounded border p-2" />
      </label>
      <label className="block">
        Type
        <select name="vertical" defaultValue={defaults.type} className="mt-1 block rounded border p-2">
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
        <p className="flex flex-wrap gap-x-4">
          <a className="underline" href={`/r/${slug}`} target="_blank" rel="noreferrer">
            Open public report
          </a>
          {auditId && (
            <Link className="underline" href={`/dashboard/audits/${auditId}`}>
              Open audit details
            </Link>
          )}
          {auditId && (
            <Link className="underline" href={`/dashboard/outreach/new?auditId=${auditId}`}>
              Draft outreach
            </Link>
          )}
        </p>
      )}
      <Dialog open={duplicate !== null} onClose={() => setDuplicate(null)} title="This website was audited before" describedBy="dup-text">
        {duplicate && (
          <>
            <p id="dup-text" className="mt-2 text-sm">
              <strong>{duplicate.businessName}</strong> was audited on {new Date(duplicate.createdAt).toISOString().slice(0, 10)} (status: {duplicate.status}). Another audit keeps the earlier one in the history.
            </p>
            <p className="mt-2 text-sm">
              <a className="underline" href={`/r/${duplicate.slug}`} target="_blank" rel="noreferrer">
                View that report<span className="sr-only"> (opens in a new tab)</span>
              </a>
            </p>
            <DialogActions>
              <button type="button" onClick={() => setDuplicate(null)} className="min-h-11 border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper">
                Cancel
              </button>
              <Link href={`/dashboard/audits/${duplicate.id}`} className="inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper">
                Open existing audit
              </Link>
              <button
                type="button"
                onClick={() => {
                  setDuplicate(null);
                  if (pending.current) void run(pending.current, true);
                }}
                className="min-h-11 bg-accent px-4 font-semibold text-white hover:bg-accent-strong"
              >
                Audit anyway
              </button>
            </DialogActions>
          </>
        )}
      </Dialog>
    </form>
  );
}
