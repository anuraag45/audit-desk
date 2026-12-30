"use client";

import { useState } from "react";
import { useToast } from "@/components/ui/toast";
import { useUnsavedChanges } from "@/components/ui/use-unsaved-changes";
import { apiFetch } from "@/lib/client/api-client";
import { BTN_PRIMARY } from "./ui";

export default function PrefsForm({ initial, labels }: { initial: Record<string, boolean>; labels: Record<string, string> }) {
  const toast = useToast();
  const [saved, setSaved] = useState(initial);
  const [v, setV] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(v) !== JSON.stringify(saved);
  useUnsavedChanges(dirty);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await apiFetch("/api/settings/notifications", { method: "PUT", body: v });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setSaved(v);
    toast.success("Notification preferences saved.");
  }
  return (
    <form onSubmit={submit} className="max-w-2xl">
      <fieldset>
        <legend className="text-lg font-extrabold">Tell me about</legend>
        <p className="text-sm text-ink-soft">A turned-off type is not created at all, so it will not appear in the history either.</p>
        <ul className="mt-2 divide-y divide-ink/30 border-y-2 border-ink">
          {Object.keys(labels).map((k) => (
            <li key={k}>
              <label className="flex min-h-11 items-center gap-3 py-2">
                <input type="checkbox" checked={v[k] !== false} onChange={(e) => setV((p) => ({ ...p, [k]: e.target.checked }))} className="h-5 w-5" />
                {labels[k]}
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      {error && (
        <p role="alert" className="mt-2 font-semibold text-fail">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy || !dirty} className={`${BTN_PRIMARY} mt-4`}>
        {busy ? "Saving..." : "Save preferences"}
      </button>
    </form>
  );
}
