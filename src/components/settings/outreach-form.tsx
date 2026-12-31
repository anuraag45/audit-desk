"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useToast } from "@/components/ui/toast";
import { useUnsavedChanges } from "@/components/ui/use-unsaved-changes";
import { apiFetch } from "@/lib/client/api-client";
import { BTN, BTN_PRIMARY, FIELD, Field, describedBy } from "./ui";

type Values = { optOutLine: string; recentContactDays: number };

export default function OutreachForm({ initial, defaults }: { initial: Values; defaults: Values }) {
  const toast = useToast();
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(v) !== JSON.stringify(saved);
  useUnsavedChanges(dirty);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError("");
    const res = await apiFetch<{ fields?: Record<string, string> }>("/api/settings/outreach", { method: "PUT", body: v });
    setBusy(false);
    if (!res.ok) {
      setErrors(res.data?.fields ?? {});
      return setFormError(res.data?.fields ? "Some fields need attention." : res.error);
    }
    setSaved(v);
    toast.success("Outreach settings saved.");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="max-w-2xl space-y-4" noValidate>
      <p className="text-sm text-ink-soft">These are defaults, not legal advice. Check the rules for the countries you write to (see docs/outreach.md). Every draft footer shows your name, agency, postal address (Agency settings) and the opt-out line below.</p>
      <Field id="optOutLine" label="Opt-out line in every draft footer" help="One line, 10 to 300 characters. The app sends no email, so this only tells the reader how to ask you to stop." error={errors.optOutLine}>
        <textarea id="optOutLine" value={v.optOutLine} onChange={(e) => setV({ ...v, optOutLine: e.target.value.replace(/[\r\n]+/g, " ") })} rows={3} maxLength={300} aria-invalid={!!errors.optOutLine} aria-describedby={describedBy("optOutLine", true, errors.optOutLine)} className="mt-1 block w-full border-2 border-ink bg-paper p-2" />
      </Field>
      <Field id="recentContactDays" label="Recently contacted window (days)" help="A new draft warns when the person was emailed within this many days. 1 to 90." error={errors.recentContactDays}>
        <input id="recentContactDays" type="number" min={1} max={90} inputMode="numeric" value={Number.isFinite(v.recentContactDays) ? v.recentContactDays : ""} onChange={(e) => setV({ ...v, recentContactDays: e.target.value === "" ? NaN : Number(e.target.value) })} aria-invalid={!!errors.recentContactDays} aria-describedby={describedBy("recentContactDays", true, errors.recentContactDays)} className={FIELD} />
      </Field>
      {formError && <p role="alert" className="font-semibold text-fail">{formError}</p>}
      <div className="flex flex-wrap gap-2">
        <button className={BTN_PRIMARY} disabled={busy || !dirty}>{busy ? "Saving..." : "Save"}</button>
        <button type="button" className={BTN} onClick={() => setV(defaults)}>Use the defaults</button>
      </div>
    </form>
  );
}
