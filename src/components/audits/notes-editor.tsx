"use client";

import { useState } from "react";
import { useToast } from "@/components/ui/toast";
import { useUnsavedChanges } from "@/components/ui/use-unsaved-changes";
import { apiFetch } from "@/lib/client/api-client";

const MAX = 5000;

export default function NotesEditor({ id, initial }: { id: string; initial: string }) {
  const toast = useToast();
  const [saved, setSaved] = useState(initial);
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = text !== saved;
  useUnsavedChanges(dirty);

  async function save() {
    setBusy(true);
    setError("");
    const res = await apiFetch(`/api/audits/${id}`, { method: "PATCH", body: { privateNotes: text } });
    setBusy(false);
    if (!res.ok) return setError(res.status === 400 ? `Notes can be up to ${MAX} characters.` : res.error);
    setSaved(text);
    toast.success("Notes saved.");
  }

  return (
    <div>
      <label htmlFor="private-notes" className="block text-sm font-semibold">
        Private notes
      </label>
      <p id="notes-help" className="text-sm text-ink-soft">
        Only you can see these. They never appear on the public report.
      </p>
      <textarea
        id="private-notes"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={MAX}
        rows={5}
        aria-describedby={error ? "notes-error notes-help" : "notes-help"}
        className="mt-2 block w-full border-2 border-ink bg-paper p-2"
      />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={!dirty || busy} className="min-h-11 bg-accent px-4 font-semibold text-white hover:bg-accent-strong disabled:opacity-60">
          {busy ? "Saving..." : "Save notes"}
        </button>
        <p className="text-sm text-ink-soft">
          {text.length} of {MAX} characters. {dirty ? "Unsaved changes." : "Saved."}
        </p>
      </div>
      {error && (
        <p id="notes-error" role="alert" className="mt-2 text-sm font-semibold text-fail">
          {error}
        </p>
      )}
    </div>
  );
}
