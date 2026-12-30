"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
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
export default function ProspectForm({ id, initial, converted = false }: { id?: string; initial: ProspectValues; converted?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dups, setDups] = useState<Dup[]>([]);
  const dirty = JSON.stringify(v) !== JSON.stringify(saved);
  useUnsavedChanges(dirty);
  const set = (k: keyof ProspectValues) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));

  async function submit(e: FormEvent, confirmDuplicate = false) {
    e.preventDefault();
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
    <form onSubmit={submit} className="max-w-3xl space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="pf-name" label="Business name">
          <input id="pf-name" required maxLength={120} value={v.businessName} onChange={set("businessName")} className={FIELD} />
        </Field>
        <Field id="pf-website" label="Website" help="Used to spot duplicates. Nothing is fetched from it.">
          <input id="pf-website" maxLength={300} value={v.website} onChange={set("website")} aria-describedby={describedBy("pf-website", true)} className={FIELD} />
        </Field>
        <Field id="pf-contact" label="Contact name">
          <input id="pf-contact" maxLength={120} value={v.contactName} onChange={set("contactName")} className={FIELD} />
        </Field>
        <Field id="pf-email" label="Email">
          <input id="pf-email" type="email" maxLength={254} value={v.email} onChange={set("email")} className={FIELD} />
        </Field>
        <Field id="pf-phone" label="Phone">
          <input id="pf-phone" type="tel" maxLength={40} value={v.phone} onChange={set("phone")} className={FIELD} />
        </Field>
        <Field id="pf-wa" label="WhatsApp">
          <input id="pf-wa" type="tel" maxLength={40} value={v.whatsapp} onChange={set("whatsapp")} className={FIELD} />
        </Field>
        <Field id="pf-city" label="City">
          <input id="pf-city" maxLength={80} value={v.city} onChange={set("city")} className={FIELD} />
        </Field>
        <Field id="pf-country" label="Country">
          <input id="pf-country" maxLength={80} value={v.country} onChange={set("country")} className={FIELD} />
        </Field>
        <Field id="pf-industry" label="Industry">
          <input id="pf-industry" maxLength={80} value={v.industry} onChange={set("industry")} className={FIELD} />
        </Field>
        <Field id="pf-status" label="Status" help={converted ? "A converted prospect keeps this status. Change the lead instead." : undefined}>
          <select id="pf-status" value={v.status} onChange={set("status")} disabled={converted} aria-describedby={describedBy("pf-status", converted)} className={FIELD}>
            {PROSPECT_STATUSES.filter((s) => s !== "converted" || converted).map((s) => (
              <option key={s} value={s}>
                {prospectStatusLabel(s)}
              </option>
            ))}
          </select>
        </Field>
        <Field id="pf-priority" label="Priority">
          <select id="pf-priority" value={v.priority} onChange={set("priority")} className={FIELD}>
            {PROSPECT_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p[0].toUpperCase() + p.slice(1)}
              </option>
            ))}
          </select>
        </Field>
        <Field id="pf-tags" label="Tags" help="Comma separated, up to 10.">
          <input id="pf-tags" value={v.tags} onChange={set("tags")} aria-describedby={describedBy("pf-tags", true)} className={FIELD} />
        </Field>
        <div className="grid grid-cols-[2fr_1fr] gap-2">
          <Field id="pf-value" label="Estimated value">
            <input id="pf-value" type="number" min={0} step="any" value={v.estimatedValue} onChange={set("estimatedValue")} className={FIELD} />
          </Field>
          <Field id="pf-cur" label="Currency">
            <input id="pf-cur" maxLength={3} placeholder="USD" value={v.currency} onChange={set("currency")} className={`${FIELD} uppercase`} />
          </Field>
        </div>
      </div>
      <Field id="pf-notes" label="Notes">
        <textarea id="pf-notes" rows={5} maxLength={5000} value={v.notes} onChange={set("notes")} className="mt-1 block w-full border-2 border-ink bg-paper p-2" />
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
            <button type="button" className={BTN} disabled={busy} onClick={(e) => submit(e, true)}>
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
        <button disabled={busy || (!!id && !dirty)} className={BTN_PRIMARY}>
          {busy ? "Saving..." : id ? "Save changes" : "Add prospect"}
        </button>
        {id && <p className="text-sm text-ink-soft">{dirty ? "Unsaved changes." : "Saved."}</p>}
      </div>
    </form>
  );
}
