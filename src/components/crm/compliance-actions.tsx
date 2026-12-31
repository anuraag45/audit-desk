"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BTN, BTN_PRIMARY } from "@/components/settings/ui";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api-client";

const DANGER = "inline-flex min-h-11 items-center justify-center bg-fail px-4 font-semibold text-white hover:opacity-90 disabled:opacity-60";

// Opt-out and personal data deletion for a prospect or lead. Neither action sends anything.
export default function ComplianceActions({ kind, id, name, erased }: { kind: "prospect" | "lead"; id: string; name: string; erased: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [dlg, setDlg] = useState<"optout" | "erase" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [domain, setDomain] = useState(true);
  const base = `/api/${kind}s/${id}`;
  const close = () => {
    setDlg(null);
    setError("");
  };

  async function optOut() {
    setBusy(true);
    const res = await apiFetch<{ cancelledFollowUps: number }>(`${base}/opt-out`, { method: "POST", body: { includeDomain: domain } });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    close();
    toast.success("Opt-out recorded. They are on the do-not-contact list.");
    router.refresh();
  }
  async function erase(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const confirmName = String(new FormData(e.currentTarget).get("confirmName") ?? "");
    setBusy(true);
    const res = await apiFetch(`${base}/erase`, { method: "POST", body: { confirmName, includeDomain: domain } });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    close();
    toast.success("Personal data erased. A minimal record and a do-not-contact entry remain.");
    router.refresh();
  }

  const domainBox = (
    <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
      <input type="checkbox" checked={domain} onChange={(e) => setDomain(e.target.checked)} className="size-5" />
      Also add the business website domain to the list
    </label>
  );

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {erased ? (
          <span className={`${BTN} opacity-60`} aria-disabled="true">Download their data</span>
        ) : (
          <a className={BTN} href={`/api/${kind}s/${id}/data-export`} download>Download their data (JSON)</a>
        )}
        <button type="button" className={BTN} disabled={erased} onClick={() => setDlg("optout")}>Record opt-out</button>
        <button type="button" className={`${BTN} !border-fail text-fail hover:!bg-fail hover:text-white`} disabled={erased} onClick={() => setDlg("erase")}>Delete personal data</button>
      </div>
      <Dialog open={dlg === "optout"} onClose={close} title="Record opt-out?" describedBy="oo-text">
        <p id="oo-text" className="mt-3 text-sm">
          Use this when <strong>{name}</strong> asked you to stop. Their email goes on the do-not-contact list, the status becomes do not contact, open follow-ups are cancelled and a note is added to the timeline. Nothing is sent.
        </p>
        <div className="mt-2">{domainBox}</div>
        {error && <p role="alert" className="mt-2 text-sm font-semibold text-fail">{error}</p>}
        <DialogActions>
          <button type="button" className={BTN} onClick={close}>Cancel</button>
          <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={optOut}>{busy ? "Recording..." : "Record opt-out"}</button>
        </DialogActions>
      </Dialog>
      <Dialog open={dlg === "erase"} onClose={close} title="Delete personal data?" describedBy="er-text">
        <form onSubmit={erase} className="mt-3 space-y-3">
          <p id="er-text" className="text-sm">
            This removes the contact name, email, phone, notes, communications, follow-ups and saved drafts of <strong>{name}</strong>. It cannot be undone. A minimal record stays, and a hashed email entry goes on the do-not-contact list so the person is not added again.
          </p>
          {domainBox}
          <label className="block text-sm font-semibold">
            Type the business name to confirm
            <input name="confirmName" required autoComplete="off" className="mt-1 block min-h-11 w-full border-2 border-ink bg-paper px-2 font-normal" />
          </label>
          {error && <p role="alert" className="text-sm font-semibold text-fail">{error}</p>}
          <DialogActions>
            <button type="button" className={BTN} onClick={close}>Cancel</button>
            <button disabled={busy} className={DANGER}>{busy ? "Deleting..." : "Delete personal data"}</button>
          </DialogActions>
        </form>
      </Dialog>
    </div>
  );
}
