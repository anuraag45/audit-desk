"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { InfoTip } from "@/components/ui/tooltip";
import { apiFetch } from "@/lib/client/api-client";

export type ShareProps = {
  id: string;
  businessName: string;
  slug: string;
  label: "public" | "disabled" | "expired";
  revoked: boolean;
  expiresAt: string | null;
  timeZone: string;
  /** Defaults to the audit report. The before/after link reuses this panel with its own endpoint and address. */
  apiPath?: string;
  publicPath?: string;
  noun?: string;
};
type ShareView = { slug: string; label: ShareProps["label"]; revokedAt: string | null; expiresAt: string | null };

const BTN = "inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper disabled:opacity-60";
const DANGER = "inline-flex min-h-11 items-center bg-fail px-4 font-semibold text-white hover:opacity-90 disabled:opacity-60";

// datetime-local wants "YYYY-MM-DDTHH:mm" in the viewer's own zone. Expiry itself is stored in UTC.
const toLocalInput = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");

export default function SharePanel(p: ShareProps) {
  const router = useRouter();
  const toast = useToast();
  const [s, setS] = useState({ slug: p.slug, label: p.label, revoked: p.revoked, expiresAt: p.expiresAt });
  const [expiry, setExpiry] = useState(toLocalInput(p.expiresAt));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dlg, setDlg] = useState<"regenerate" | "revoke" | null>(null);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const apiPath = p.apiPath ?? `/api/audits/${p.id}/share`;
  const publicBase = p.publicPath ?? "/r/";
  const noun = p.noun ?? "report";
  const url = () => `${location.origin}${publicBase}${s.slug}`;
  const live = s.label === "public";

  const apply = (v: ShareView) => setS({ slug: v.slug, label: v.label, revoked: !!v.revokedAt, expiresAt: v.expiresAt });

  async function call(path: "PATCH" | "POST", body: object, ok: string) {
    setBusy(true);
    setError("");
    const res = await apiFetch<{ share: ShareView }>(apiPath, { method: path, body });
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error);
      return false;
    }
    apply(res.data.share);
    setExpiry(toLocalInput(res.data.share.expiresAt));
    toast.success(ok);
    router.refresh();
    return true;
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url());
      toast.success(`${noun[0].toUpperCase()}${noun.slice(1)} link copied.`);
    } catch {
      toast.error("Could not copy. Select the link in the field and copy it by hand.");
    }
  }
  const nativeShare = () => navigator.share({ title: `${noun === "report" ? "Website audit" : "Website improvements"}: ${p.businessName}`, url: url() }).catch(() => undefined);
  const printReport = () => {
    // Opens the public page; the print dialog is the browser's. This is "print or save as PDF", not a download.
    const w = window.open(`${publicBase}${s.slug}`, "_blank", "noopener");
    if (!w) toast.info("Open the report, then use your browser's Print command.");
  };
  async function saveExpiry() {
    if (!expiry) return setError("Pick a date and time, or use Clear expiry.");
    await call("PATCH", { expiresAt: new Date(expiry).toISOString() }, "Expiry saved.");
  }

  const status = s.label === "public" ? "On" : s.label === "expired" ? "Expired" : s.revoked ? "Revoked" : "Off";
  const fmt = (iso: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: p.timeZone }).format(new Date(iso));

  return (
    <div className="mt-3 space-y-4">
      <p>
        Public link: <strong>{status}</strong>.{" "}
        {s.label === "public" && (s.expiresAt ? `It stops working on ${fmt(s.expiresAt)} (${p.timeZone}).` : "It has no expiry.")}
        {s.label === "disabled" && (noun === "report" ? "Visitors see a not found page, and the screenshot and enquiry form stop working too." : "Visitors see a not found page, and its screenshots stop working too.")}
        {s.label === "expired" && "Visitors see a not found page."}
      </p>

      <div className="flex flex-wrap gap-2">
        {live && (
          <>
            <button type="button" className={BTN} onClick={copy}>
              Copy link
            </button>
            <a className={BTN} href={`${publicBase}${s.slug}`} target="_blank" rel="noreferrer">
              {`Open ${noun}`}<span className="sr-only"> (opens in a new tab)</span>
            </a>
            <a className={BTN} href={`${publicBase}${s.slug}`} target="_blank" rel="noreferrer">
              Preview as visitor<span className="sr-only"> (opens in a new tab)</span>
            </a>
            {canShare && (
              <button type="button" className={BTN} onClick={nativeShare}>
                Share...
              </button>
            )}
            <button type="button" className={BTN} onClick={printReport}>
              Print or save as PDF
            </button>
          </>
        )}
        {!s.revoked && (
          <button type="button" className={BTN} disabled={busy} onClick={() => call("PATCH", { enabled: s.label === "disabled" }, s.label === "disabled" ? "Public link turned on." : "Public link turned off.")}>
            {s.label === "disabled" ? "Turn link on" : "Turn link off"}
          </button>
        )}
      </div>

      <div>
        <label htmlFor="share-expiry" className="flex items-center gap-1 text-sm font-semibold">
          Expiry (optional)
          <InfoTip label="About expiry">The link stops working at this time in your browser&apos;s time zone. The check happens when someone opens the report, so no background job is needed.</InfoTip>
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input id="share-expiry" type="datetime-local" value={expiry} onChange={(e) => setExpiry(e.target.value)} className="min-h-11 border-2 border-ink bg-paper px-2" />
          <button type="button" className={BTN} disabled={busy || !expiry} onClick={saveExpiry}>
            Save expiry
          </button>
          <button type="button" className={BTN} disabled={busy || !s.expiresAt} onClick={() => call("PATCH", { expiresAt: null }, "Expiry cleared.")}>
            Clear expiry
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" className={BTN} disabled={busy} onClick={() => setDlg("regenerate")}>
          Regenerate link
        </button>
        {!s.revoked && (
          <button type="button" className={`${BTN} !border-fail text-fail hover:!bg-fail hover:text-white`} disabled={busy} onClick={() => setDlg("revoke")}>
            Revoke link
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="font-semibold text-fail">
          {error}
        </p>
      )}

      <Dialog open={dlg === "regenerate"} onClose={() => setDlg(null)} title="Regenerate the public link?" describedBy="regen-desc">
        <p id="regen-desc" className="mt-3">
          {`The ${noun} gets a new address`} and the old address stops working immediately. Anyone holding the old link will see a not found page. The link is switched on if it was off.
        </p>
        <DialogActions>
          <button type="button" className={BTN} onClick={() => setDlg(null)}>
            Cancel
          </button>
          <button
            type="button"
            className="inline-flex min-h-11 items-center bg-accent px-4 font-semibold text-white hover:bg-accent-strong"
            onClick={async () => {
              await call("POST", { action: "regenerate" }, "New link created. The old link no longer works.");
              setDlg(null);
            }}
          >
            Regenerate
          </button>
        </DialogActions>
      </Dialog>
      <Dialog open={dlg === "revoke"} onClose={() => setDlg(null)} title="Revoke the public link?" describedBy="revoke-desc">
        <p id="revoke-desc" className="mt-3">
          {noun === "report" ? "The report, its screenshot and its enquiry form stop working for everyone." : "The page and its screenshots stop working for everyone."} A revoked link cannot be turned back on. Use Regenerate to make a new one later.
        </p>
        <DialogActions>
          <button type="button" className={BTN} onClick={() => setDlg(null)}>
            Cancel
          </button>
          <button
            type="button"
            className={DANGER}
            onClick={async () => {
              await call("POST", { action: "revoke" }, "Public link revoked.");
              setDlg(null);
            }}
          >
            Revoke
          </button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
