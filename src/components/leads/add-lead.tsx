"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BTN, BTN_PRIMARY, FIELD } from "@/components/settings/ui";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api-client";

// Manual lead: someone the owner met or was referred to. Enquiries from public reports arrive by themselves.
export default function AddLead() {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    const value = text("dealValue");
    setBusy(true);
    setError("");
    const res = await apiFetch<{ id: string; issues?: string[] }>("/api/leads", {
      method: "POST",
      body: {
        businessName: text("businessName"),
        contactName: text("contactName"),
        email: text("email"),
        phone: text("phone"),
        whatsapp: text("whatsapp"),
        notes: text("notes"),
        currency: text("currency"),
        ...(value ? { dealValue: Number(value) } : {}),
      },
    });
    setBusy(false);
    if (!res.ok) return setError(res.status === 400 ? (res.data?.issues?.join(" ") ?? "Check the fields and try again.") : res.error);
    setOpen(false);
    toast.success("Lead added.");
    router.push(`/dashboard/leads/${res.data?.id}`);
  }

  return (
    <>
      <button type="button" className={BTN_PRIMARY} onClick={() => setOpen(true)}>
        Add lead
      </button>
      <Dialog open={open} onClose={() => { setOpen(false); setError(""); }} title="Add lead">
        <form onSubmit={submit} className="mt-3 space-y-3">
          <p className="text-sm text-ink-soft">Enter a business or contact name, and at least one of email, phone or WhatsApp.</p>
          <label className="block text-sm font-semibold">Business name<input name="businessName" maxLength={120} className={FIELD} /></label>
          <label className="block text-sm font-semibold">Contact name<input name="contactName" maxLength={120} className={FIELD} /></label>
          <label className="block text-sm font-semibold">Email<input name="email" type="email" maxLength={254} className={FIELD} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-sm font-semibold">Phone<input name="phone" type="tel" maxLength={40} className={FIELD} /></label>
            <label className="block text-sm font-semibold">WhatsApp<input name="whatsapp" type="tel" maxLength={40} className={FIELD} /></label>
          </div>
          <div className="grid grid-cols-[2fr_1fr] gap-2">
            <label className="block text-sm font-semibold">Deal value<input name="dealValue" type="number" min={0} step="any" className={FIELD} /></label>
            <label className="block text-sm font-semibold">Currency<input name="currency" maxLength={3} placeholder="USD" className={`${FIELD} uppercase`} /></label>
          </div>
          <label className="block text-sm font-semibold">Notes<textarea name="notes" rows={3} maxLength={2000} className="mt-1 block w-full border-2 border-ink bg-paper p-2 font-normal" /></label>
          {error && <p role="alert" className="text-sm font-semibold text-fail">{error}</p>}
          <DialogActions>
            <button type="button" className={BTN} onClick={() => { setOpen(false); setError(""); }}>Cancel</button>
            <button disabled={busy} className={BTN_PRIMARY}>{busy ? "Adding..." : "Add lead"}</button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}
