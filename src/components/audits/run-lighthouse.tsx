"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// Extra PageSpeed runs (desktop, or mobile with accessibility and best-practices categories).
export default function RunLighthouse({ id, hasDesktop }: { id: string; hasDesktop: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"" | "mobile" | "desktop">("");
  const [message, setMessage] = useState("");

  async function run(strategy: "mobile" | "desktop") {
    setBusy(strategy);
    setMessage("");
    try {
      const res = await fetch(`/api/audits/${id}/lighthouse`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ strategy }) });
      if (!res.ok) {
        const b = (await res.json().catch(() => null)) as { error?: string } | null;
        setMessage(b?.error ?? `The run failed (HTTP ${res.status}).`);
      } else {
        setMessage(strategy === "mobile" ? "Saved. Re-run the extended checks to use the new accessibility numbers." : "Saved.");
        router.refresh();
      }
    } catch {
      setMessage("The request failed. Check your connection and try again.");
    }
    setBusy("");
  }

  const btn = "inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper disabled:opacity-60";
  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn} disabled={busy !== ""} onClick={() => run("desktop")}>
          {hasDesktop ? "Re-run desktop PageSpeed" : "Run desktop PageSpeed"}
        </button>
        <button type="button" className={btn} disabled={busy !== ""} onClick={() => run("mobile")}>
          Run mobile PageSpeed with accessibility
        </button>
      </div>
      <p role="status" className="mt-2 text-sm">
        {busy ? "Working. PageSpeed can take up to 45 seconds." : message}
      </p>
    </div>
  );
}
