"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BTN } from "@/components/settings/ui";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api-client";

// "Save as prospect" on an audit. One prospect per website: if it exists, the audit is linked to it.
export default function SaveAsProspect({ auditId }: { auditId: string }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    const res = await apiFetch<{ id: string; created: boolean }>("/api/prospects/from-audit", { method: "POST", body: { auditId } });
    setBusy(false);
    if (!res.ok || !res.data) return toast.error(res.error || "Could not save the prospect.");
    toast.success(res.data.created ? "Saved as a prospect." : "This website is already a prospect. The audit was linked to it.");
    router.push(`/dashboard/prospects/${res.data.id}`);
  }
  return (
    <button type="button" className={BTN} disabled={busy} onClick={go}>
      {busy ? "Saving..." : "Save as prospect"}
    </button>
  );
}
