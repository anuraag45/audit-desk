"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// Creates the public before/after link. It is created switched on; nothing is sent anywhere, the owner shares the address.
export default function CreateLink({ a, b }: { a: string; b: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function create() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/comparisons", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ a, b }) }).catch(() => null);
    if (!res || !res.ok) {
      const body = res ? ((await res.json().catch(() => null)) as { error?: string } | null) : null;
      setError(body?.error ?? "Could not create the link. Check your connection and try again.");
      setBusy(false);
      return;
    }
    router.refresh();
    setBusy(false);
  }
  return (
    <div>
      <button type="button" onClick={create} disabled={busy} className="inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper disabled:opacity-60">
        Create a public before and after link
      </button>
      <p className="mt-1 text-sm text-ink-soft">The page has its own address, separate from the audit reports. It shows no private notes. You can turn it off, set an expiry, revoke or regenerate it.</p>
      <p role="alert" className="mt-1 font-semibold text-fail">
        {error}
      </p>
    </div>
  );
}
