"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type DragEvent } from "react";
import { FIELD } from "@/components/settings/ui";
import { apiFetch } from "@/lib/client/api-client";
import { LEAD_STATUSES, statusLabel } from "@/lib/crm-constants";

type Lead = { id: string; businessName: string; contactName: string; email: string; phone: string; status: string; dealValue: number | null; currency: string; source: string; createdAt: string; followUpAt: string | null; archived: boolean };

// Table and board over the same data. The board is a set of labelled lists; every card has a "Move to"
// select, so moving a lead never needs a mouse. Dragging is an extra for pointer users.
export default function LeadsViews({ view }: { view: "table" | "board" }) {
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [archived, setArchived] = useState("active");
  const [announce, setAnnounce] = useState("");

  const load = useCallback(async () => {
    const params = new URLSearchParams({ limit: "100", archived });
    if (q.trim()) params.set("q", q.trim());
    const res = await apiFetch<{ leads: Lead[] }>(`/api/leads?${params}`);
    if (!res.ok) return setError(res.error || "Could not load leads.");
    setError("");
    setLeads(res.data?.leads ?? []);
  }, [q, archived]);

  useEffect(() => {
    const t = setTimeout(() => void load(), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  async function move(lead: Lead, status: string) {
    if (status === lead.status) return;
    const before = lead.status;
    setLeads((ls) => ls?.map((l) => (l.id === lead.id ? { ...l, status } : l)) ?? null);
    const res = await apiFetch(`/api/leads/${lead.id}`, { method: "PATCH", body: { status } });
    if (!res.ok) {
      setLeads((ls) => ls?.map((l) => (l.id === lead.id ? { ...l, status: before } : l)) ?? null);
      setAnnounce(`Could not move ${lead.businessName || lead.contactName}. ${res.error}`);
      return;
    }
    setAnnounce(`${lead.businessName || lead.contactName} moved to ${statusLabel(status)}.`);
  }

  const name = (l: Lead) => l.businessName || l.contactName || l.email || "Unnamed lead";

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block text-sm font-semibold">
          Search
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} className={`${FIELD} w-64`} />
        </label>
        <label className="block text-sm font-semibold">
          Show
          <select value={archived} onChange={(e) => setArchived(e.target.value)} className={`${FIELD} w-48`}>
            <option value="active">Active leads</option>
            <option value="archived">Archived leads</option>
            <option value="all">Active and archived</option>
          </select>
        </label>
      </div>
      <p role="status" aria-live="polite" className="sr-only">{announce}</p>
      {announce && <p className="mt-2 text-sm text-ink-soft" aria-hidden>{announce}</p>}
      {error && <p role="alert" className="mt-3 font-semibold text-fail">{error}</p>}
      {!error && leads === null && <p className="mt-3">Loading...</p>}
      {!error && leads?.length === 0 && <p className="mt-3">No leads match. Enquiries from public reports appear here, or add one yourself.</p>}

      {leads && leads.length > 0 && view === "table" && (
        <div role="region" aria-label="Leads table, scrolls sideways on small screens" tabIndex={0} className="mt-3 overflow-x-auto border-2 border-ink">
          <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
            <caption className="sr-only">Leads</caption>
            <thead className="bg-paper-2">
              <tr>
                {["Lead", "Status", "Source", "Value", "Added"].map((h) => (
                  <th key={h} scope="col" className="border-b-2 border-ink px-3 py-2">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {leads.map((l) => (
                <tr key={l.id} className="border-b border-ink/30 align-top">
                  <th scope="row" className="px-3 py-2 font-semibold">
                    <Link className="underline underline-offset-2" href={`/dashboard/leads/${l.id}`}>{name(l)}</Link>
                    {l.archived && <span className="ml-2 border border-ink px-1 text-xs">Archived</span>}
                    <span className="block text-xs font-normal text-ink-soft">{l.contactName && l.businessName ? `${l.contactName}, ` : ""}{l.email || l.phone}</span>
                  </th>
                  <td className="px-3 py-2">{statusLabel(l.status)}</td>
                  <td className="px-3 py-2">{l.source}</td>
                  <td className="px-3 py-2">{l.dealValue != null ? `${l.dealValue} ${l.currency}`.trim() : "None"}</td>
                  <td className="px-3 py-2">{new Date(l.createdAt).toLocaleDateString("en-GB")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {leads && leads.length > 0 && view === "board" && (
        <div role="region" aria-label="Lead board, scrolls sideways" tabIndex={0} className="mt-3 overflow-x-auto">
          <div className="flex gap-3 pb-2">
            {LEAD_STATUSES.map((s) => {
              const col = leads.filter((l) => l.status === s);
              return (
                <section
                  key={s}
                  aria-labelledby={`col-${s}`}
                  onDragOver={(e: DragEvent) => e.preventDefault()}
                  onDrop={(e: DragEvent) => {
                    const id = e.dataTransfer.getData("text/plain");
                    const lead = leads.find((l) => l.id === id);
                    if (lead) void move(lead, s);
                  }}
                  className="w-64 shrink-0 border-2 border-ink bg-paper-2 p-2"
                >
                  <h2 id={`col-${s}`} className="font-extrabold">
                    {statusLabel(s)} <span className="font-normal text-ink-soft">({col.length})</span>
                  </h2>
                  <ul className="mt-2 space-y-2">
                    {col.map((l) => (
                      <li key={l.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", l.id)} className="border-2 border-ink bg-paper p-2">
                        <Link className="font-semibold underline underline-offset-2" href={`/dashboard/leads/${l.id}`}>{name(l)}</Link>
                        <p className="break-all text-xs text-ink-soft">{l.email || l.phone}</p>
                        {l.dealValue != null && <p className="text-xs">{l.dealValue} {l.currency}</p>}
                        <label className="mt-2 block text-xs font-semibold">
                          Move {name(l)} to
                          <select value={l.status} onChange={(e) => void move(l, e.target.value)} className="mt-1 block min-h-11 w-full border-2 border-ink bg-paper px-1 font-normal">
                            {LEAD_STATUSES.map((o) => (
                              <option key={o} value={o}>{statusLabel(o)}</option>
                            ))}
                          </select>
                        </label>
                      </li>
                    ))}
                    {col.length === 0 && <li className="text-sm text-ink-soft">No leads</li>}
                  </ul>
                </section>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
