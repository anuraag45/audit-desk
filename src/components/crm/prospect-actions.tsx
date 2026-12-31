"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BTN, BTN_PRIMARY } from "@/components/settings/ui";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api-client";

const DANGER = "inline-flex min-h-11 items-center justify-center bg-fail px-4 font-semibold text-white hover:opacity-90 disabled:opacity-60";

type Dlg = "archive" | "delete" | "convert" | null;

// Archive, restore, convert and permanent delete of one prospect. Each destructive step is confirmed.
export default function ProspectActions({ id, name, archived, leadId, doNotContact }: { id: string; name: string; archived: boolean; leadId: string | null; doNotContact: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [dlg, setDlg] = useState<Dlg>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cascade, setCascade] = useState(false);
  const close = () => {
    setDlg(null);
    setError("");
    setCascade(false);
  };

  async function archive(next: boolean) {
    setBusy(true);
    const res = await apiFetch(`/api/prospects/${id}`, { method: "PATCH", body: { archived: next } });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    close();
    toast.success(next ? `Archived ${name}. Nothing was deleted.` : `Restored ${name}.`);
    router.refresh();
  }
  async function convert() {
    setBusy(true);
    const res = await apiFetch<{ leadId: string }>(`/api/prospects/${id}/convert`, { method: "POST" });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast.success(`${name} is now a lead.`);
    router.push(`/dashboard/leads/${res.data?.leadId}`);
  }
  async function remove(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const confirmName = String(new FormData(e.currentTarget).get("confirmName") ?? "");
    setBusy(true);
    const res = await apiFetch(`/api/prospects/${id}`, { method: "DELETE", body: { confirmName, cascade } });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast.success(`Permanently deleted ${name}.`);
    router.push("/dashboard/prospects");
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {leadId ? (
          <a className={BTN} href={`/dashboard/leads/${leadId}`}>
            Open lead
          </a>
        ) : (
          !archived &&
          !doNotContact && (
            <button type="button" className={BTN_PRIMARY} onClick={() => setDlg("convert")}>
              Convert to lead
            </button>
          )
        )}
        {archived ? (
          <>
            <button type="button" className={BTN} disabled={busy} onClick={() => archive(false)}>
              Restore
            </button>
            <button type="button" className={`${BTN} !border-fail text-fail hover:!bg-fail hover:text-white`} onClick={() => setDlg("delete")}>
              Delete permanently
            </button>
          </>
        ) : (
          <button type="button" className={BTN} onClick={() => setDlg("archive")}>
            Archive
          </button>
        )}
      </div>
      {error && !dlg && (
        <p role="alert" className="mt-2 text-sm font-semibold text-fail">
          {error}
        </p>
      )}

      <Dialog open={dlg === "archive"} onClose={close} title="Archive prospect?" describedBy="pa-text">
        <p id="pa-text" className="mt-3 text-sm">
          Archiving <strong>{name}</strong> hides it from the default list and from Overview counts. Notes, communications and follow-ups are kept, and you can restore it at any time.
        </p>
        {error && <p role="alert" className="mt-2 text-sm font-semibold text-fail">{error}</p>}
        <DialogActions>
          <button type="button" className={BTN} onClick={close}>Cancel</button>
          <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => archive(true)}>
            {busy ? "Archiving..." : "Archive"}
          </button>
        </DialogActions>
      </Dialog>

      <Dialog open={dlg === "convert"} onClose={close} title="Convert to lead?" describedBy="pc-text">
        <p id="pc-text" className="mt-3 text-sm">
          This creates a lead for <strong>{name}</strong> with the contact details you entered, and marks the prospect converted. The prospect stays linked and its history stays on this page. Overview counts it once, as the lead.
        </p>
        {error && <p role="alert" className="mt-2 text-sm font-semibold text-fail">{error}</p>}
        <DialogActions>
          <button type="button" className={BTN} onClick={close}>Cancel</button>
          <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={convert}>
            {busy ? "Converting..." : "Convert to lead"}
          </button>
        </DialogActions>
      </Dialog>

      <Dialog open={dlg === "delete"} onClose={close} title="Delete permanently?" describedBy="pd-text">
        <form onSubmit={remove} className="mt-3 space-y-3">
          <p id="pd-text" className="text-sm">
            This permanently removes <strong>{name}</strong>. It cannot be undone. It is refused while communications or follow-ups exist, unless you choose to delete them too.
          </p>
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
            <input type="checkbox" checked={cascade} onChange={(e) => setCascade(e.target.checked)} className="size-5" />
            Delete prospect and its history
          </label>
          <label className="block text-sm font-semibold">
            Type the business name to confirm
            <input name="confirmName" required autoComplete="off" className="mt-1 block min-h-11 w-full border-2 border-ink bg-paper px-2 font-normal" />
          </label>
          {error && <p role="alert" className="text-sm font-semibold text-fail">{error}</p>}
          <DialogActions>
            <button type="button" className={BTN} onClick={close}>Cancel</button>
            <button disabled={busy} className={DANGER}>{busy ? "Deleting..." : "Delete permanently"}</button>
          </DialogActions>
        </form>
      </Dialog>
    </div>
  );
}
