"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { safeNextPath } from "@/lib/safe-redirect";

// Visible labels (placeholders vanish while typing) and 44 px tall fields, like the report's form.
const INPUT = "mt-1 block min-h-11 w-full rounded border-2 border-ink bg-paper px-3 py-2 text-base font-normal";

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
    }).catch(() => null);
    if (!res) {
      // No response (offline, server down): say so and let the user retry. Before, the button stayed on "Signing in..." forever.
      setError("Could not reach the server. Check your connection and try again.");
      setBusy(false);
      return;
    }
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
      <label className="block font-medium">
        Email
        <input name="email" type="email" required autoComplete="username" className={INPUT} />
      </label>
      <label className="block font-medium">
        Password
        <input name="password" type="password" required autoComplete="current-password" className={INPUT} />
      </label>
      {error && <p role="alert" className="border-2 border-fail p-3 text-base font-semibold text-fail">{error}</p>}
      <button disabled={busy} className="min-h-11 rounded bg-black px-4 py-2 text-base font-semibold text-white disabled:opacity-50">
        {busy ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}
