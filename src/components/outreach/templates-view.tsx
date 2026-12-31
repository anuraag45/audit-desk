"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { BTN, BTN_PRIMARY, FIELD, Field } from "@/components/settings/ui";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api-client";
import { renderTemplate, SAMPLE_VALUES } from "@/lib/templates/render";
import { CATEGORY_LABELS, TEMPLATE_CATEGORIES, TEMPLATE_VARIABLES, type TemplateCategory } from "@/lib/templates/variables";

export type TemplateRow = { id: string; name: string; category: TemplateCategory; subject: string; body: string; isDefault: boolean; isStarter: boolean };
type Draft = { id: string | null; name: string; category: TemplateCategory; subject: string; body: string };
const EMPTY: Draft = { id: null, name: "", category: "custom", subject: "", body: "" };
const DANGER = "inline-flex min-h-11 items-center justify-center bg-fail px-4 font-semibold text-white hover:opacity-90 disabled:opacity-60";

// List, editor with a live preview (labelled Sample), duplicate, default, delete and starter templates.
export default function TemplatesView({ items }: { items: TemplateRow[] }) {
  const router = useRouter();
  const toast = useToast();
  const [edit, setEdit] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<TemplateRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const body = useRef<HTMLTextAreaElement>(null);

  const preview = useMemo(() => (edit ? { subject: renderTemplate(edit.subject, SAMPLE_VALUES), body: renderTemplate(edit.body, SAMPLE_VALUES) } : null), [edit]);
  const unknown = preview ? [...new Set([...preview.subject.unknown, ...preview.body.unknown])] : [];

  async function run(url: string, method: string, ok: string, payload?: object) {
    setBusy(true);
    const res = await apiFetch(url, { method, body: payload });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    toast.success(ok);
    router.refresh();
    return true;
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!edit) return;
    setBusy(true);
    setError("");
    const payload = { name: edit.name, category: edit.category, subject: edit.subject, body: edit.body };
    const res = await apiFetch<{ issues?: string[] }>(edit.id ? `/api/templates/${edit.id}` : "/api/templates", { method: edit.id ? "PATCH" : "POST", body: payload });
    setBusy(false);
    if (!res.ok) return setError(res.data?.issues?.join(" ") || res.error);
    toast.success(edit.id ? "Template saved." : "Template created.");
    setEdit(null);
    router.refresh();
  }

  function insert(name: string) {
    const el = body.current;
    if (!edit || !el) return;
    const token = `{{${name}}}`;
    const at = el.selectionStart ?? edit.body.length;
    const end = el.selectionEnd ?? at;
    const next = edit.body.slice(0, at) + token + edit.body.slice(end);
    setEdit({ ...edit, body: next });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(at + token.length, at + token.length);
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BTN_PRIMARY} onClick={() => { setEdit(EMPTY); setError(""); }}>New template</button>
        <button type="button" className={BTN} disabled={busy} onClick={async () => {
          setBusy(true);
          const res = await apiFetch<{ added: number; existing: number }>("/api/templates/starters", { method: "POST" });
          setBusy(false);
          if (!res.ok) return toast.error(res.error);
          toast.success(res.data?.added ? `Added ${res.data.added} starter template${res.data.added === 1 ? "" : "s"}. They are ordinary copies you can edit.` : "All starter templates are already there.");
          router.refresh();
        }}>Add starter templates</button>
      </div>

      {edit && (
        <form onSubmit={save} className="max-w-4xl space-y-3 border-2 border-ink p-3" aria-labelledby="tpl-form-h">
          <h2 id="tpl-form-h" className="text-lg font-extrabold">{edit.id ? "Edit template" : "New template"}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="tpl-name" label="Name"><input id="tpl-name" required maxLength={80} className={FIELD} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field id="tpl-cat" label="Category">
              <select id="tpl-cat" className={FIELD} value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value as TemplateCategory })}>
                {TEMPLATE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
              </select>
            </Field>
          </div>
          <Field id="tpl-subject" label="Subject"><input id="tpl-subject" maxLength={200} className={FIELD} value={edit.subject} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} /></Field>
          <Field id="tpl-body" label="Body" help="Plain text. Use variables from the list below. No code or HTML is run.">
            <textarea id="tpl-body" ref={body} rows={10} maxLength={5000} className="mt-1 block w-full border-2 border-ink bg-paper p-2" value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
          </Field>
          <div>
            <p className="text-sm font-semibold">Insert a variable</p>
            <ul className="mt-1 flex flex-wrap gap-2">
              {TEMPLATE_VARIABLES.map((v) => (
                <li key={v}>
                  <button type="button" className={`${BTN} !min-h-11 text-sm`} onClick={() => insert(v)}>{`{{${v}}}`}</button>
                </li>
              ))}
            </ul>
          </div>
          {unknown.length > 0 && <p role="alert" className="text-sm font-semibold text-fail">Unknown variables: {unknown.map((u) => `{{${u}}}`).join(", ")}. They cannot be saved.</p>}
          <section aria-labelledby="tpl-prev-h" className="border-2 border-ink p-3">
            <h3 id="tpl-prev-h" className="font-extrabold">Preview with sample values</h3>
            <p className="text-sm text-ink-soft">Sample data only. Values that would be empty show as [name missing].</p>
            <p className="mt-2 text-sm font-semibold">Subject: <span className="break-words font-normal">{preview?.subject.text}</span></p>
            <pre className="mt-2 whitespace-pre-wrap break-words text-sm">{preview?.body.text}</pre>
          </section>
          {error && <p role="alert" className="text-sm font-semibold text-fail">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button className={BTN_PRIMARY} disabled={busy || unknown.length > 0}>{busy ? "Saving..." : "Save template"}</button>
            <button type="button" className={BTN} onClick={() => setEdit(null)}>Cancel</button>
          </div>
        </form>
      )}

      {items.length === 0 ? (
        <p className="max-w-prose text-ink-soft">No templates yet. Create one, or add the starter templates and edit them to your own words.</p>
      ) : (
        <ul className="max-w-4xl divide-y divide-ink/30 border-y-2 border-ink">
          {items.map((t) => (
            <li key={t.id} className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="break-words font-semibold">{t.name}</h3>
                <span className="border border-ink px-2 text-sm">{CATEGORY_LABELS[t.category]}</span>
                {t.isDefault && <span className="border-2 border-ink px-2 text-sm font-semibold">Default</span>}
                {t.isStarter && <span className="text-sm text-ink-soft">Starter copy</span>}
              </div>
              <p className="mt-1 break-words text-sm text-ink-soft">Subject: {t.subject || "(none)"}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={BTN} onClick={() => { setEdit({ id: t.id, name: t.name, category: t.category, subject: t.subject, body: t.body }); setError(""); }}>Edit<span className="sr-only"> {t.name}</span></button>
                <button type="button" className={BTN} disabled={busy} onClick={() => run(`/api/templates/${t.id}/duplicate`, "POST", "Template duplicated.")}>Duplicate<span className="sr-only"> {t.name}</span></button>
                <button type="button" className={BTN} disabled={busy} onClick={() => run(`/api/templates/${t.id}`, "PATCH", t.isDefault ? "Default removed." : `Default for ${CATEGORY_LABELS[t.category]} set.`, { isDefault: !t.isDefault })}>
                  {t.isDefault ? "Remove default" : "Make default"}<span className="sr-only"> {t.name}</span>
                </button>
                <button type="button" className={`${BTN} !border-fail text-fail hover:!bg-fail hover:text-white`} onClick={() => setRemoving(t)}>Delete<span className="sr-only"> {t.name}</span></button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={removing !== null} onClose={() => setRemoving(null)} title="Delete template?" describedBy="tpl-del-text">
        <p id="tpl-del-text" className="mt-3 text-sm">Delete <strong>{removing?.name}</strong>? Drafts already written from it are not changed. Starter templates can be added again later.</p>
        <DialogActions>
          <button type="button" className={BTN} onClick={() => setRemoving(null)}>Cancel</button>
          <button type="button" className={DANGER} disabled={busy} onClick={async () => {
            if (removing && (await run(`/api/templates/${removing.id}`, "DELETE", "Template deleted."))) setRemoving(null);
          }}>Delete</button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
