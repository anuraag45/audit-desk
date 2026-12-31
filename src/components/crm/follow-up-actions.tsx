"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BTN, BTN_PRIMARY, FIELD } from "@/components/settings/ui";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api-client";
import { FOLLOW_UP_TYPES } from "@/lib/crm-constants";

type Mode = "complete" | "next" | "snooze" | "reschedule" | "cancel" | null;
export type FollowUpLink = { kind: "prospect" | "lead" | "audit"; id: string };

// Complete, snooze, reschedule and cancel for one open follow-up. Every action is a button with a text label.
export default function FollowUpActions({ id, label, timeZone, link }: { id: string; label: string; timeZone: string; link?: FollowUpLink }) {
  const router = useRouter();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = () => {
    setMode(null);
    setError("");
  };

  // After "Complete", the list refreshes only when the "Schedule next" step is closed, so that step is not unmounted
  // together with the follow-up it belongs to.
  const finishNext = () => {
    close();
    router.refresh();
  };

  async function send(body: object, ok: string) {
    setBusy(true);
    setError("");
    const res = await apiFetch<{ issues?: string[] }>(`/api/follow-ups/${id}`, { method: "PATCH", body });
    setBusy(false);
    if (!res.ok) return setError(res.status === 400 ? (res.data?.issues?.join(" ") ?? "Check the date, time and time zone.") : res.error);
    toast.success(ok);
    if (body && (body as { action?: string }).action === "complete" && link) {
      setMode("next");
      return;
    }
    close();
    router.refresh();
  }

  async function onNext(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!link) return;
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    const res = await apiFetch<{ issues?: string[] }>("/api/follow-ups", {
      method: "POST",
      body: { date: f.get("date"), time: f.get("time"), timeZone, type: f.get("type"), note: String(f.get("note") ?? ""), [`${link.kind}Id`]: link.id },
    });
    setBusy(false);
    if (!res.ok) return setError(res.status === 400 ? (res.data?.issues?.join(" ") ?? "Check the date and time.") : res.error);
    toast.success("Next follow-up scheduled.");
    finishNext();
  }

  const onComplete = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const log = String(new FormData(e.currentTarget).get("log") ?? "").trim();
    return send({ action: "complete", ...(log ? { log } : {}) }, "Marked done.");
  };
  const onReschedule = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    return send({ action: "reschedule", date: f.get("date"), time: f.get("time"), timeZone: String(f.get("timeZone") ?? "").trim() || undefined }, "Rescheduled.");
  };
  const onSnoozeCustom = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    return send({ action: "snooze", date: f.get("date"), time: f.get("time"), timeZone: timeZone }, "Snoozed.");
  };

  return (
    <div>
      <ul className="flex flex-wrap gap-2" aria-label={`Actions for ${label}`}>
        {(
          [
            ["complete", "Complete"],
            ["snooze", "Snooze"],
            ["reschedule", "Reschedule"],
            ["cancel", "Cancel"],
          ] as const
        ).map(([m, text]) => (
          <li key={m}>
            <button type="button" className={`${BTN} !min-h-11`} onClick={() => setMode(m)} aria-label={`${text} follow-up for ${label}`}>
              {text}
            </button>
          </li>
        ))}
      </ul>

      <Dialog open={mode === "complete"} onClose={() => mode === "complete" && close()} title="Complete follow-up">
        <form onSubmit={onComplete} className="mt-3 space-y-3">
          <label className="block text-sm font-semibold">
            Log what happened (optional)
            <textarea name="log" rows={3} maxLength={1000} className="mt-1 block w-full border-2 border-ink bg-paper p-2 font-normal" />
          </label>
          <p className="text-sm text-ink-soft">A note is added to the history of {label}. You can schedule the next follow-up right after.</p>
          {error && <p role="alert" className="text-sm font-semibold text-fail">{error}</p>}
          <DialogActions>
            <button type="button" className={BTN} onClick={close}>Close</button>
            <button disabled={busy} className={BTN_PRIMARY}>{busy ? "Saving..." : "Mark done"}</button>
          </DialogActions>
        </form>
      </Dialog>

      <Dialog open={mode === "next"} onClose={finishNext} title="Schedule next follow-up?">
        <form onSubmit={onNext} className="mt-3 space-y-3">
          <p className="text-sm">The follow-up for {label} is done. Pick a date for the next one, or skip. Times use {timeZone}.</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-sm font-semibold">Date<input name="date" type="date" required className={FIELD} /></label>
            <label className="block text-sm font-semibold">Time<input name="time" type="time" required defaultValue="09:00" className={FIELD} /></label>
          </div>
          <label className="block text-sm font-semibold">
            Type
            <select name="type" defaultValue="email" className={FIELD}>
              {FOLLOW_UP_TYPES.map((t) => (
                <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-semibold">
            Note (optional)
            <input name="note" maxLength={500} className={FIELD} />
          </label>
          {error && <p role="alert" className="text-sm font-semibold text-fail">{error}</p>}
          <DialogActions>
            <button type="button" className={BTN} onClick={finishNext}>Skip</button>
            <button disabled={busy} className={BTN_PRIMARY}>{busy ? "Saving..." : "Schedule next"}</button>
          </DialogActions>
        </form>
      </Dialog>

      <Dialog open={mode === "snooze"} onClose={close} title="Snooze follow-up">
        <div className="mt-3 space-y-3">
          <p className="text-sm">Push it later by:</p>
          <ul className="flex flex-wrap gap-2">
            {([[1, "1 day"], [3, "3 days"], [7, "1 week"]] as const).map(([days, text]) => (
              <li key={days}>
                <button type="button" disabled={busy} className={BTN} onClick={() => send({ action: "snooze", days }, `Snoozed for ${text}.`)}>
                  {text}
                </button>
              </li>
            ))}
          </ul>
          <form onSubmit={onSnoozeCustom} className="space-y-2 border-t-2 border-ink pt-3">
            <p className="text-sm font-semibold">Or until ({timeZone})</p>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-sm">Date<input name="date" type="date" required className={FIELD} /></label>
              <label className="block text-sm">Time<input name="time" type="time" required defaultValue="09:00" className={FIELD} /></label>
            </div>
            {error && <p role="alert" className="text-sm font-semibold text-fail">{error}</p>}
            <DialogActions>
              <button type="button" className={BTN} onClick={close}>Close</button>
              <button disabled={busy} className={BTN_PRIMARY}>Snooze until then</button>
            </DialogActions>
          </form>
        </div>
      </Dialog>

      <Dialog open={mode === "reschedule"} onClose={close} title="Reschedule follow-up">
        <form onSubmit={onReschedule} className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-sm font-semibold">Date<input name="date" type="date" required className={FIELD} /></label>
            <label className="block text-sm font-semibold">Time<input name="time" type="time" required defaultValue="09:00" className={FIELD} /></label>
          </div>
          <label className="block text-sm font-semibold">
            Time zone
            <input name="timeZone" defaultValue={timeZone} className={FIELD} />
          </label>
          {error && <p role="alert" className="text-sm font-semibold text-fail">{error}</p>}
          <DialogActions>
            <button type="button" className={BTN} onClick={close}>Close</button>
            <button disabled={busy} className={BTN_PRIMARY}>{busy ? "Saving..." : "Reschedule"}</button>
          </DialogActions>
        </form>
      </Dialog>

      <Dialog open={mode === "cancel"} onClose={close} title="Cancel follow-up?" describedBy="fc-text">
        <p id="fc-text" className="mt-3 text-sm">It is kept as cancelled and will not remind you again. A cancelled follow-up cannot be reopened; schedule a new one instead.</p>
        {error && <p role="alert" className="mt-2 text-sm font-semibold text-fail">{error}</p>}
        <DialogActions>
          <button type="button" className={BTN} onClick={close}>Keep it</button>
          <button type="button" disabled={busy} className={BTN_PRIMARY} onClick={() => send({ action: "cancel" }, "Cancelled.")}>
            {busy ? "Cancelling..." : "Cancel follow-up"}
          </button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
