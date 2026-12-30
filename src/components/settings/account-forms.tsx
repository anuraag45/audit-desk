"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useToast } from "@/components/ui/toast";
import { useUnsavedChanges } from "@/components/ui/use-unsaved-changes";
import { apiFetch } from "@/lib/client/api-client";
import { passwordProblems, passwordStrength } from "@/lib/password-policy";
import { BTN, BTN_PRIMARY, Field, FIELD, Section, describedBy } from "./ui";

const NOTICES: Record<string, { ok: boolean; text: string }> = {
  "password:ok": { ok: true, text: "Password changed. Every other session was signed out." },
  "password:wrong": { ok: false, text: "Current password is incorrect" },
  "password:mismatch": { ok: false, text: "The two new passwords do not match." },
  "password:weak": { ok: false, text: "Use 12 to 72 bytes for the new password." },
  "password:same": { ok: false, text: "The new password must be different from the current one." },
  "password:input": { ok: false, text: "Fill in every password field." },
  "password:rate": { ok: false, text: "Too many attempts. Try again in an hour." },
  "sessions:ok": { ok: true, text: "Every other session was signed out." },
};

// Result of a form post made without JavaScript: the server redirects here with a fixed result code.
// Read on the server render too, so the message is in the first HTML.
export function ResultNotice() {
  const sp = useSearchParams();
  const notice = NOTICES[`password:${sp.get("password")}`] ?? NOTICES[`sessions:${sp.get("sessions")}`];
  if (!notice) return null;
  return (
    <p role="status" className={`mb-6 max-w-2xl border-2 p-3 font-semibold ${notice.ok ? "border-pass text-pass" : "border-fail text-fail"}`}>
      {notice.text}
    </p>
  );
}

function DisplayNameForm({ initial }: { initial: string }) {
  const toast = useToast();
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [name, setName] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useUnsavedChanges(name !== saved);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await apiFetch("/api/settings/account", { method: "PATCH", body: { displayName: name } });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setSaved(name.trim());
    setName(name.trim());
    toast.success("Display name saved.");
    router.refresh();
  }
  return (
    <form onSubmit={submit} className="mt-3 space-y-3">
      <Field id="displayName" label="Display name" help="Shown in the account menu. Up to 60 characters." error={error}>
        <input id="displayName" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="name" aria-invalid={!!error} aria-describedby={describedBy("displayName", true, error)} className={FIELD} />
      </Field>
      <button type="submit" disabled={busy || name === saved} className={BTN_PRIMARY}>
        {busy ? "Saving..." : "Save display name"}
      </button>
    </form>
  );
}

// method=post + action: with JavaScript off (or before hydration) the browser posts the form itself and
// the server answers 303, so the passwords never appear in a URL.
function PasswordForm() {
  const toast = useToast();
  const [show, setShow] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const strength = passwordStrength(next);
  const problems = next ? passwordProblems(next, current) : [];
  const type = show ? "text" : "password";
  useUnsavedChanges(!!(current || next || again));

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    if (next !== again) return setError("The two new passwords do not match.");
    if (problems.length) return setError(problems.join(" "));
    setBusy(true);
    const res = await apiFetch("/api/settings/password", { method: "POST", body: { currentPassword: current, newPassword: next, confirmPassword: again } });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setCurrent("");
    setNext("");
    setAgain("");
    toast.success("Password changed. Every other session was signed out.");
  }

  return (
    <form method="post" action="/api/settings/password" onSubmit={submit} className="mt-3 space-y-3">
      <Field id="currentPassword" label="Current password">
        <input id="currentPassword" name="currentPassword" type={type} value={current} onChange={(e) => setCurrent(e.target.value)} required autoComplete="current-password" className={FIELD} />
      </Field>
      <Field id="newPassword" label="New password" help="12 to 72 bytes. A long phrase works well.">
        <input id="newPassword" name="newPassword" type={type} value={next} onChange={(e) => setNext(e.target.value)} required minLength={12} autoComplete="new-password" aria-describedby={describedBy("newPassword", true) + " pw-strength"} className={FIELD} />
      </Field>
      <p id="pw-strength" className="text-sm" aria-live="polite">
        Strength: <strong>{next ? strength.label : "Not entered yet"}</strong>
        {next && <span className="text-ink-soft"> ({strength.detail})</span>}
      </p>
      <Field id="confirmPassword" label="Repeat new password">
        <input id="confirmPassword" name="confirmPassword" type={type} value={again} onChange={(e) => setAgain(e.target.value)} required autoComplete="new-password" className={FIELD} />
      </Field>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="h-5 w-5" />
        Show passwords
      </label>
      {error && (
        <p role="alert" className="text-sm font-semibold text-fail">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className={BTN_PRIMARY}>
        {busy ? "Changing..." : "Change password"}
      </button>
    </form>
  );
}

function SessionsForm() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await apiFetch("/api/settings/sessions", { method: "POST", body: {} });
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast.success("Every other session was signed out.");
  }
  return (
    <form method="post" action="/api/settings/sessions" onSubmit={submit} className="mt-3">
      <button type="submit" disabled={busy} className={BTN}>
        {busy ? "Signing out..." : "Log out other sessions"}
      </button>
    </form>
  );
}

export function ProfileSection({ email, displayName }: { email: string; displayName: string }) {
  return (
    <Section id="profile-h" title="Profile">
      <p className="mt-2 text-sm text-ink-soft">Email (cannot be changed here)</p>
      <p className="break-all font-semibold">{email}</p>
      <DisplayNameForm initial={displayName} />
    </Section>
  );
}

// These two need no data, so the page renders them without waiting for the database. That keeps them in the
// first HTML the browser parses: with JavaScript off, content that streams in later stays hidden.
export function PasswordSection() {
  return (
    <Section id="password-h" title="Change password">
      <PasswordForm />
    </Section>
  );
}

export function SessionsSection() {
  return (
    <Section id="sessions-h" title="Sessions">
      <p className="mt-2">Signs out every browser except this one. Use it if you left yourself signed in somewhere else.</p>
      <SessionsForm />
    </Section>
  );
}
