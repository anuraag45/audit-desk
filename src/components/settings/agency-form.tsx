"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { useToast } from "@/components/ui/toast";
import { useUnsavedChanges } from "@/components/ui/use-unsaved-changes";
import { apiFetch } from "@/lib/client/api-client";
import { BTN_PRIMARY, Field, FIELD, describedBy } from "./ui";

type Values = { name: string; contactPerson: string; email: string; phone: string; whatsapp: string; website: string; address: string; signature: string; currency: string; timeZone: string };

// Read the DOM so a value entered before React attached its handlers is included.
function readValues(form: HTMLFormElement, fallback: Values): Values {
  return { ...fallback, ...Object.fromEntries(new FormData(form)) };
}

export default function AgencyForm({ initial, zones, currencies }: { initial: Values; zones: string[]; currencies: string[] }) {
  const toast = useToast();
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [current, setCurrent] = useState<Values | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(current ?? initial) !== JSON.stringify(saved);
  useUnsavedChanges(dirty);
  const captureInitialEdits = useCallback((form: HTMLFormElement | null) => {
    if (form) setCurrent(readValues(form, initial));
  }, [initial]);


  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = readValues(e.currentTarget, saved);
    setBusy(true);
    setErrors({});
    setFormError("");
    const res = await apiFetch<{ fields?: Record<string, string> }>("/api/settings/agency", { method: "PUT", body: v });
    setBusy(false);
    if (!res.ok) {
      setErrors(res.data?.fields ?? {});
      return setFormError(res.data?.fields ? "Some fields need attention." : res.error);
    }
    setSaved(v);
    toast.success("Agency profile saved.");
    router.refresh();
  }

  const text = (k: keyof Values, label: string, extra: { type?: string; help?: string; auto?: string; max?: number } = {}) => (
    <Field id={k} label={label} help={extra.help} error={errors[k]}>
      <input id={k} name={k} type={extra.type ?? "text"} defaultValue={initial[k]} maxLength={extra.max} autoComplete={extra.auto} aria-invalid={!!errors[k]} aria-describedby={describedBy(k, !!extra.help, errors[k])} className={FIELD} />
    </Field>
  );

  return (
    <form ref={captureInitialEdits} method="post" onChange={(e) => setCurrent(readValues(e.currentTarget, saved))} onSubmit={submit} className="max-w-2xl space-y-4" noValidate>
      <p className="text-sm text-ink-soft">Used for outreach signatures and the report footer later on. Plain text only.</p>
      {text("name", "Agency name", { max: 120, auto: "organization" })}
      {text("contactPerson", "Contact person", { max: 120, auto: "name" })}
      {text("email", "Email", { type: "email", max: 254, auto: "email" })}
      <div className="grid gap-4 sm:grid-cols-2">
        {text("phone", "Phone", { type: "tel", max: 40, auto: "tel" })}
        {text("whatsapp", "WhatsApp", { type: "tel", max: 40, help: "Number with country code" })}
      </div>
      {text("website", "Website", { type: "url", max: 2048, help: "Starts with https://" })}
      <Field id="address" label="Address" error={errors.address}>
        <textarea id="address" name="address" defaultValue={initial.address} maxLength={300} rows={3} autoComplete="street-address" aria-invalid={!!errors.address} className="mt-1 block w-full border-2 border-ink bg-paper p-2" />
      </Field>
      <Field id="signature" label="Signature" help="Up to 500 characters. Used in drafts you review yourself." error={errors.signature}>
        <textarea id="signature" name="signature" defaultValue={initial.signature} maxLength={500} rows={4} aria-describedby={describedBy("signature", true, errors.signature)} className="mt-1 block w-full border-2 border-ink bg-paper p-2" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="currency" label="Currency" error={errors.currency}>
          <select id="currency" name="currency" defaultValue={initial.currency} className={FIELD}>
            {currencies.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field id="timeZone" label="Time zone" help="Decides what counts as this month." error={errors.timeZone}>
          <select id="timeZone" name="timeZone" defaultValue={initial.timeZone} aria-describedby={describedBy("timeZone", true, errors.timeZone)} className={FIELD}>
            {zones.map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
        </Field>
      </div>
      {formError && (
        <p role="alert" className="font-semibold text-fail">
          {formError}
        </p>
      )}
      <button type="submit" disabled={busy || !dirty} className={BTN_PRIMARY}>
        {busy ? "Saving..." : "Save agency profile"}
      </button>
    </form>
  );
}
