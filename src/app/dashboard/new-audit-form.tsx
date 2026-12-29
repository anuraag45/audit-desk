"use client";

import { useState } from "react";

// Two separate requests on purpose: create the audit (fast), then run the speed test (slow).
// The report link is shown as soon as the first one returns.
export default function NewAuditForm() {
  const [status, setStatus] = useState("");
  const [slug, setSlug] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setSlug(null);
    setStatus("Running audit...");
    const res = await fetch("/api/audits", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: form.get("url"), businessName: form.get("businessName"), vertical: form.get("vertical") }),
    }).catch(() => null);
    if (!res?.ok) {
      setStatus(res?.status === 429 ? "Rate limit reached. Try again later." : res?.status === 401 ? "Please sign in again." : "Could not create the audit. Check the URL and name.");
      return setBusy(false);
    }
    const created = (await res.json()) as { id: string; slug: string };
    setSlug(created.slug);
    setStatus("Audit saved. Speed test running (up to a minute)...");
    const speed = await fetch(`/api/audits/${created.id}/speed`, { method: "POST" }).catch(() => null);
    const data = speed?.ok ? ((await speed.json()) as { speedState: string }) : null;
    setStatus(data?.speedState === "done" ? "Speed test finished." : "Speed test could not be completed (shown as could not verify in the report).");
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="mt-6 space-y-3">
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
      <button disabled={busy} className="rounded px-4 py-2 text-white" style={{ background: "var(--accent)" }}>
        {busy ? "Working..." : "Run audit"}
      </button>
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
