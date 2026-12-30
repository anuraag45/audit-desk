"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Mode = "homepage" | "selected" | "crawl";
type Props = { id: string; hasRun: boolean; state: string | null; remaining: number; queue: string[] };

const btn = "inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper disabled:opacity-60";
const field = "min-h-11 w-full border-2 border-ink bg-paper px-3 py-2";

// Starts a page run and keeps asking the server to continue until it reports done. If this tab is closed the
// state stays in the database and "Continue" picks it up. No background worker is involved.
export default function PagesPanel({ id, hasRun, state, remaining, queue }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("crawl");
  const [maxPages, setMaxPages] = useState(5);
  const [urls, setUrls] = useState("");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function drive() {
    // Continue until done. The server bounds each call, so this is a series of short requests.
    for (let i = 0; i < 30; i++) {
      const res = await fetch(`/api/audits/${id}/pages/run`, { method: "POST" });
      const body = (await res.json().catch(() => null)) as { done?: boolean; remaining?: number; error?: string } | null;
      router.refresh();
      if (res.status === 409 && body?.error === "locked") {
        setMessage("Another request is reading pages. Waiting for it.");
        await new Promise((r) => setTimeout(r, 4000));
        continue;
      }
      if (!res.ok) {
        setMessage(body?.error ?? `The run stopped (HTTP ${res.status}). Use Continue to try again.`);
        return;
      }
      if (body?.done) {
        setMessage("Finished.");
        return;
      }
      setMessage(`${body?.remaining ?? "More"} page(s) still waiting. Continuing.`);
    }
    setMessage("Paused after a long run. Use Continue to carry on.");
  }

  async function start() {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/audits/${id}/pages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode, ...(mode === "selected" ? { urls: urls.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) } : {}), ...(mode === "crawl" ? { maxPages } : {}), ...(hasRun ? { reset: true } : {}) }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string; rejected?: { url: string; reason: string }[] } | null;
      if (!res.ok) {
        setMessage(body?.error ?? `Could not start (HTTP ${res.status}).`);
        setBusy(false);
        return;
      }
      if (body?.rejected?.length) setMessage(`Not used: ${body.rejected.map((r) => `${r.url} (${r.reason})`).join("; ")}. Reading the rest.`);
      await drive();
    } catch {
      setMessage("The request failed. Check your connection, then use Continue.");
    }
    setBusy(false);
    router.refresh();
  }

  async function resume() {
    setBusy(true);
    setMessage("");
    try {
      await drive();
    } catch {
      setMessage("The request failed. Check your connection and use Continue again.");
    }
    setBusy(false);
  }

  const unfinished = hasRun && state !== "done";
  return (
    <div className="space-y-4">
      {unfinished && (
        <div className="border-2 border-ink p-3">
          <p className="font-semibold">This run is not finished ({remaining} page(s) waiting).</p>
          <p className="text-sm text-ink-soft">The saved progress is kept, so you can continue even after closing this page.</p>
          <button type="button" className={`${btn} mt-2`} disabled={busy} onClick={resume}>
            Continue the run
          </button>
        </div>
      )}
      <fieldset className="border-2 border-ink p-3">
        <legend className="px-1 font-semibold">{hasRun ? "Start over" : "Choose what to read"}</legend>
        <div className="space-y-2">
          {(
            [
              ["homepage", "Home page only", "One page. The standard audit already covers it."],
              ["selected", "Selected pages", "Up to 10 addresses from this site, one per line. The home page is added."],
              ["crawl", "Limited crawl", "Follows links from the home page and the sitemap. Same site only."],
            ] as const
          ).map(([v, label, hint]) => (
            <label key={v} className="flex min-h-11 items-start gap-2">
              <input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="mt-1.5 size-4" />
              <span>
                <span className="font-semibold">{label}</span>
                <span className="block text-sm text-ink-soft">{hint}</span>
              </span>
            </label>
          ))}
        </div>
        {mode === "crawl" && (
          <div className="mt-3 max-w-xs">
            <label htmlFor="maxpages" className="font-semibold">
              Pages to read (1 to 10)
            </label>
            <input id="maxpages" type="number" min={1} max={10} value={maxPages} onChange={(e) => setMaxPages(Math.min(10, Math.max(1, Number(e.target.value) || 1)))} className={field} />
          </div>
        )}
        {mode === "selected" && (
          <div className="mt-3">
            <label htmlFor="urls" className="font-semibold">
              Page addresses, one per line
            </label>
            <textarea id="urls" rows={5} value={urls} onChange={(e) => setUrls(e.target.value)} className={field} placeholder="https://example.com/services" />
            {queue.length > 0 && (
              <button type="button" className="mt-1 min-h-11 underline underline-offset-2" onClick={() => setUrls(queue.slice(0, 10).join("\n"))}>
                Fill in the links found so far
              </button>
            )}
          </div>
        )}
        {hasRun && (
          <label className="mt-3 flex min-h-11 items-start gap-2">
            <input type="checkbox" checked={confirmReplace} onChange={(e) => setConfirmReplace(e.target.checked)} className="mt-1.5 size-4" />
            <span className="text-sm">I understand this replaces the page results saved for this audit. The audit itself is not changed.</span>
          </label>
        )}
        <button type="button" className={`${btn} mt-3`} disabled={busy || (hasRun && !confirmReplace)} onClick={start}>
          {hasRun ? "Start over" : "Start"}
        </button>
      </fieldset>
      <p role="status" className="text-sm">
        {busy && !message ? "Working. Each step reads a few pages and takes up to a minute." : message}
      </p>
    </div>
  );
}
