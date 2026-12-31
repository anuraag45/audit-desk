"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// Starts the extended checks (one page request plus one http:// request) and reloads the page data.
export default function RunExtended({ id, hasResults }: { id: string; hasResults: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "working" | "error">("idle");
  const [message, setMessage] = useState("");

  async function run() {
    setState("working");
    setMessage("");
    try {
      const res = await fetch(`/api/audits/${id}/extended`, { method: "POST" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setState("error");
        setMessage(body?.error ?? `The extended checks failed (HTTP ${res.status}).`);
        return;
      }
      setState("idle");
      router.refresh();
    } catch {
      setState("error");
      setMessage("The request failed. Check your connection and try again.");
    }
  }

  return (
    <div className="mt-3">
      <button type="button" onClick={run} disabled={state === "working"} className="inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper disabled:opacity-60">
        {hasResults ? "Re-run extended checks" : "Run extended checks"}
      </button>
      <p role="status" className="mt-2 text-sm">
        {state === "working" && "Working. This reads the home page and its http:// address once each."}
        {state === "error" && <span className="font-semibold">{message}</span>}
      </p>
    </div>
  );
}
