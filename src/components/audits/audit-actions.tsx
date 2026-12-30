"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, type FormEvent, type ReactNode } from "react";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api-client";

export type ActionAudit = { status?: string; id: string; slug: string; businessName: string; url: string; vertical: string; speedState: string; shareState: "public" | "disabled" | "expired"; archived: boolean };

const BTN = "min-h-11 border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper disabled:opacity-60";
const PRIMARY = "min-h-11 bg-accent px-4 font-semibold text-white hover:bg-accent-strong disabled:opacity-60";
const DANGER = "min-h-11 bg-fail px-4 font-semibold text-white hover:opacity-90 disabled:opacity-60";

type Dlg =
  | { kind: "edit"; audit: ActionAudit }
  | { kind: "archive"; ids: string[]; label: string; publicCount: number }
  | { kind: "delete"; audit: ActionAudit }
  | null;

// The single place where audit actions call the API, report the result and refresh the page.
// Used by the audits table (rows and bulk) and by the audit detail page.
export function useAuditActions(onChanged?: () => void) {
  const router = useRouter();
  const toast = useToast();
  const [dlg, setDlg] = useState<Dlg>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [working, setWorking] = useState<string | null>(null);

  const close = useCallback(() => {
    setDlg(null);
    setError("");
  }, []);
  const changed = useCallback(() => {
    router.refresh();
    onChanged?.();
  }, [router, onChanged]);

  const patch = async (id: string, body: object) => apiFetch(`/api/audits/${id}`, { method: "PATCH", body });

  async function submitEdit(e: FormEvent<HTMLFormElement>, audit: ActionAudit) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    const res = await patch(audit.id, { businessName: String(f.get("businessName") ?? ""), vertical: String(f.get("vertical") ?? "") });
    setBusy(false);
    if (!res.ok) return setError(res.status === 400 ? "Enter a business name (up to 120 characters) and choose a type." : res.error);
    close();
    toast.success(`Saved ${String(f.get("businessName")).trim()}.`);
    changed();
  }

  async function submitArchive(ids: string[], alsoRevoke: boolean) {
    setBusy(true);
    const res = await apiFetch<{ updated: number }>("/api/audits/bulk", { method: "POST", body: { action: "archive", ids, alsoRevoke } });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    close();
    toast.success(`Archived ${res.data?.updated ?? 0} audit${res.data?.updated === 1 ? "" : "s"}. Leads and data are kept.`);
    changed();
  }

  async function submitDelete(e: FormEvent<HTMLFormElement>, audit: ActionAudit) {
    e.preventDefault();
    const confirmName = String(new FormData(e.currentTarget).get("confirmName") ?? "");
    setBusy(true);
    const res = await apiFetch(`/api/audits/${audit.id}`, { method: "DELETE", body: { confirmName } });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    close();
    toast.success(`Permanently deleted ${audit.businessName}.`);
    if (location.pathname.startsWith(`/dashboard/audits/${audit.id}`)) router.push("/dashboard/audits");
    else changed();
  }

  const actions = {
    edit: (audit: ActionAudit) => setDlg({ kind: "edit", audit }),
    archive: (audits: ActionAudit[]) =>
      setDlg({ kind: "archive", ids: audits.map((a) => a.id), label: audits.length === 1 ? audits[0].businessName : `${audits.length} audits`, publicCount: audits.filter((a) => a.shareState === "public").length }),
    remove: (audit: ActionAudit) => setDlg({ kind: "delete", audit }),
    async restore(ids: string[]) {
      const res = await apiFetch<{ updated: number }>("/api/audits/bulk", { method: "POST", body: { action: "restore", ids } });
      if (!res.ok) return toast.error(res.error);
      toast.success(`Restored ${res.data?.updated ?? 0} audit${res.data?.updated === 1 ? "" : "s"}.`);
      changed();
    },
    async rerun(audit: ActionAudit) {
      setWorking(audit.id);
      toast.info(`Re-running the audit for ${audit.businessName}. This can take up to a minute.`);
      const res = await apiFetch<{ id: string }>(`/api/audits/${audit.id}/rerun`, { method: "POST" });
      if (!res.ok || !res.data) {
        setWorking(null);
        return toast.error(res.error || "Could not re-run the audit.");
      }
      const speed = await apiFetch(`/api/audits/${res.data.id}/speed`, { method: "POST" });
      setWorking(null);
      if (speed.ok) toast.success("New audit saved with its speed test. The earlier audit is kept in the history.");
      else toast.error("New audit saved. The speed test could not be completed; retry it from the audit.");
      router.push(`/dashboard/audits/${res.data.id}`);
    },
    async retrySpeed(audit: ActionAudit) {
      setWorking(audit.id);
      toast.info("Running the speed test. This can take up to a minute.");
      const res = await apiFetch<{ speedState: string }>(`/api/audits/${audit.id}/speed`, { method: "POST" });
      setWorking(null);
      if (!res.ok) return toast.error(res.status === 409 ? "The speed test is already done." : res.error);
      if (res.data?.speedState === "done") toast.success("Speed test finished.");
      else toast.error("The speed test could not be completed. It is shown as could not verify.");
      changed();
    },
    async copyLink(slug: string) {
      try {
        await navigator.clipboard.writeText(`${location.origin}/r/${slug}`);
        toast.success("Report link copied.");
      } catch {
        toast.error("Could not copy. Open the report and copy the address from the browser.");
      }
    },
    print(slug: string) {
      // Print the public report through a hidden same-origin frame, so the page you are on stays put.
      const frame = document.createElement("iframe");
      frame.setAttribute("aria-hidden", "true");
      frame.tabIndex = -1;
      frame.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
      frame.src = `/r/${slug}`;
      frame.onload = () => {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
        setTimeout(() => frame.remove(), 60_000);
      };
      document.body.appendChild(frame);
    },
  };

  const dialogs: ReactNode = (
    <>
      <Dialog open={dlg?.kind === "edit"} onClose={close} title="Edit audit">
        {dlg?.kind === "edit" && (
          <form onSubmit={(e) => submitEdit(e, dlg.audit)} className="mt-3 space-y-3">
            <label className="block text-sm font-semibold">
              Business name
              <input name="businessName" required maxLength={120} defaultValue={dlg.audit.businessName} aria-describedby={error ? "dlg-error" : undefined} className="mt-1 block min-h-11 w-full border-2 border-ink bg-paper px-2 font-normal" />
            </label>
            <label className="block text-sm font-semibold">
              Type
              <select name="vertical" defaultValue={dlg.audit.vertical} className="mt-1 block min-h-11 w-full border-2 border-ink bg-paper px-2 font-normal">
                <option value="dental">Dental clinic</option>
                <option value="other">Other</option>
              </select>
            </label>
            <p className="text-sm text-ink-soft">The website address cannot be edited. Create a new audit for a different address.</p>
            {error && (
              <p id="dlg-error" role="alert" className="text-sm font-semibold text-fail">
                {error}
              </p>
            )}
            <DialogActions>
              <button type="button" onClick={close} className={BTN}>
                Cancel
              </button>
              <button disabled={busy} className={PRIMARY}>
                {busy ? "Saving..." : "Save"}
              </button>
            </DialogActions>
          </form>
        )}
      </Dialog>

      <Dialog open={dlg?.kind === "archive"} onClose={close} title="Archive audit?" describedBy="archive-text">
        {dlg?.kind === "archive" && <ArchiveBody dlg={dlg} busy={busy} error={error} onCancel={close} onConfirm={(r) => submitArchive(dlg.ids, r)} />}
      </Dialog>

      <Dialog open={dlg?.kind === "delete"} onClose={close} title="Delete permanently?" describedBy="delete-text">
        {dlg?.kind === "delete" && (
          <form onSubmit={(e) => submitDelete(e, dlg.audit)} className="mt-3 space-y-3">
            <p id="delete-text" className="text-sm">
              This permanently removes the audit for <strong>{dlg.audit.businessName}</strong>, its stored screenshots and its public report. It cannot be undone. It is refused while leads or later audits still refer to it.
            </p>
            <label className="block text-sm font-semibold">
              Type the business name to confirm
              <input name="confirmName" required autoComplete="off" aria-describedby={error ? "dlg-error" : "delete-text"} className="mt-1 block min-h-11 w-full border-2 border-ink bg-paper px-2 font-normal" />
            </label>
            {error && (
              <p id="dlg-error" role="alert" className="text-sm font-semibold text-fail">
                {error}
              </p>
            )}
            <DialogActions>
              <button type="button" onClick={close} className={BTN}>
                Cancel
              </button>
              <button disabled={busy} className={DANGER}>
                {busy ? "Deleting..." : "Delete permanently"}
              </button>
            </DialogActions>
          </form>
        )}
      </Dialog>
    </>
  );

  return { actions, dialogs, working };
}

function ArchiveBody({ dlg, busy, error, onCancel, onConfirm }: { dlg: Extract<Dlg, { kind: "archive" }>; busy: boolean; error: string; onCancel: () => void; onConfirm: (alsoRevoke: boolean) => void }) {
  const [revoke, setRevoke] = useState(false);
  return (
    <div className="mt-3 space-y-3">
      <p id="archive-text" className="text-sm">
        Archiving <strong>{dlg.label}</strong> hides it from the default list and from Overview counts. Nothing is deleted: leads, screenshots and history stay, and you can restore it at any time.
      </p>
      {dlg.publicCount > 0 && (
        <>
          <p className="text-sm">The public report link keeps working unless you also revoke it, because a client may already have it.</p>
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
            <input type="checkbox" checked={revoke} onChange={(e) => setRevoke(e.target.checked)} className="size-5" />
            Also revoke the public link
          </label>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm font-semibold text-fail">
          {error}
        </p>
      )}
      <DialogActions>
        <button type="button" onClick={onCancel} className={BTN}>
          Cancel
        </button>
        <button type="button" disabled={busy} onClick={() => onConfirm(revoke)} className={PRIMARY}>
          {busy ? "Archiving..." : "Archive"}
        </button>
      </DialogActions>
    </div>
  );
}
