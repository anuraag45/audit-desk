"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch } from "@/lib/client/api-client";

const BTN = "inline-flex min-h-11 items-center border-2 border-ink px-3 text-sm font-semibold hover:bg-ink hover:text-paper disabled:opacity-60";

/** Buttons for one schedule. Run now uses the same service as the daily cron. */
export function ScheduleActions({ id, state, due, name }: { id: string; state: string; due: boolean; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function call(label: string, url: string, method: string, body?: unknown) {
    setBusy(true);
    setMsg(`${label}...`);
    const r = await apiFetch<{ outcome?: string; note?: string }>(url, { method, body });
    setBusy(false);
    if (!r.ok) {
      setMsg(r.data && (r.data as { error?: string }).error ? String((r.data as { error?: string }).error) : r.error);
      router.refresh();
      return;
    }
    setMsg(r.data?.outcome === "duplicate" ? "This slot already had an audit. Nothing new was created." : `${label}: done.`);
    router.refresh();
  }

  if (state === "cancelled") return <p className="text-sm text-ink-soft">Cancelled. Its history is kept.</p>;
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {state === "active" && (
          <button type="button" className={BTN} disabled={busy} onClick={() => call("Running", `/api/schedules/${id}/run`, "POST")}>
            Run now<span className="sr-only"> for {name}</span>
          </button>
        )}
        {state === "active" && (
          <button type="button" className={BTN} disabled={busy} onClick={() => call("Pausing", `/api/schedules/${id}`, "PATCH", { action: "pause" })}>
            Pause<span className="sr-only"> {name}</span>
          </button>
        )}
        {state === "paused" && (
          <button type="button" className={BTN} disabled={busy} onClick={() => call("Resuming", `/api/schedules/${id}`, "PATCH", { action: "resume" })}>
            Resume<span className="sr-only"> {name}</span>
          </button>
        )}
        <button
          type="button"
          className={BTN}
          disabled={busy}
          onClick={() => {
            if (window.confirm(`Cancel the schedule for ${name}? Its history stays and the audits it made are kept. A cancelled schedule cannot be resumed.`)) void call("Cancelling", `/api/schedules/${id}`, "PATCH", { action: "cancel" });
          }}
        >
          Cancel schedule<span className="sr-only"> for {name}</span>
        </button>
      </div>
      <p role="status" className="mt-1 text-sm">
        {msg || (due ? "Due now." : "")}
      </p>
    </div>
  );
}

/** Create a schedule for one audit (used on the audit page). */
export function CreateSchedule({ auditId, timeZone }: { auditId: string; timeZone: string }) {
  const router = useRouter();
  const [frequency, setFrequency] = useState("monthly");
  const [everyDays, setEveryDays] = useState(30);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await apiFetch<{ error?: string }>("/api/schedules", { method: "POST", body: { auditId, frequency, ...(frequency === "custom" ? { everyDays } : {}) } });
    setBusy(false);
    if (!r.ok) return setMsg(r.data?.error ?? r.error);
    router.push("/dashboard/schedules");
  }

  return (
    <form onSubmit={create} className="mt-3 flex flex-wrap items-end gap-3">
      <label className="text-sm font-semibold">
        How often
        <select value={frequency} onChange={(e) => setFrequency(e.target.value)} className="mt-1 block min-h-11 border-2 border-ink bg-paper px-3 text-base font-normal">
          <option value="weekly">Every week</option>
          <option value="monthly">Every month</option>
          <option value="custom">Every N days</option>
        </select>
      </label>
      {frequency === "custom" && (
        <label className="text-sm font-semibold">
          Days between runs (7 to 90)
          <input type="number" min={7} max={90} value={everyDays} onChange={(e) => setEveryDays(Number(e.target.value))} className="mt-1 block min-h-11 w-32 border-2 border-ink bg-paper px-3 text-base font-normal" />
        </label>
      )}
      <button type="submit" disabled={busy} className={BTN}>
        Schedule re-audits
      </button>
      <p role="status" className="basis-full text-sm">
        {msg || `Runs on or after the due day in ${timeZone}, at the next daily job. No time of day is promised.`}
      </p>
    </form>
  );
}
