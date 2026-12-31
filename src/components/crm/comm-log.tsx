"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BTN_PRIMARY, FIELD, Field } from "@/components/settings/ui";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api-client";
import { COMM_CHANNELS } from "@/lib/crm-constants";

// Records something the owner did or received. The app sends nothing; this is a diary entry.
export default function CommLogForm({ entityType, entityId }: { entityType: "prospect" | "lead"; entityId: string }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    setError("");
    const res = await apiFetch("/api/communications", {
      method: "POST",
      body: { entityType, entityId, direction: f.get("direction"), channel: f.get("channel"), subject: String(f.get("subject") ?? ""), body: String(f.get("body") ?? "") },
    });
    setBusy(false);
    if (!res.ok) return setError(res.status === 400 ? "Write a subject or a note." : res.error);
    form.reset();
    toast.success("Recorded.");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="max-w-2xl space-y-3 border-2 border-ink p-3">
      <h3 className="font-extrabold">Record a contact or note</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`cl-dir-${entityId}`} label="Direction">
          <select id={`cl-dir-${entityId}`} name="direction" defaultValue="outbound" className={FIELD}>
            <option value="outbound">I contacted them (or a note)</option>
            <option value="inbound">They contacted me</option>
          </select>
        </Field>
        <Field id={`cl-ch-${entityId}`} label="Channel">
          <select id={`cl-ch-${entityId}`} name="channel" defaultValue="note" className={FIELD}>
            {COMM_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {c[0].toUpperCase() + c.slice(1)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field id={`cl-sub-${entityId}`} label="Subject">
        <input id={`cl-sub-${entityId}`} name="subject" maxLength={200} className={FIELD} />
      </Field>
      <Field id={`cl-body-${entityId}`} label="What happened">
        <textarea id={`cl-body-${entityId}`} name="body" rows={3} maxLength={5000} className="mt-1 block w-full border-2 border-ink bg-paper p-2" />
      </Field>
      {error && <p role="alert" className="text-sm font-semibold text-fail">{error}</p>}
      <button disabled={busy} className={BTN_PRIMARY}>{busy ? "Saving..." : "Record"}</button>
    </form>
  );
}
