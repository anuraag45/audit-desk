"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api-client";

export const NOTIFICATIONS_CHANGED = "ad:notifications-changed";

export default function MarkReadButtons(props: { mode: "all"; disabled?: boolean } | { mode: "one"; id: string; label: string }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    const res = await apiFetch("/api/notifications/read", { method: "POST", body: props.mode === "all" ? { all: true } : { id: props.id } });
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    if (props.mode === "all") toast.success("All notifications marked read.");
    router.refresh();
  }
  const disabled = busy || (props.mode === "all" && props.disabled);
  return (
    <button type="button" onClick={run} disabled={disabled} className="inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper disabled:opacity-60">
      {props.mode === "all" ? "Mark all read" : "Mark read"}
      {props.mode === "one" && <span className="sr-only">: {props.label}</span>}
    </button>
  );
}
