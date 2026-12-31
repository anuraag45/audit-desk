"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { BTN, BTN_PRIMARY, FIELD, Field, describedBy } from "@/components/settings/ui";
import { useToast } from "@/components/ui/toast";
import { useUnsavedChanges } from "@/components/ui/use-unsaved-changes";
import { apiFetch } from "@/lib/client/api-client";
import { PROSPECT_PRIORITIES, PROSPECT_STATUSES, prospectStatusLabel } from "@/lib/crm-constants";

export type ProspectValues = {
  businessName: string; website: string; contactName: string; email: string; phone: string; whatsapp: string; city: string; country: string; industry: string;
  status: string; priority: string; tags: string; notes: string; estimatedValue: string; currency: string;
};
export const EMPTY_PROSPECT: ProspectValues = { businessName: "", website: "", contactName: "", email: "", phone: "", whatsapp: "", city: "", country: "", industry: "", status: "new", priority: "normal", tags: "", notes: "", estimatedValue: "", currency: "" };

type Dup = { kind: "email" | "domain" | "phone"; existing: { id: string; businessName: string; archived: boolean } };
const KIND: Record<Dup["kind"], string> = { email: "the same email address", domain: "the same website", phone: "the same phone number" };

// Create (no id) or edit (id) a prospect. A duplicate is reported with a link to the existing record and
// the owner may save anyway. Contact details are only what the owner types: nothing is fetched from a website.
// Read the DOM so a value entered before React attached its handlers is included.
function readValues(form: HTMLFormElement, fallback: ProspectValues): ProspectValues {
  return { ...fallback, ...Object.fromEntries(new FormData(form)) };
}

export default function ProspectForm({ id, initial, converted = false }: { id?: string; initial: ProspectValues; converted?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [current, setCurrent] = useState<ProspectValues | null>(null);
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dups, setDups] = useState<Dup[]>([]);
  const dirty = JSON.stringify(current ?? initial) !== JSON.stringify(saved);
  useUnsavedChanges(dirty);
  const captureInitialEdits = useCallback((form: HTMLFormElement | null) => {
    if (form) setCurrent(readValues(form, initial));
  }, [initial]);


  async function submit(form: HTMLFormElement, confirmDuplicate = false) {
    const v = readValues(form, saved);
    setBusy(true);
    setError("");
    const body = {
      businessName: v.businessName,
      website: v.website,
      contactName: v.contactName,
      email: v.email,
      phone: v.phone,
      whatsapp: v.whatsapp,
      city: v.city,
      country: v.country,
      industry: v.industry,
      priority: v.priority,
      tags: v.tags.split(",").map((t) => t.trim()).filter(Boolean),
      notes: v.notes,
      estimatedValue: v.estimatedValue.trim() === "" ? null : Number(v.estimatedValue),
      currency: v.currency,
      ...(converted ? {} : { status: v.status }),
      ...(confirmDuplicate ? { confirmDuplicate: true } : {}),
    };
    const res = await apiFetch<{ id?: string; duplicates?: Dup[]; issues?: string[] }>(id ? `/api/prospects/${id}` : "/api/prospects", { method: id ? "PATCH" : "POST", body });
    setBusy(false);
    if (res.status === 409 && res.data?.duplicates) {
      setDups(res.data.duplicates);
      return;
    }
    if (!res.ok) return setError(res.status === 400 ? (res.data?.issues?.join(" ") ?? "Check the fields and try again.") : res.error);
    setDups([]);
    setSaved(v);
    toast.success(id ? "Prospect saved." : "Prospect added.");
    if (id) router.refresh();
    else router.push(`/dashboard/prospects/${res.data?.id}`);
  }

  return (
    <form ref={captureInitialEdits} method="post" onChange={(e) => setCurrent(readValues(e.currentTarget, saved))} onSubmit={(e) => { e.preventDefault(); void submit(e.currentTarget); }} className="max-w-3xl space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="pf-name" label="Business name">
          <input id="pf-name" required maxLength={120} name="businessName" defaultValue={initial.businessName} className={FIELD} />
        </Field>
        <Field id="pf-website" label="Website" help="Used to spot duplicates. Nothing is fetched from it.">
          <input id="pf-website" maxLength={300} name="website" defaultValue={initial.website} aria-describedby={describedBy("pf-website", true)} className={FIELD} />
        </Field>
        <Field id="pf-contact" label="Contact name">
          <input id="pf-contact" maxLength={120} name="contactName" defaultValue={initial.contactName} className={FIELD} />
        </Field>
        <Field id="pf-email" label="Email">
          <input id="pf-email" type="email" maxLength={254} name="email" defaultValue={initial.email} className={FIELD} />
        </Field>
        <Field id="pf-phone" label="Phone">
          <input id="pf-phone" type="tel" maxLength={40} name="phone" defaultValue={initial.phone} className={FIELD} />
        </Field>
        <Field id="pf-wa" label="WhatsApp">
          <input id="pf-wa" type="tel" maxLength={40} name="whatsapp" defaultValue={initial.whatsapp} className={FIELD} />
        </Field>
        <Field id="pf-city" label="City">
          <input id="pf-city" maxLength={80} name="city" defaultValue={initial.city} className={FIELD} />
        </Field>
        <Field id="pf-country" label="Country">
          <input id="pf-country" maxLength={80} name="country" defaultValue={initial.country} className={FIELD} />
        </Field>
        <Field id="pf-industry" label="Industry">
          <input id="pf-industry" maxLength={80} name="industry" defaultValue={initial.industry} className={FIELD} />
        </Field>
        <Field id="pf-status" label="Status" help={converted ? "A converted prospect keeps this status. Change the lead instead." : undefined}>
          <select id="pf-status" name="status" defaultValue={initial.status} disabled={converted} aria-describedby={describedBy("pf-status", converted)} className={FIELD}>
            {PROSPECT_STATUSES.filter((s) => s !== "converted" || converted).map((s) => (
              <option key={s} value={s}>
                {prospectStatusLabel(s)}
              </option>
            ))}
          </select>
        </Field>
        <Field id="pf-priority" label="Priority">
          <select id="pf-priority" name="priority" defaultValue={initial.priority} className={FIELD}>
            {PROSPECT_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p[0].toUpperCase() + p.slice(1)}
              </option>
            ))}
          </select>
        </Field>
        <Field id="pf-tags" label="Tags" help="Comma separated, up to 10.">
          <input id="pf-tags" name="tags" defaultValue={initial.tags} aria-describedby={describedBy("pf-tags", true)} className={FIELD} />
        </Field>
        <div className="grid grid-cols-[2fr_1fr] gap-2">
          <Field id="pf-value" label="Estimated value">
            <input id="pf-value" type="number" min={0} step="any" name="estimatedValue" defaultValue={initial.estimatedValue} className={FIELD} />
          </Field>
          <Field id="pf-cur" label="Currency">
            <input id="pf-cur" maxLength={3} placeholder="USD" name="currency" defaultValue={initial.currency} className={`${FIELD} uppercase`} />
          </Field>
        </div>
      </div>
      <Field id="pf-notes" label="Notes">
        <textarea id="pf-notes" rows={5} maxLength={5000} name="notes" defaultValue={initial.notes} className="mt-1 block w-full border-2 border-ink bg-paper p-2" />
      </Field>

      {dups.length > 0 && (
        <div role="alert" className="border-2 border-fail p-3">
          <p className="font-semibold">A prospect like this already exists.</p>
          <ul className="mt-1 list-disc pl-5">
            {dups.map((d) => (
              <li key={d.kind}>
                <Link className="underline" href={`/dashboard/prospects/${d.existing.id}`}>
                  {d.existing.businessName}
                </Link>{" "}
                has {KIND[d.kind]}
                {d.existing.archived ? " (archived)" : ""}.
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={BTN} disabled={busy} onClick={(e) => { if (e.currentTarget.form) void submit(e.currentTarget.form, true); }}>
              {id ? "Save anyway" : "Create anyway"}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm font-semibold text-fail">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={!current || busy || (!!id && !dirty)} className={BTN_PRIMARY}>
          {busy ? "Saving..." : id ? "Save changes" : "Add prospect"}
        </button>
        {id && <p className="text-sm text-ink-soft">{dirty ? "Unsaved changes." : "Saved."}</p>}
      </div>
    </form>
  );
}
