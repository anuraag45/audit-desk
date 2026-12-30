"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BTN, BTN_PRIMARY, FIELD } from "@/components/settings/ui";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client/api-client";

type Mode = "complete" | "snooze" | "reschedule" | "cancel" | null;

// Complete, snooze, reschedule and cancel for one open follow-up. Every action is a button with a text label.
export default function FollowUpActions({ id, label, timeZone }: { id: string; label: string; timeZone: string }) {
  const router = useRouter();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = () => {
    setMode(null);
    setError("");
  };

  async function send(body: object, ok: string) {
    setBusy(true);
    setError("");
    const res = await apiFetch<{ issues?: string[] }>(`/api/follow-ups/${id}`, { method: "PATCH", body });
    setBusy(false);
    if (!res.ok) return setError(res.status === 400 ? (res.data?.issues?.join(" ") ?? "Check the date, time and time zone.") : res.error);
    close();
    toast.success(ok);
    router.refresh();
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

      <Dialog open={mode === "complete"} onClose={close} title="Complete follow-up">
        <form onSubmit={onComplete} className="mt-3 space-y-3">
          <label className="block text-sm font-semibold">
            Log what happened (optional)
            <textarea name="log" rows={3} maxLength={1000} className="mt-1 block w-full border-2 border-ink bg-paper p-2 font-normal" />
          </label>
          <p className="text-sm text-ink-soft">A note is added to the history of {label}. You can schedule the next follow-up from its page.</p>
          {error && <p role="alert" className="text-sm font-semibold text-fail">{error}</p>}
          <DialogActions>
            <button type="button" className={BTN} onClick={close}>Close</button>
            <button disabled={busy} className={BTN_PRIMARY}>{busy ? "Saving..." : "Mark done"}</button>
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
