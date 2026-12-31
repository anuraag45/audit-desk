"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BTN, BTN_PRIMARY, FIELD, Field } from "@/components/settings/ui";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api-client";

export type SuppressionRow = { id: string; type: "email" | "domain"; value: string; reason: string; note: string; createdLabel: string };
const DANGER = "inline-flex min-h-11 items-center justify-center bg-fail px-4 font-semibold text-white hover:opacity-90 disabled:opacity-60";

export default function SuppressionView({ items, total }: { items: SuppressionRow[]; total: number }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<SuppressionRow | null>(null);

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    setError("");
    const res = await apiFetch<{ created: boolean }>("/api/suppression", { method: "POST", body: { type: f.get("type"), value: String(f.get("value") ?? ""), note: String(f.get("note") ?? "") } });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    form.reset();
    toast.success(res.data?.created ? "Added to the do-not-contact list." : "That entry was already on the list.");
    router.refresh();
  }
  async function remove() {
    if (!removing) return;
    setBusy(true);
    const res = await apiFetch("/api/suppression", { method: "DELETE", body: { id: removing.id } });
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    setRemoving(null);
    toast.success("Removed from the list.");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <form onSubmit={add} className="max-w-2xl space-y-3 border-2 border-ink p-3" aria-labelledby="sup-add-h">
        <h2 id="sup-add-h" className="text-lg font-extrabold">Add an entry</h2>
        <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
          <Field id="sup-type" label="Type">
            <select id="sup-type" name="type" className={FIELD} defaultValue="email">
              <option value="email">Email address</option>
              <option value="domain">Domain</option>
            </select>
          </Field>
          <Field id="sup-value" label="Address or domain" help="For example name@clinic.example or clinic.example. A domain also covers its subdomains."><input id="sup-value" name="value" required maxLength={254} className={FIELD} /></Field>
        </div>
        <Field id="sup-note" label="Note (optional)"><input id="sup-note" name="note" maxLength={300} className={FIELD} /></Field>
        {error && <p role="alert" className="text-sm font-semibold text-fail">{error}</p>}
        <button className={BTN_PRIMARY} disabled={busy}>Add to list</button>
      </form>

      {items.length === 0 ? (
        <p className="max-w-prose text-ink-soft">The list is empty. Opt-outs you record on a prospect or lead are added here.</p>
      ) : (
        <>
          <ul className="max-w-3xl divide-y divide-ink/30 border-y-2 border-ink">
            {items.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <strong className="break-all">{s.value}</strong>
                  <span className="block text-sm text-ink-soft">{s.type === "email" ? "Email address" : "Domain"}, {s.reason.replace(/_/g, " ")}, added {s.createdLabel}{s.note ? `. ${s.note}` : ""}</span>
                </span>
                <button type="button" className={BTN} onClick={() => setRemoving(s)}>Remove<span className="sr-only"> {s.value}</span></button>
              </li>
            ))}
          </ul>
          <p className="text-sm text-ink-soft">Showing {items.length} of {total}.</p>
        </>
      )}

      <Dialog open={removing !== null} onClose={() => setRemoving(null)} title="Remove from the list?" describedBy="sup-rm-text">
        <p id="sup-rm-text" className="mt-3 text-sm">Removing <strong className="break-all">{removing?.value}</strong> means drafts for this {removing?.type} are allowed again. Only do this if the person asked to be contacted. The removal is logged.</p>
        <DialogActions>
          <button type="button" className={BTN} onClick={() => setRemoving(null)}>Cancel</button>
          <button type="button" className={DANGER} disabled={busy} onClick={remove}>Remove</button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
