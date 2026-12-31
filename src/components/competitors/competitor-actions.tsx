"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const btn = "inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper disabled:opacity-60";
const field = "min-h-11 w-full border-2 border-ink bg-paper px-3 py-2";

export function AddCompetitor({ auditId, remaining }: { auditId: string; remaining: number }) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  if (remaining <= 0) return <p className="font-semibold">The limit of 3 competitors is reached. Remove one to add another.</p>;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/audits/${auditId}/competitors`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: url.trim(), businessName: name.trim() }) });
      const body = (await res.json().catch(() => null)) as { error?: string; issues?: string[] } | null;
      if (!res.ok) setMessage(body?.issues?.length ? `${body.error}: ${body.issues.join(", ")}` : (body?.error ?? `Could not add the competitor (HTTP ${res.status}).`));
      else {
        setUrl("");
        setName("");
        setMessage("Added. Run its PageSpeed and extended checks below to fill in the table.");
        router.refresh();
      }
    } catch {
      setMessage("The request failed. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={add} className="space-y-3 border-2 border-ink p-3">
      <p className="text-sm text-ink-soft">
        Type the website of a business you want to compare with. {remaining} more allowed. It is audited like any site: its public home page, robots.txt and sitemap are read, nothing is submitted.
      </p>
      <div>
        <label htmlFor="comp-name" className="font-semibold">
          Business name
        </label>
        <input id="comp-name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={field} autoComplete="off" />
      </div>
      <div>
        <label htmlFor="comp-url" className="font-semibold">
          Website address
        </label>
        <input id="comp-url" required type="url" inputMode="url" placeholder="https://example.com" value={url} onChange={(e) => setUrl(e.target.value)} className={field} autoComplete="off" />
      </div>
      <button type="submit" className={btn} disabled={busy}>
        {busy ? "Auditing..." : "Add competitor"}
      </button>
      <p role="status" className="text-sm">
        {message}
      </p>
    </form>
  );
}

export function CompetitorRow({ id, parentId, name, hasExtended, hasMobileMetrics, speedState }: { id: string; parentId: string; name: string; hasExtended: boolean; hasMobileMetrics: boolean; speedState: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");

  async function call(label: string, path: string, body?: object) {
    setBusy(label);
    setMessage("");
    try {
      const res = await fetch(path, { method: path.endsWith(`/${id}`) ? "DELETE" : "POST", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const b = (await res.json().catch(() => null)) as { error?: string } | null;
      setMessage(res.ok ? "Done." : (b?.error ?? `Failed (HTTP ${res.status}).`));
      router.refresh();
    } catch {
      setMessage("The request failed. Check your connection and try again.");
    }
    setBusy("");
  }

  return (
    <li className="py-3">
      <p className="font-semibold">{name}</p>
      <div className="mt-1 flex flex-wrap gap-2">
        <button type="button" className={btn} disabled={!!busy || speedState === "done"} onClick={() => call("speed", `/api/audits/${id}/speed`)}>
          {speedState === "done" ? "PageSpeed done" : "Run PageSpeed (mobile)"}
        </button>
        <button type="button" className={btn} disabled={!!busy} onClick={() => call("lh", `/api/audits/${id}/lighthouse`, { strategy: "mobile" })}>
          {hasMobileMetrics ? "Re-run mobile with accessibility" : "Run mobile PageSpeed with accessibility"}
        </button>
        <button type="button" className={btn} disabled={!!busy} onClick={() => call("ext", `/api/audits/${id}/extended`)}>
          {hasExtended ? "Re-run extended checks" : "Run extended checks"}
        </button>
        <a className={btn} href={`/dashboard/audits/${id}`}>
          Open audit
        </a>
        <button type="button" className={btn} disabled={!!busy} onClick={() => call("rm", `/api/audits/${parentId}/competitors/${id}`)}>
          Remove from table
        </button>
      </div>
      <p role="status" className="mt-1 text-sm">
        {busy ? "Working. This can take up to a minute." : message}
      </p>
    </li>
  );
}
