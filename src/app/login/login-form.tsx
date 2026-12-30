"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { safeNextPath } from "@/lib/safe-redirect";

const FORM_ERRORS: Record<string, string> = {
  invalid: "Invalid email or password",
  input: "Enter your email and password.",
  rate: "Too many attempts. Try again later.",
};

// Works without JavaScript: the form posts to /api/auth/login-form (method=post), which answers 303.
// Once hydrated, the same form is upgraded to a fetch so the page does not reload.
export default function LoginForm({ next, errorCode }: { next: string; errorCode: string }) {
  const router = useRouter();
  const [error, setError] = useState(FORM_ERRORS[errorCode] ?? "");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
    });
    if (res.ok) {
      router.push(safeNextPath(next));
      router.refresh();
      return;
    }
    setError((await res.json().catch(() => null))?.error ?? "Something went wrong");
    setBusy(false);
  }

  return (
    <form method="post" action="/api/auth/login-form" onSubmit={onSubmit} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      <input name="email" type="email" required placeholder="Email" aria-label="Email" autoComplete="username" className="rounded border p-2" />
      <input name="password" type="password" required placeholder="Password" aria-label="Password" autoComplete="current-password" className="rounded border p-2" />
      {error && <p role="alert" className="text-sm font-semibold text-fail">{error}</p>}
      <button disabled={busy} className="rounded bg-black p-2 text-white disabled:opacity-50">
        {busy ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}
