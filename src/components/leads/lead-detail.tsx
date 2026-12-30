"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BTN, BTN_PRIMARY, FIELD, Field } from "@/components/settings/ui";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { useUnsavedChanges } from "@/components/ui/use-unsaved-changes";
import { apiFetch } from "@/lib/client/api-client";
import { LEAD_STATUSES, statusLabel } from "@/lib/crm-constants";

const DANGER = "inline-flex min-h-11 items-center justify-center bg-fail px-4 font-semibold text-white hover:opacity-90 disabled:opacity-60";

export type LeadView = {
  id: string; source: string; businessName: string; contactName: string; email: string; phone: string; whatsapp: string; status: string; notes: string;
  dealValue: number | null; currency: string; owner: string; archived: boolean; mergedIntoId: string | null;
};

// Status change (with an optional note that goes into the history), contact and deal fields, archive, delete and merge.
export default function LeadDetail({ lead }: { lead: LeadView }) {
  const router = useRouter();
  const toast = useToast();
  const enquiry = lead.source === "enquiry";
  const initial = { businessName: lead.businessName, contactName: lead.contactName, email: lead.email, phone: lead.phone, whatsapp: lead.whatsapp, owner: lead.owner, dealValue: lead.dealValue != null ? String(lead.dealValue) : "", currency: lead.currency, notes: lead.notes };
  const [v, setV] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [status, setStatus] = useState(lead.status);
  const [statusNote, setStatusNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dlg, setDlg] = useState<"archive" | "delete" | "merge" | null>(null);
  const dirty = JSON.stringify(v) !== JSON.stringify(saved);
  useUnsavedChanges(dirty);
  const set = (k: keyof typeof initial) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));
  const close = () => {
    setDlg(null);
    setError("");
  };

  async function patch(body: object, ok: string): Promise<boolean> {
    setBusy(true);
    setError("");
    const res = await apiFetch(`/api/leads/${lead.id}`, { method: "PATCH", body });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return false;
    }
    toast.success(ok);
    router.refresh();
    return true;
  }

  async function saveFields(e: FormEvent) {
    e.preventDefault();
    const ok = await patch(
      {
        businessName: v.businessName,
        ...(enquiry ? {} : { contactName: v.contactName, email: v.email }),
        phone: v.phone,
        whatsapp: v.whatsapp,
        owner: v.owner,
        notes: v.notes,
        dealValue: v.dealValue.trim() === "" ? null : Number(v.dealValue),
        currency: v.currency,
      },
      "Lead saved.",
    );
    if (ok) setSaved(v);
  }

  async function changeStatus(e: FormEvent) {
    e.preventDefault();
    if (await patch({ status, ...(statusNote.trim() ? { statusNote: statusNote.trim() } : {}) }, `Status changed to ${statusLabel(status)}.`)) setStatusNote("");
  }

  async function archive(next: boolean) {
    if (await patch({ archived: next }, next ? "Archived. Nothing was deleted." : "Restored.")) close();
  }

  async function remove(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const confirmName = String(new FormData(e.currentTarget).get("confirmName") ?? "");
    setBusy(true);
    const res = await apiFetch(`/api/leads/${lead.id}`, { method: "DELETE", body: { confirmName } });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast.success("Lead deleted permanently.");
    router.push("/dashboard/leads");
  }

  const label = lead.businessName || lead.contactName || "this lead";
  return (
    <div className="space-y-8">
      <form onSubmit={changeStatus} className="max-w-2xl space-y-3 border-2 border-ink p-3">
        <h2 className="text-lg font-extrabold">Status</h2>
        <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
          <Field id="ld-status" label="Status">
            <select id="ld-status" value={status} onChange={(e) => setStatus(e.target.value)} className={FIELD}>
              {/* A stored value outside the known set is kept visible instead of being dropped. */}
              {!(LEAD_STATUSES as readonly string[]).includes(lead.status) && <option value={lead.status}>{lead.status}</option>}
              {LEAD_STATUSES.map((s) => (
                <option key={s} value={s}>{statusLabel(s)}</option>
              ))}
            </select>
          </Field>
          <Field id="ld-note" label="Note for the history (optional)">
            <input id="ld-note" value={statusNote} onChange={(e) => setStatusNote(e.target.value)} maxLength={300} className={FIELD} />
          </Field>
        </div>
        <button disabled={busy || status === lead.status} className={BTN_PRIMARY}>Update status</button>
      </form>

      <form onSubmit={saveFields} className="max-w-3xl space-y-4">
        <h2 className="text-lg font-extrabold">Details</h2>
        {enquiry && <p className="text-sm text-ink-soft">The name and email of an enquiry are what the visitor submitted and cannot be edited.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="ld-biz" label="Business name"><input id="ld-biz" value={v.businessName} onChange={set("businessName")} maxLength={120} className={FIELD} /></Field>
          <Field id="ld-contact" label="Contact name"><input id="ld-contact" value={v.contactName} onChange={set("contactName")} readOnly={enquiry} maxLength={120} className={FIELD} /></Field>
          <Field id="ld-email" label="Email"><input id="ld-email" type="email" value={v.email} onChange={set("email")} readOnly={enquiry} maxLength={254} className={FIELD} /></Field>
          <Field id="ld-phone" label="Phone"><input id="ld-phone" type="tel" value={v.phone} onChange={set("phone")} maxLength={40} className={FIELD} /></Field>
          <Field id="ld-wa" label="WhatsApp"><input id="ld-wa" type="tel" value={v.whatsapp} onChange={set("whatsapp")} maxLength={40} className={FIELD} /></Field>
          <Field id="ld-owner" label="Owner"><input id="ld-owner" value={v.owner} onChange={set("owner")} maxLength={80} className={FIELD} /></Field>
          <Field id="ld-value" label="Deal value"><input id="ld-value" type="number" min={0} step="any" value={v.dealValue} onChange={set("dealValue")} className={FIELD} /></Field>
          <Field id="ld-cur" label="Currency"><input id="ld-cur" maxLength={3} placeholder="USD" value={v.currency} onChange={set("currency")} className={`${FIELD} uppercase`} /></Field>
        </div>
        <Field id="ld-notes" label="Notes"><textarea id="ld-notes" rows={4} maxLength={2000} value={v.notes} onChange={set("notes")} className="mt-1 block w-full border-2 border-ink bg-paper p-2" /></Field>
        {error && !dlg && <p role="alert" className="text-sm font-semibold text-fail">{error}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button disabled={busy || !dirty} className={BTN_PRIMARY}>{busy ? "Saving..." : "Save changes"}</button>
          <p className="text-sm text-ink-soft">{dirty ? "Unsaved changes." : "Saved."}</p>
        </div>
      </form>

      <div className="flex flex-wrap gap-2">
        {!lead.archived && !lead.mergedIntoId && <button type="button" className={BTN} onClick={() => setDlg("merge")}>Merge with another lead</button>}
        {lead.archived ? (
          <>
            {!lead.mergedIntoId && <button type="button" className={BTN} disabled={busy} onClick={() => archive(false)}>Restore</button>}
            <button type="button" className={`${BTN} !border-fail text-fail hover:!bg-fail hover:text-white`} onClick={() => setDlg("delete")}>Delete permanently</button>
          </>
        ) : (
          <button type="button" className={BTN} onClick={() => setDlg("archive")}>Archive</button>
        )}
      </div>

      <Dialog open={dlg === "archive"} onClose={close} title="Archive lead?" describedBy="la-text">
        <p id="la-text" className="mt-3 text-sm">Archiving <strong>{label}</strong> removes it from the pipeline counts and the default lists. Its history is kept and you can restore it.</p>
        {error && <p role="alert" className="mt-2 text-sm font-semibold text-fail">{error}</p>}
        <DialogActions>
          <button type="button" className={BTN} onClick={close}>Cancel</button>
          <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => archive(true)}>{busy ? "Archiving..." : "Archive"}</button>
        </DialogActions>
      </Dialog>

      <Dialog open={dlg === "delete"} onClose={close} title="Delete permanently?" describedBy="ldel-text">
        <form onSubmit={remove} className="mt-3 space-y-3">
          <p id="ldel-text" className="text-sm">This permanently removes <strong>{label}</strong>. It cannot be undone, and it is refused while communications or follow-ups remain.</p>
          <label className="block text-sm font-semibold">
            Type the name to confirm ({label})
            <input name="confirmName" required autoComplete="off" className="mt-1 block min-h-11 w-full border-2 border-ink bg-paper px-2 font-normal" />
          </label>
          {error && <p role="alert" className="text-sm font-semibold text-fail">{error}</p>}
          <DialogActions>
            <button type="button" className={BTN} onClick={close}>Cancel</button>
            <button disabled={busy} className={DANGER}>{busy ? "Deleting..." : "Delete permanently"}</button>
          </DialogActions>
        </form>
      </Dialog>

      <MergeDialog open={dlg === "merge"} onClose={close} targetId={lead.id} targetLabel={label} />
    </div>
  );
}

type Preview = { needsValueChoice: boolean; fields: { field: string; target: unknown; source: unknown; result: unknown }[]; moves: { communications: number; followUps: number; audits: number } };

// Merge: pick the lead to fold into this one, read the field-by-field preview, then confirm. The source is
// archived and linked, never deleted.
function MergeDialog({ open, onClose, targetId, targetLabel }: { open: boolean; onClose: () => void; targetId: string; targetLabel: string }) {
  const router = useRouter();
  const toast = useToast();
  const [options, setOptions] = useState<{ id: string; label: string }[] | null>(null);
  const [sourceId, setSourceId] = useState("");
  const [keep, setKeep] = useState<"" | "target" | "source">("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadOptions() {
    if (options) return;
    const res = await apiFetch<{ leads: { id: string; businessName: string; contactName: string; email: string }[] }>("/api/leads?limit=100");
    setOptions((res.data?.leads ?? []).filter((l) => l.id !== targetId).map((l) => ({ id: l.id, label: `${l.businessName || l.contactName || "Unnamed"} (${l.email || "no email"})` })));
  }
  const reset = () => {
    setPreview(null);
    setError("");
    setSourceId("");
    setKeep("");
    onClose();
  };

  async function run(commit: boolean) {
    setBusy(true);
    setError("");
    const res = await apiFetch<Preview>(`/api/leads/merge${commit ? "" : "?preview=1"}`, { method: "POST", body: { targetId, sourceId, ...(keep ? { keepValueFrom: keep } : {}) } });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    if (!commit) return setPreview(res.data);
    toast.success("Leads merged. The other lead is archived and linked.");
    reset();
    router.refresh();
  }

  return (
    <Dialog open={open} onClose={reset} title="Merge leads">
      <div className="mt-3 space-y-3" onFocusCapture={loadOptions}>
        <p className="text-sm">Choose the lead to merge into <strong>{targetLabel}</strong>. Its communications, follow-ups and audits move here, and it is archived with a link back. Nothing is deleted.</p>
        <label className="block text-sm font-semibold">
          Lead to merge in
          <select value={sourceId} onChange={(e) => { setSourceId(e.target.value); setPreview(null); }} onFocus={loadOptions} className={FIELD}>
            <option value="">Choose a lead</option>
            {options?.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </label>
        {error && <p role="alert" className="text-sm font-semibold text-fail">{error}</p>}
        {preview && (
          <div>
            <div role="region" aria-label="Merge preview" tabIndex={0} className="overflow-x-auto border-2 border-ink">
              <table className="w-full min-w-[28rem] text-left text-sm">
                <caption className="sr-only">Field by field result of the merge</caption>
                <thead><tr><th scope="col" className="px-2 py-1">Field</th><th scope="col" className="px-2 py-1">This lead</th><th scope="col" className="px-2 py-1">Other lead</th><th scope="col" className="px-2 py-1">Result</th></tr></thead>
                <tbody>
                  {preview.fields.map((f) => (
                    <tr key={f.field} className="border-t border-ink/30"><th scope="row" className="px-2 py-1">{f.field}</th><td className="px-2 py-1">{String(f.target || "-")}</td><td className="px-2 py-1">{String(f.source || "-")}</td><td className="px-2 py-1 font-semibold">{String(f.result || "-")}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            {preview.needsValueChoice && (
              <label className="mt-2 block text-sm font-semibold">
                The deal values are in different currencies. Keep the deal value from
                <select value={keep} onChange={(e) => setKeep(e.target.value as "target" | "source")} className={FIELD}>
                  <option value="">Choose</option>
                  <option value="target">This lead</option>
                  <option value="source">The other lead</option>
                </select>
              </label>
            )}
            <p className="mt-2 text-sm">Moves {preview.moves.communications} communication(s), {preview.moves.followUps} follow-up(s) and {preview.moves.audits} audit link(s). The other lead&apos;s notes are appended here under a dated heading.</p>
          </div>
        )}
        <DialogActions>
          <button type="button" className={BTN} onClick={reset}>Cancel</button>
          {!preview ? (
            <button type="button" className={BTN_PRIMARY} disabled={busy || !sourceId} onClick={() => run(false)}>{busy ? "Checking..." : "Preview merge"}</button>
          ) : (
            <button type="button" className={BTN_PRIMARY} disabled={busy || (preview.needsValueChoice && !keep)} onClick={() => run(true)}>{busy ? "Merging..." : "Merge leads"}</button>
          )}
        </DialogActions>
      </div>
    </Dialog>
  );
}
