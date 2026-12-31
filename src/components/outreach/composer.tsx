"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { BTN, BTN_PRIMARY, FIELD, Field } from "@/components/settings/ui";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api-client";
import { assembleBody, LENGTHS, SERVICE_FOCUS, SERVICE_LABELS, TONES, type Length, type Sections, type ServiceFocus, type Tone } from "@/lib/outreach/constants";

export type ComposerFinding = { id: string; label: string; recommendation: string; service: string };
export type ComposerDraft = {
  id?: string;
  status?: string;
  source: "gemini" | "template";
  model: string;
  recipientName: string;
  recipientEmail: string;
  subject: string;
  sections: Sections | null;
  footer: string;
  body: string;
  guardFlags: string[];
  issueIds: string[];
  settings: { tone: Tone; length: Length; service: ServiceFocus; cta: string; includeLink: boolean; neutral: boolean; kind?: "outreach" | "follow_up"; templateId?: string };
  createdLabel?: string;
};
export type ComposerProps = {
  auditId: string;
  /** "follow_up" writes from the recorded history of the prospect or lead and needs no verified issue. */
  kind?: "outreach" | "follow_up";
  businessName: string;
  links: { prospectId?: string; leadId?: string };
  prefill: { recipientName: string; recipientEmail: string; senderName: string; agencyName: string; signature: string };
  identityMissing: string[];
  findings: ComposerFinding[];
  unknownCount: number;
  publicLink: boolean;
  recent: string | null;
  geminiConfigured: boolean;
  templates: { id: string; name: string; category: string }[];
  history: { items: ComposerDraft[]; total: number };
};

type ApiBody = { error?: string; code?: string; reasons?: string[]; fallbackAvailable?: boolean; draft?: ComposerDraft; mailto?: string | null; mailtoReason?: string | null; entityType?: string; entityId?: string };

const AREA = "mt-1 block w-full border-2 border-ink bg-paper p-2";
const bodyOf = (d: ComposerDraft) => (d.sections ? assembleBody(d.sections, d.footer) : d.body);
const snapshot = (d: ComposerDraft | null) => (d ? JSON.stringify([d.subject, d.sections, d.sections ? "" : d.body, d.recipientName, d.recipientEmail]) : "");

function Notice({ tone, children, role = "status" }: { tone: "warn" | "block" | "info"; children: ReactNode; role?: "status" | "alert" }) {
  const border = tone === "block" ? "border-fail" : "border-ink";
  return (
    <div role={role} className={`max-w-3xl border-2 ${border} p-3`}>
      {children}
    </div>
  );
}

export default function OutreachComposer(p: ComposerProps) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState({
    recipientName: p.prefill.recipientName,
    recipientEmail: p.prefill.recipientEmail,
    senderName: p.prefill.senderName,
    agencyName: p.prefill.agencyName,
    signature: p.prefill.signature,
    service: "any" as ServiceFocus,
    tone: "professional" as Tone,
    length: "medium" as Length,
    cta: "",
    includeLink: p.publicLink,
    neutral: false,
    mode: "template" as "template" | "gemini",
    templateId: "",
  });
  const [continueAnyway, setContinueAnyway] = useState(false);
  const [draft, setDraft] = useState<ComposerDraft | null>(null);
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState<"" | "generate" | "save" | "approve" | "contacted">("");
  const [error, setError] = useState<{ message: string; reasons?: string[]; fallback?: boolean } | null>(null);
  const [section, setSection] = useState<keyof Sections | "subject">("subject");
  const [reviewed, setReviewed] = useState(false);
  const [ackFlags, setAckFlags] = useState(false);
  const [flagsNeedAck, setFlagsNeedAck] = useState(false);
  const [sent, setSent] = useState(false);
  const [note, setNote] = useState("");
  const [mailto, setMailto] = useState<string | null>(null);
  const live = useRef<HTMLDivElement>(null);

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const isFollowUp = p.kind === "follow_up";
  const noIssues = p.findings.length === 0 && !isFollowUp;
  const identityBlocked = p.identityMissing.length > 0;
  const dirty = draft ? snapshot(draft) !== saved : false;
  const full = draft ? bodyOf(draft) : "";
  const addressMissing = p.identityMissing.includes("postal address");
  const issuesText = useMemo(() => (draft?.sections ? draft.sections.issues.join("\n") : ""), [draft]);

  function load(d: ComposerDraft) {
    setDraft(d);
    setForm((f) => ({ ...f, recipientName: d.recipientName, recipientEmail: d.recipientEmail }));
    setSaved(snapshot(d));
    setReviewed(false);
    setAckFlags(false);
    setFlagsNeedAck(d.guardFlags.length > 0);
    setSent(false);
    setMailto(null);
    setNote("");
  }
  const edit = (patch: Partial<ComposerDraft>) => setDraft((d) => (d ? { ...d, ...patch, status: d.status === "contacted" ? d.status : d.id ? "draft" : d.status } : d));
  const editSection = (patch: Partial<Sections>) => setDraft((d) => (d && d.sections ? { ...d, sections: { ...d.sections, ...patch }, status: d.id ? "draft" : d.status } : d));

  async function generate(modeOverride?: "template", part?: keyof Sections | "subject") {
    setBusy("generate");
    setError(null);
    setNote("");
    const mode = modeOverride ?? form.mode;
    if (modeOverride) set("mode", "template");
    const res = await apiFetch<ApiBody>("/api/outreach/generate", {
      method: "POST",
      body: {
        auditId: p.auditId,
        ...p.links,
        recipientName: form.recipientName,
        recipientEmail: form.recipientEmail,
        senderName: form.senderName,
        agencyName: form.agencyName,
        signature: form.signature,
        service: form.service,
        tone: form.tone,
        length: form.length,
        cta: form.cta,
        includeLink: form.includeLink,
        neutral: form.neutral,
        kind: p.kind ?? "outreach",
        mode,
        ...(form.templateId ? { templateId: form.templateId } : {}),
        continueAnyway,
      },
    });
    setBusy("");
    if (!res.ok || !res.data?.draft) {
      setError({ message: res.error, reasons: res.data?.reasons, fallback: !part && res.data?.fallbackAvailable });
      return;
    }
    if (part) {
      const fresh = res.data.draft;
      if (part === "subject") edit({ subject: fresh.subject });
      else if (fresh.sections) editSection({ [part]: fresh.sections[part] });
      else {
        setError({ message: "This template only provides a full message. Choose a structured template." });
        return;
      }
      setReviewed(false);
      setAckFlags(false);
      setSent(false);
      setMailto(null);
      setNote("Section regenerated. Review the message before approval.");
      return;
    }
    load(res.data.draft);
    setNote(res.data.draft.source === "gemini" ? "Gemini draft ready. Review and edit it before anything else." : "Template draft ready. Review and edit it before anything else.");
    requestAnimationFrame(() => live.current?.focus());
  }

  const savePayload = (d: ComposerDraft) => ({
    recipientName: d.recipientName,
    recipientEmail: d.recipientEmail,
    subject: d.subject,
    sections: d.sections,
    ...(d.sections ? {} : { body: d.body }),
  });

  async function ensureSaved(): Promise<ComposerDraft | null> {
    if (!draft) return null;
    if (draft.id && !dirty) return draft;
    setBusy("save");
    const res = draft.id
      ? await apiFetch<ApiBody>(`/api/outreach/drafts/${draft.id}`, { method: "PATCH", body: savePayload({ ...draft, recipientName: form.recipientName, recipientEmail: form.recipientEmail }) })
      : await apiFetch<ApiBody>("/api/outreach/drafts", {
          method: "POST",
          body: { auditId: p.auditId, ...p.links, ...savePayload({ ...draft, recipientName: form.recipientName, recipientEmail: form.recipientEmail }), settings: draft.settings, footer: draft.footer, source: draft.source, model: draft.model, issueIds: draft.issueIds },
        });
    setBusy("");
    if (!res.ok || !res.data?.draft) {
      setError({ message: res.error, reasons: res.data?.reasons });
      return null;
    }
    const d = { ...res.data.draft, guardFlags: draft.guardFlags };
    load({ ...d });
    return d;
  }

  async function save() {
    setError(null);
    const d = await ensureSaved();
    if (d) {
      toast.success("Draft saved.");
      router.refresh();
    }
  }

  async function approve() {
    setError(null);
    const d = await ensureSaved();
    if (!d?.id) return;
    setBusy("approve");
    const res = await apiFetch<ApiBody>(`/api/outreach/drafts/${d.id}/approve`, { method: "POST", body: { reviewed: true, acknowledgeFlags: ackFlags } });
    setBusy("");
    if (res.status === 409 && res.data?.code === "guard_flags") {
      setFlagsNeedAck(true);
      setDraft((cur) => (cur ? { ...cur, guardFlags: res.data?.reasons ?? [] } : cur));
      setError({ message: "Some text needs your attention. Check the list below, fix it or tick the box to confirm, then approve again." });
      return;
    }
    if (!res.ok || !res.data?.draft) return setError({ message: res.error, reasons: res.data?.reasons });
    setDraft((cur) => (cur ? { ...cur, status: "approved" } : cur));
    setSaved(snapshot(draft));
    setMailto(res.data.mailto ?? null);
    if (res.data.mailto) {
      setNote("Approved. Your mail app is opening with the message. Nothing has been sent by this app. After you send it yourself, tick the box and choose Mark contacted.");
      window.location.href = res.data.mailto;
    } else {
      setNote(
        res.data.mailtoReason === "too_long"
          ? "Approved. The message is too long for a mail link, so copy it and paste it into your mail app. Nothing has been sent by this app."
          : "Approved. There is no valid recipient email address, so copy the message and paste it into your mail app. Nothing has been sent by this app.",
      );
    }
  }

  async function contacted() {
    if (!draft?.id) return;
    setBusy("contacted");
    setError(null);
    const res = await apiFetch<ApiBody>(`/api/outreach/drafts/${draft.id}/contacted`, { method: "POST", body: { confirmSent: true } });
    setBusy("");
    if (!res.ok) return setError({ message: res.error });
    toast.success("Marked as contacted and recorded in the timeline.");
    router.push(`/dashboard/${res.data?.entityType === "lead" ? "leads" : "prospects"}/${res.data?.entityId}`);
  }

  async function copy(what: "subject" | "body" | "all") {
    if (!draft) return;
    if ((what === "all" || what === "body") && addressMissing) return setError({ message: "Add your postal address in Settings, Agency before copying a message." });
    const text = what === "subject" ? draft.subject : what === "body" ? full : `Subject: ${draft.subject}\n\n${full}`;
    try {
      await navigator.clipboard.writeText(text);
      toast.success(what === "subject" ? "Subject copied." : what === "body" ? "Body copied." : "Subject and body copied.");
    } catch {
      toast.error("Could not copy. Select the text and copy it by hand.");
    }
  }

  const contactedDone = draft?.status === "contacted";
  const approved = draft?.status === "approved";

  return (
    <div className="space-y-8">
      <p className="max-w-prose text-ink-soft">
        This app never sends email. It prepares a draft, you review and edit it, then you copy it or open it in your own mail app.
      </p>

      {identityBlocked && (
        <Notice tone="block" role="alert">
          <p className="font-semibold">Add your {p.identityMissing.join(", ")} before drafting.</p>
          <p className="mt-1 text-sm">Every message must show who is writing, a postal address and how to opt out. <Link className="underline" href="/dashboard/settings/agency">Open Settings, Agency</Link>. You can also type a sender and agency name below.</p>
        </Notice>
      )}
      {p.recent && !isFollowUp && (
        <Notice tone="warn">
          <p className="font-semibold">This contact was emailed recently ({p.recent}).</p>
          <label className="mt-2 flex min-h-11 items-center gap-3 text-sm font-semibold">
            <input type="checkbox" className="size-5" checked={continueAnyway} onChange={(e) => setContinueAnyway(e.target.checked)} />
            Continue anyway
          </label>
        </Notice>
      )}

      <section aria-labelledby="iss-h">
        <h2 id="iss-h" className="text-lg font-extrabold">Verified issues for {p.businessName}</h2>
        {isFollowUp && (
          <p className="mt-2 max-w-3xl text-sm">
            This is a follow-up. It is written only from the messages and notes you recorded on this record and from the verified issues below. It does not say that the person read or viewed anything. {p.findings.length === 0 ? "This audit has no verified issues, so the follow-up will not mention any." : ""}
          </p>
        )}
        {noIssues ? (
          <Notice tone="info">
            <p>This audit has no verified issues. Drafting is not available unless you choose a neutral introduction.</p>
          </Notice>
        ) : (
          <ul className="mt-2 max-w-3xl divide-y divide-ink/30 border-y-2 border-ink">
            {p.findings.map((f) => (
              <li key={f.id} className="py-2 text-sm">
                <strong>{f.label}</strong>: {f.recommendation} <span className="text-ink-soft">({f.service})</span>
              </li>
            ))}
          </ul>
        )}
        {p.unknownCount > 0 && <p className="mt-2 max-w-3xl text-sm text-ink-soft">{p.unknownCount} check{p.unknownCount === 1 ? "" : "s"} could not be verified. They are never written about as problems.</p>}
      </section>

      <section aria-labelledby="set-h">
        <h2 id="set-h" className="text-lg font-extrabold">Message settings</h2>
        <form
          className="mt-3 max-w-3xl space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void generate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="oc-rname" label="Recipient name"><input id="oc-rname" className={FIELD} maxLength={120} value={form.recipientName} onChange={(e) => set("recipientName", e.target.value)} /></Field>
            <Field id="oc-remail" label="Recipient email" help="Used for the mail link and the do-not-contact check. It is never sent to Gemini."><input id="oc-remail" type="email" className={FIELD} maxLength={254} value={form.recipientEmail} onChange={(e) => set("recipientEmail", e.target.value)} /></Field>
            <Field id="oc-sender" label="Sender name"><input id="oc-sender" className={FIELD} maxLength={120} value={form.senderName} onChange={(e) => set("senderName", e.target.value)} /></Field>
            <Field id="oc-agency" label="Agency name"><input id="oc-agency" className={FIELD} maxLength={120} value={form.agencyName} onChange={(e) => set("agencyName", e.target.value)} /></Field>
          </div>
          <Field id="oc-sig" label="Signature" help="Leave empty to use your name and agency."><textarea id="oc-sig" rows={3} maxLength={500} className={AREA} value={form.signature} onChange={(e) => set("signature", e.target.value)} /></Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field id="oc-service" label="Service focus">
              <select id="oc-service" className={FIELD} value={form.service} onChange={(e) => set("service", e.target.value as ServiceFocus)}>
                {SERVICE_FOCUS.map((s) => <option key={s} value={s}>{SERVICE_LABELS[s]}</option>)}
              </select>
            </Field>
            <Field id="oc-tone" label="Tone">
              <select id="oc-tone" className={FIELD} value={form.tone} onChange={(e) => set("tone", e.target.value as Tone)}>
                {TONES.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}
              </select>
            </Field>
            <Field id="oc-length" label="Length">
              <select id="oc-length" className={FIELD} value={form.length} onChange={(e) => set("length", e.target.value as Length)}>
                {LENGTHS.map((l) => <option key={l} value={l}>{l[0].toUpperCase() + l.slice(1)}</option>)}
              </select>
            </Field>
          </div>
          <Field id="oc-cta" label="Call to action" help="Leave empty for the default."><input id="oc-cta" className={FIELD} maxLength={300} value={form.cta} onChange={(e) => set("cta", e.target.value)} /></Field>
          <Field id="oc-template" label="Start from" help="A saved template is filled with this audit's verified issues.">
            <select id="oc-template" className={FIELD} value={form.templateId} onChange={(e) => set("templateId", e.target.value)}>
              <option value="">Built-in draft</option>
              {p.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
          <fieldset className="space-y-1">
            <legend className="text-sm font-semibold">Writer</legend>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input type="radio" name="mode" className="size-5" checked={form.mode === "template"} onChange={() => set("mode", "template")} />
              Template draft (no AI, works without a Gemini key)
            </label>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input type="radio" name="mode" className="size-5" checked={form.mode === "gemini"} disabled={!p.geminiConfigured} onChange={() => set("mode", "gemini")} />
              Gemini draft (sends only the verified issues, names and tone to Google)
            </label>
            {!p.geminiConfigured && <p className="text-sm text-ink-soft">Drafting with Gemini is not configured. Set GEMINI_API_KEY on the server to enable it. Template drafts work without it.</p>}
          </fieldset>
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
            <input type="checkbox" className="size-5" checked={form.includeLink && p.publicLink} disabled={!p.publicLink} onChange={(e) => set("includeLink", e.target.checked)} />
            Include the report link
          </label>
          {!p.publicLink && <p className="-mt-3 text-sm text-ink-soft">The public report link is switched off or expired, so it cannot be included.</p>}
          {noIssues && (
            <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
              <input type="checkbox" className="size-5" checked={form.neutral} onChange={(e) => set("neutral", e.target.checked)} />
              Write a neutral introduction (no findings, no problems claimed)
            </label>
          )}
          <button className={BTN_PRIMARY} disabled={busy !== "" || identityBlocked || (noIssues && !form.neutral)}>
            {busy === "generate" ? "Writing..." : draft ? "Regenerate" : "Generate draft"}
          </button>
        </form>
      </section>

      <div ref={live} tabIndex={-1} aria-live="polite" className="max-w-3xl outline-none">
        {note && <p className="border-2 border-ink p-2 text-sm font-semibold">{note}</p>}
        {error && (
          <div role="alert" className="mt-2 border-2 border-fail p-3 text-sm">
            <p className="font-semibold text-fail">{error.message}</p>
            {error.reasons && error.reasons.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {error.reasons.map((r) => <li key={r}>{r}</li>)}
              </ul>
            )}
            {error.fallback && (
              <button type="button" className={`${BTN} mt-2`} onClick={() => void generate("template")}>
                Use a template draft instead
              </button>
            )}
          </div>
        )}
      </div>

      {draft && (
        <section aria-labelledby="draft-h" className="space-y-4">
          <div className="max-w-3xl">
            <h2 id="draft-h" className="text-lg font-extrabold">Draft</h2>
            <p className="mt-1 text-sm">
              <span className="border-2 border-ink px-2 font-semibold">{draft.source === "gemini" ? `Gemini draft (${draft.model})` : "Template draft"}</span>{" "}
              <span className="text-ink-soft">{draft.id ? `Saved. Status: ${draft.status}.` : "Not saved yet."}{dirty && draft.id ? " You have unsaved changes." : ""}</span>
            </p>
            <p className="mt-1 text-sm text-ink-soft">Check every sentence. The automatic checks are a safety net, not a substitute for your review.</p>
          </div>

          {draft.guardFlags.length > 0 && (
            <div role="alert" className="max-w-3xl border-2 border-fail p-3">
              <p className="font-semibold">Please check before approving:</p>
              <ul className="mt-1 list-disc pl-5 text-sm">{draft.guardFlags.map((f) => <li key={f}>{f}</li>)}</ul>
              {flagsNeedAck && (
                <label className="mt-2 flex min-h-11 items-center gap-3 text-sm font-semibold">
                  <input type="checkbox" className="size-5" checked={ackFlags} onChange={(e) => setAckFlags(e.target.checked)} />
                  I have checked these points
                </label>
              )}
            </div>
          )}

          <div className="max-w-3xl space-y-3">
            {draft.sections && !contactedDone && (
              <div className="flex flex-wrap items-end gap-2">
                <Field id="dr-part" label="Section to regenerate">
                  <select id="dr-part" className={FIELD} value={section} onChange={(e) => setSection(e.target.value as typeof section)}>
                    <option value="subject">Subject</option>
                    <option value="greeting">Greeting</option>
                    <option value="introduction">Introduction</option>
                    <option value="issues">Verified issues</option>
                    <option value="impact">Practical impact</option>
                    <option value="improvements">Improvements</option>
                    <option value="reportLink">Report link</option>
                    <option value="cta">Call to action</option>
                    <option value="signature">Signature</option>
                  </select>
                </Field>
                <button type="button" className={BTN} disabled={busy !== "" || identityBlocked || (noIssues && !form.neutral)} onClick={() => void generate(undefined, section)}>
                  Regenerate section
                </button>
              </div>
            )}
            <Field id="dr-subject" label="Subject"><input id="dr-subject" className={FIELD} maxLength={200} value={draft.subject} onChange={(e) => edit({ subject: e.target.value })} /></Field>
            {draft.sections ? (
              <>
                <Field id="dr-greeting" label="Greeting"><input id="dr-greeting" className={FIELD} maxLength={200} value={draft.sections.greeting} onChange={(e) => editSection({ greeting: e.target.value })} /></Field>
                <Field id="dr-intro" label="Introduction"><textarea id="dr-intro" rows={3} maxLength={1200} className={AREA} value={draft.sections.introduction} onChange={(e) => editSection({ introduction: e.target.value })} /></Field>
                <Field id="dr-issues" label="Verified issues" help="One per line. Only verified issues belong here.">
                  <textarea id="dr-issues" rows={Math.max(3, draft.sections.issues.length + 1)} className={AREA} value={issuesText} onChange={(e) => editSection({ issues: e.target.value.split("\n").slice(0, 8) })} />
                </Field>
                <Field id="dr-impact" label="Practical impact"><textarea id="dr-impact" rows={2} maxLength={800} className={AREA} value={draft.sections.impact} onChange={(e) => editSection({ impact: e.target.value })} /></Field>
                <Field id="dr-impr" label="Improvements"><textarea id="dr-impr" rows={2} maxLength={800} className={AREA} value={draft.sections.improvements} onChange={(e) => editSection({ improvements: e.target.value })} /></Field>
                <Field id="dr-link" label="Report link" help="Empty means the link is not included. Clear it to remove it."><input id="dr-link" className={FIELD} maxLength={2048} value={draft.sections.reportLink} onChange={(e) => editSection({ reportLink: e.target.value })} /></Field>
                <Field id="dr-cta" label="Call to action"><textarea id="dr-cta" rows={2} maxLength={400} className={AREA} value={draft.sections.cta} onChange={(e) => editSection({ cta: e.target.value })} /></Field>
                <Field id="dr-sig" label="Signature"><textarea id="dr-sig" rows={2} maxLength={500} className={AREA} value={draft.sections.signature} onChange={(e) => editSection({ signature: e.target.value })} /></Field>
              </>
            ) : (
              <Field id="dr-body" label="Message" help="Built from a saved template. The footer at the end must stay.">
                <textarea id="dr-body" rows={14} maxLength={5000} className={AREA} value={draft.body} onChange={(e) => edit({ body: e.target.value })} />
              </Field>
            )}
            {draft.sections && (
              <div>
                <p className="text-sm font-semibold">Footer (from Settings, cannot be edited here)</p>
                <pre className="mt-1 whitespace-pre-wrap border-2 border-ink bg-paper p-2 text-sm">{draft.footer}</pre>
              </div>
            )}
          </div>

          <div className="max-w-3xl">
            <h3 className="font-extrabold">Full message</h3>
            <pre data-testid="full-message" className="mt-1 whitespace-pre-wrap break-words border-2 border-ink bg-paper p-3 text-sm">{full}</pre>
          </div>

          <div className="flex max-w-3xl flex-wrap gap-2">
            <button type="button" className={BTN} disabled={busy !== "" || contactedDone} onClick={save}>{busy === "save" ? "Saving..." : "Save draft"}</button>
            <button type="button" className={BTN} onClick={() => void copy("subject")}>Copy subject</button>
            <button type="button" className={BTN} onClick={() => void copy("body")}>Copy body</button>
            <button type="button" className={BTN} onClick={() => void copy("all")}>Copy all</button>
          </div>

          {!contactedDone && (
            <div className="max-w-3xl space-y-2 border-2 border-ink p-3">
              <h3 className="font-extrabold">Approve</h3>
              <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
                <input type="checkbox" className="size-5" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
                I reviewed this message
              </label>
              <button type="button" className={BTN_PRIMARY} disabled={!reviewed || busy !== "" || (flagsNeedAck && !ackFlags) || addressMissing} onClick={approve}>
                {busy === "approve" ? "Approving..." : "Approve and open in mail app"}
              </button>
              <p className="text-sm text-ink-soft">This opens your own mail app with the message filled in. You press send there. If nothing opens, copy the message instead.</p>
              {mailto && (
                <p className="text-sm"><a className="underline" href={mailto}>Open the mail app again</a></p>
              )}
            </div>
          )}

          {approved && (
            <div className="max-w-3xl space-y-2 border-2 border-ink p-3">
              <h3 className="font-extrabold">After you sent it</h3>
              <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
                <input type="checkbox" className="size-5" checked={sent} onChange={(e) => setSent(e.target.checked)} />
                I sent this message myself
              </label>
              <button type="button" className={BTN_PRIMARY} disabled={!sent || busy !== ""} onClick={contacted}>
                {busy === "contacted" ? "Recording..." : "Mark contacted"}
              </button>
              <p className="text-sm text-ink-soft">This records an outbound email in the timeline and updates the last contacted date. It does not send anything.</p>
            </div>
          )}
          {contactedDone && <p className="max-w-3xl border-2 border-ink p-2 text-sm font-semibold">This draft is marked as contacted.</p>}
        </section>
      )}

      <section aria-labelledby="hist-h">
        <h2 id="hist-h" className="text-lg font-extrabold">Draft history</h2>
        {p.history.items.length === 0 ? (
          <p className="mt-1 text-ink-soft">No saved drafts for this audit yet.</p>
        ) : (
          <>
            <ul className="mt-2 max-w-3xl divide-y divide-ink/30 border-y-2 border-ink">
              {p.history.items.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>
                    <strong className="break-words">{h.subject}</strong>
                    <span className="block text-ink-soft">{h.createdLabel}, {h.source === "gemini" ? "Gemini" : "Template"} draft, {h.status}</span>
                  </span>
                  <button type="button" className={BTN} onClick={() => { load(h); setNote("Draft restored. Edit, save or approve it."); }}>
                    Restore<span className="sr-only"> draft {h.subject}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-sm text-ink-soft">Showing the last {p.history.items.length} of {p.history.total}. Nothing is deleted automatically.</p>
          </>
        )}
      </section>
    </div>
  );
}
