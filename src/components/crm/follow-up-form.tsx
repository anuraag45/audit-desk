"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BTN_PRIMARY, FIELD, Field } from "@/components/settings/ui";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api-client";
import { FOLLOW_UP_TYPES } from "@/lib/crm-constants";

export type LinkOption = { kind: "prospect" | "lead" | "audit"; id: string; label: string };

// Create a follow-up. With `link` the record is fixed (used on prospect and lead pages); otherwise the owner
// picks one. Date, time and an IANA zone are entered; the server stores the UTC instant and the zone.
export default function FollowUpForm({ link, options, defaultZone, zones, idPrefix = "fu" }: { link?: LinkOption; options?: LinkOption[]; defaultZone: string; zones: string[]; idPrefix?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const picked = link ?? options?.find((o) => `${o.kind}:${o.id}` === f.get("link"));
    if (!picked) return setError("Choose what this follow-up is for.");
    setBusy(true);
    setError("");
    const res = await apiFetch<{ issues?: string[] }>("/api/follow-ups", {
      method: "POST",
      body: { date: f.get("date"), time: f.get("time"), timeZone: String(f.get("timeZone") ?? "").trim() || undefined, type: f.get("type"), note: String(f.get("note") ?? ""), [`${picked.kind}Id`]: picked.id },
    });
    setBusy(false);
    if (!res.ok) return setError(res.status === 400 ? (res.data?.issues?.join(" ") ?? "Check the date, time and time zone.") : res.error);
    form.reset();
    toast.success("Follow-up scheduled.");
    router.refresh();
  }

  const id = (s: string) => `${idPrefix}-${s}`;
  return (
    <form onSubmit={submit} className="max-w-2xl space-y-3 border-2 border-ink p-3">
      <h3 className="font-extrabold">Schedule a follow-up</h3>
      {!link && (
        <Field id={id("link")} label="For">
          <select id={id("link")} name="link" required defaultValue="" className={FIELD}>
            <option value="" disabled>
              Choose a prospect or lead
            </option>
            {(["prospect", "lead"] as const).map((k) => (
              <optgroup key={k} label={k === "prospect" ? "Prospects" : "Leads"}>
                {options?.filter((o) => o.kind === k).map((o) => (
                  <option key={o.id} value={`${o.kind}:${o.id}`}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </Field>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id={id("date")} label="Date">
          <input id={id("date")} name="date" type="date" required className={FIELD} />
        </Field>
        <Field id={id("time")} label="Time">
          <input id={id("time")} name="time" type="time" required defaultValue="09:00" className={FIELD} />
        </Field>
        <Field id={id("zone")} label="Time zone" help="IANA name, for example Europe/London.">
          <input id={id("zone")} name="timeZone" list={id("zones")} defaultValue={defaultZone} aria-describedby={id("zone-help")} className={FIELD} />
          <datalist id={id("zones")}>
            {zones.map((z) => (
              <option key={z} value={z} />
            ))}
          </datalist>
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
        <Field id={id("type")} label="Type">
          <select id={id("type")} name="type" defaultValue="email" className={FIELD}>
            {FOLLOW_UP_TYPES.map((t) => (
              <option key={t} value={t}>
                {t[0].toUpperCase() + t.slice(1)}
              </option>
            ))}
          </select>
        </Field>
        <Field id={id("note")} label="Note">
          <input id={id("note")} name="note" maxLength={500} className={FIELD} />
        </Field>
      </div>
      {error && <p role="alert" className="text-sm font-semibold text-fail">{error}</p>}
      <button disabled={busy} className={BTN_PRIMARY}>{busy ? "Saving..." : "Schedule follow-up"}</button>
    </form>
  );
}
