"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { safeNextPath } from "@/lib/safe-redirect";

// No signup link or route exists on purpose: the admin is created by scripts/seed-admin.ts only.
export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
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
      // ?next= comes from the session-expired dialog; only same-site dashboard paths are accepted.
      router.push(safeNextPath(new URLSearchParams(window.location.search).get("next")));
      router.refresh();
      return;
    }
    setError((await res.json().catch(() => null))?.error ?? "Something went wrong");
    setBusy(false);
  }

  return (
    <main className="mx-auto mt-24 max-w-sm p-6">
      <h1 className="mb-6 text-2xl font-semibold">Sign in</h1>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <input name="email" type="email" required placeholder="Email" autoComplete="username" className="rounded border p-2" />
        <input name="password" type="password" required placeholder="Password" autoComplete="current-password" className="rounded border p-2" />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button disabled={busy} className="rounded bg-black p-2 text-white disabled:opacity-50">
          {busy ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </main>
  );
}
