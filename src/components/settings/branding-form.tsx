"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useToast } from "@/components/ui/toast";
import { useUnsavedChanges } from "@/components/ui/use-unsaved-changes";
import { apiFetch } from "@/lib/client/api-client";
import { LOGO_MAX_BYTES } from "@/lib/branding";
import { BTN, BTN_PRIMARY, Field, FIELD, Section, describedBy } from "./ui";

type Values = { primaryColor: string; secondaryColor: string; displayName: string; contactLines: string[]; footer: string; introduction: string; ctaLabel: string; ctaUrl: string };

function LogoUploader({ logo }: { logo: { bytes: number; version: number } | null }) {
  const toast = useToast();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(logo?.version ?? 0);
  const [has, setHas] = useState(!!logo);

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    const file = input.current?.files?.[0];
    if (!file) return setError("Choose an image file.");
    if (file.size > LOGO_MAX_BYTES) return setError("The logo must be 200 KB or smaller.");
    setBusy(true);
    setError("");
    const body = new FormData();
    body.set("logo", file);
    const res = await fetch("/api/settings/branding/logo", { method: "POST", body }).catch(() => null);
    setBusy(false);
    const data = (await res?.json().catch(() => null)) as { error?: string } | null;
    if (res?.status === 401) return setError("Your session has ended. Sign in again to continue.");
    if (!res?.ok) return setError(data?.error ?? "Could not upload the logo. Try again.");
    if (input.current) input.current.value = "";
    setHas(true);
    setVersion(Date.now());
    toast.success("Logo uploaded.");
    router.refresh();
  }
  async function remove() {
    setBusy(true);
    const res = await apiFetch("/api/settings/branding/logo", { method: "DELETE" });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setHas(false);
    toast.success("Logo removed.");
    router.refresh();
  }
  return (
    <Section id="logo-h" title="Logo">
      <div className="mt-2 flex flex-wrap items-center gap-4">
        {has ? (
          // eslint-disable-next-line @next/next/no-img-element -- stored logo, served by /api/branding/logo
          <img src={`/api/branding/logo?v=${version}`} alt="Current logo" className="h-16 w-auto max-w-48 border-2 border-ink bg-white object-contain p-1" />
        ) : (
          <p className="text-ink-soft">No logo uploaded.</p>
        )}
      </div>
      <form onSubmit={upload} className="mt-3 space-y-3">
        <Field id="logo" label="Logo file" help="PNG, JPEG or WebP, up to 200 KB and 1024 by 1024 pixels. SVG is not accepted.">
          <input ref={input} id="logo" type="file" accept="image/png,image/jpeg,image/webp" aria-describedby="logo-help" className="mt-1 block min-h-11 w-full border-2 border-ink bg-paper p-2" />
        </Field>
        {error && (
          <p role="alert" className="text-sm font-semibold text-fail">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className={BTN_PRIMARY}>
            {busy ? "Working..." : "Upload logo"}
          </button>
          {has && (
            <button type="button" disabled={busy} onClick={remove} className={BTN}>
              Remove logo
            </button>
          )}
        </div>
      </form>
    </Section>
  );
}

export default function BrandingForm({ initial, agencyName, logo }: { initial: Values; agencyName: string; logo: { bytes: number; version: number } | null }) {
  const toast = useToast();
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(v) !== JSON.stringify(saved);
  useUnsavedChanges(dirty);
  const set = (k: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((p) => ({ ...p, [k]: e.target.value }));
  const lines = v.contactLines.join("\n");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError("");
    const res = await apiFetch<{ fields?: Record<string, string> }>("/api/settings/branding", { method: "PUT", body: { ...v, contactLines: v.contactLines.map((l) => l.trim()).filter(Boolean) } });
    setBusy(false);
    if (!res.ok) {
      setErrors(res.data?.fields ?? {});
      return setFormError(res.data?.fields ? "Some fields need attention." : res.error);
    }
    setSaved(v);
    toast.success("Report branding saved.");
    router.refresh();
  }

  const text = (k: keyof Values, label: string, extra: { type?: string; help?: string; max?: number } = {}) => (
    <Field id={k} label={label} help={extra.help} error={errors[k]}>
      <input id={k} type={extra.type ?? "text"} value={v[k] as string} onChange={set(k)} maxLength={extra.max} aria-invalid={!!errors[k]} aria-describedby={describedBy(k, !!extra.help, errors[k])} className={FIELD} />
    </Field>
  );
  const colour = (k: "primaryColor" | "secondaryColor", label: string, help: string) => (
    <Field id={k} label={label} help={help} error={errors[k]}>
      <div className="flex items-center gap-2">
        <input id={k} type="text" inputMode="text" value={v[k]} onChange={set(k)} placeholder="#006f86" maxLength={7} aria-invalid={!!errors[k]} aria-describedby={describedBy(k, true, errors[k])} className={FIELD} />
        <span aria-hidden className="mt-1 h-11 w-11 shrink-0 border-2 border-ink" style={{ background: /^#[0-9a-fA-F]{6}$/.test(v[k]) ? v[k] : "transparent" }} />
      </div>
    </Field>
  );
  const previewName = v.displayName || agencyName;
  const bar = /^#[0-9a-fA-F]{6}$/.test(v.primaryColor) ? v.primaryColor : undefined;

  return (
    <div className="max-w-2xl">
      <LogoUploader logo={logo} />
      <form onSubmit={submit} className="space-y-4" noValidate>
        <h2 className="text-lg font-extrabold">Text and colours</h2>
        {text("displayName", "Display name on reports", { max: 120, help: "Leave empty to use the agency name." })}
        <div className="grid gap-4 sm:grid-cols-2">
          {colour("primaryColor", "Primary colour", "Hex like #006f86. Must be dark enough to read on white (4.5 to 1).")}
          {colour("secondaryColor", "Secondary colour", "Hex, optional.")}
        </div>
        <Field id="contactLines" label="Contact lines" help="One per line, up to 5 lines of 120 characters. Shown in the report footer." error={errors.contactLines}>
          <textarea id="contactLines" rows={4} value={lines} onChange={(e) => setV((p) => ({ ...p, contactLines: e.target.value.split("\n").slice(0, 5) }))} aria-describedby={describedBy("contactLines", true, errors.contactLines)} className="mt-1 block w-full border-2 border-ink bg-paper p-2" />
        </Field>
        <Field id="introduction" label="Introduction" help="Shown at the top of the public report. Up to 1000 characters." error={errors.introduction}>
          <textarea id="introduction" rows={3} maxLength={1000} value={v.introduction} onChange={set("introduction")} aria-describedby={describedBy("introduction", true, errors.introduction)} className="mt-1 block w-full border-2 border-ink bg-paper p-2" />
        </Field>
        <Field id="footer" label="Footer text" help="Up to 500 characters." error={errors.footer}>
          <textarea id="footer" rows={3} maxLength={500} value={v.footer} onChange={set("footer")} aria-describedby={describedBy("footer", true, errors.footer)} className="mt-1 block w-full border-2 border-ink bg-paper p-2" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          {text("ctaLabel", "Call to action label", { max: 60 })}
          {text("ctaUrl", "Call to action address", { type: "url", max: 2048, help: "Starts with https://" })}
        </div>
        {formError && (
          <p role="alert" className="font-semibold text-fail">
            {formError}
          </p>
        )}
        <button type="submit" disabled={busy || !dirty} className={BTN_PRIMARY}>
          {busy ? "Saving..." : "Save report branding"}
        </button>
      </form>

      <Section id="preview-h" title="Preview of the report header and footer">
        <p className="mt-1 text-sm text-ink-soft">Shows your unsaved text. The logo preview uses the saved logo.</p>
        <div className="mt-3 border-2 border-ink p-4" data-testid="brand-preview">
          <div className="border-t-4 border-ink pt-3" style={bar ? { borderTopColor: bar } : undefined}>
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- stored logo preview */}
              {logo && <img src={`/api/branding/logo?v=${logo.version}`} alt="" className="h-12 w-auto max-w-40 object-contain" />}
              {previewName && <p className="font-extrabold">{previewName}</p>}
            </div>
            {v.introduction && <p className="mt-3">{v.introduction}</p>}
          </div>
          <p className="my-4 text-sm text-ink-soft">The audit report appears here, unchanged.</p>
          <div className="border-t-2 border-ink pt-3">
            {previewName && <p className="font-extrabold">{previewName}</p>}
            {v.contactLines.filter(Boolean).map((l, i) => (
              <p key={i} className="text-sm">
                {l}
              </p>
            ))}
            {v.ctaUrl && <p className="mt-2 inline-block border-2 border-ink px-4 py-2 font-semibold" style={bar ? { borderColor: bar } : undefined}>{v.ctaLabel || "Get in touch"}</p>}
            {v.footer && <p className="mt-2 text-sm text-ink-soft">{v.footer}</p>}
          </div>
        </div>
      </Section>
    </div>
  );
}
