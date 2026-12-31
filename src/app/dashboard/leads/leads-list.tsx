"use client";

import { useEffect, useState } from "react";
import { LEAD_STATUSES } from "@/lib/crm-constants";

type Lead = { id: string; businessName: string | null; slug: string | null; contactName: string; email: string; checkIds: string[]; status: string; notes: string; createdAt: string };

const STATUSES: readonly string[] = LEAD_STATUSES;

export default function LeadsList() {
  const [filter, setFilter] = useState("");
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/leads${filter ? `?status=${filter}` : ""}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status === 401 ? "Please sign in again." : "Could not load leads.");
        return (await r.json()) as { leads: Lead[] };
      })
      .then((d) => !cancelled && (setLeads(d.leads), setError("")))
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [filter]);

  return (
    <div className="mt-4">
      <label>
        Status{" "}
        <select
          value={filter}
          onChange={(e) => {
            setLeads(null);
            setFilter(e.target.value);
          }}
          className="rounded border p-1"
        >
          <option value="">All</option>
          {STATUSES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      {error && <p role="alert" className="mt-3">{error}</p>}
      {!error && leads === null && <p className="mt-3">Loading...</p>}
      {!error && leads?.length === 0 && <p className="mt-3">No leads yet.</p>}
      <ul className="mt-3 space-y-4">
        {leads?.map((l) => (
          <LeadRow key={l.id} lead={l} />
        ))}
      </ul>
    </div>
  );
}

function LeadRow({ lead }: { lead: Lead }) {
  const [status, setStatus] = useState(lead.status);
  const [notes, setNotes] = useState(lead.notes);
  const [msg, setMsg] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const res = await fetch(`/api/leads/${lead.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status, notes }) }).catch(() => null);
    setMsg(res?.ok ? "Saved." : "Could not save.");
  }

  async function makeDraft() {
    setBusy(true);
    setMsg("");
    const res = await fetch(`/api/leads/${lead.id}/draft`, { method: "POST" }).catch(() => null);
    const data = res ? ((await res.json().catch(() => ({}))) as { state?: string; draft?: string; error?: string }) : null;
    if (data?.state === "ok" && data.draft) setDraft(data.draft);
    else setMsg(data?.state === "not_configured" ? "Draft generation is not configured on this server." : (data?.error ?? "Could not create a draft."));
    setBusy(false);
  }

  return (
    <li className="rounded border p-3">
      <p>
        <a className="font-bold underline" href={`/dashboard/leads/${lead.id}`}>{lead.businessName || "Unknown business"}</a>, {lead.contactName} ({lead.email})
      </p>
      <p className="text-sm">
        {new Date(lead.createdAt).toLocaleString()} | asked about: {lead.checkIds.join(", ") || "nothing specific"}
        {lead.slug && (
          <>
            {" | "}
            <a className="underline" href={`/r/${lead.slug}`} target="_blank" rel="noreferrer">
              report
            </a>
          </>
        )}
      </p>
      <div className="mt-2 flex gap-2">
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded border p-1" aria-label="Lead status">
          {STATUSES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <button onClick={save} className="rounded border px-3 py-1">Save</button>
        <button onClick={makeDraft} disabled={busy} className="rounded border px-3 py-1">{busy ? "Drafting..." : "Draft outreach"}</button>
      </div>
      <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} placeholder="Notes" aria-label="Notes" className="mt-2 block w-full rounded border p-2" />
      {msg && <p role="status" className="mt-1">{msg}</p>}
      {draft !== null && <DraftBox draft={draft} setDraft={setDraft} email={lead.email} />}
    </li>
  );
}

// The draft is only text in a box. Approve copies it or opens the staff user's own mail app
// (mailto:). The browser hands it to their mail client and THEY press send. The app sends nothing.
function DraftBox({ draft, setDraft, email }: { draft: string; setDraft: (v: string) => void; email: string }) {
  const [copied, setCopied] = useState("");
  // Gemini was told to put "Subject: ..." first; split it so the mail client fills both fields.
  const m = /^\s*(?:\*\*)?subject:?(?:\*\*)?:?\s*(.+?)\r?\n+([\s\S]*)$/i.exec(draft);
  const subject = m ? m[1].replace(/\*+/g, "").trim() : "";
  const body = m ? m[2].trim() : draft;
  const mailto = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return (
    <div className="mt-3">
      <label>
        Draft (edit before use)
        <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={10} className="mt-1 block w-full rounded border p-2" />
      </label>
      <div className="mt-2 flex items-center gap-3">
        <button
          className="rounded px-3 py-1 text-white"
          style={{ background: "var(--accent)" }}
          onClick={() => navigator.clipboard.writeText(draft).then(() => setCopied("Copied to clipboard."), () => setCopied("Copy failed. Select the text and copy it by hand."))}
        >
          Approve and copy
        </button>
        <a className="underline" href={mailto}>
          Approve and open in my mail app
        </a>
        <span role="status">{copied}</span>
      </div>
      <p className="mt-1 text-sm">Nothing is sent by this app. You send the email yourself.</p>
    </div>
  );
}
