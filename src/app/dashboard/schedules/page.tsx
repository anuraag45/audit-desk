import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ScheduleActions } from "@/components/schedules/schedule-actions";
import { getAgencyTimeZone } from "@/lib/agency";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { listSchedules, type ScheduleView } from "@/lib/services/schedules";

export const metadata: Metadata = { title: "Schedules | Audit Desk" };

const FREQ = (s: ScheduleView) => (s.frequency === "weekly" ? "Every week" : s.frequency === "monthly" ? "Every month" : `Every ${s.everyDays} days`);
const STATUS: Record<string, string> = { never: "Not run yet", success: "Last run succeeded", retrying: "Last run failed, will retry", failed: "Last run failed, gave up" };

async function Content() {
  if (!(await getSession())) redirect("/login");
  await connectDb();
  const [list, tz] = await Promise.all([listSchedules(), getAgencyTimeZone()]);
  const configured = !!process.env.CRON_SECRET?.trim();
  const day = (iso: string, zone = tz) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: zone }).format(new Date(iso));
  const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(new Date(iso));
  const due = list.filter((s) => s.due);
  const live = list.filter((s) => s.state !== "cancelled");
  const cancelled = list.filter((s) => s.state === "cancelled");

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-extrabold">Scheduled re-audits</h1>
        <p className="mt-2 max-w-prose text-ink-soft">
          A schedule audits the same website again every week, every month or every N days and keeps each result in the audit history. Create one from an audit page.
        </p>
      </header>

      <section aria-labelledby="how-h" className="max-w-3xl border-2 border-ink p-4">
        <h2 id="how-h" className="text-lg font-extrabold">
          When schedules run
        </h2>
        <p className="mt-2">
          A schedule is due on a calendar day in its time zone. It runs <strong>within the day it is due or later, not at a precise time</strong>. The free Vercel plan runs one job a day, and Vercel says it may start anywhere within the scheduled UTC hour. At most 3 schedules run per job; the rest run the next day, or when you press Run now.
        </p>
        <p className="mt-2" data-testid="cron-status">
          {configured ? "Automatic daily runs are configured (CRON_SECRET is set)." : "Automatic runs are not configured here: CRON_SECRET is not set. Use Run now below."}
        </p>
      </section>

      <section aria-labelledby="due-h">
        <h2 id="due-h" className="text-lg font-extrabold">
          Due now ({due.length})
        </h2>
        {due.length === 0 ? (
          <p className="mt-2">Nothing is due.</p>
        ) : (
          <ul className="mt-3 list-none divide-y divide-ink/30 border-y-2 border-ink p-0">
            {due.map((s) => (
              <li key={s.id} className="grid gap-3 py-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center" data-testid="due-row">
                <div>
                  <p className="font-semibold">
                    <Link href={`/dashboard/audits/${s.auditId}`} className="underline underline-offset-4">
                      {s.businessName}
                    </Link>
                  </p>
                  <p className="text-sm text-ink-soft">
                    {FREQ(s)}. Due since {day(s.nextRunAt, s.timeZone)}.{s.retryCount > 0 ? ` Attempt ${s.retryCount + 1} of ${s.maxRetries + 1} pending.` : ""}
                  </p>
                </div>
                <ScheduleActions id={s.id} state={s.state} due name={s.businessName} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="all-h">
        <h2 id="all-h" className="text-lg font-extrabold">
          All schedules ({live.length})
        </h2>
        {live.length === 0 ? (
          <p className="mt-2">
            No schedules yet. Open an audit and use &ldquo;Schedule re-audits&rdquo;, or go to <Link href="/dashboard/audits" className="font-semibold underline underline-offset-4">Audits</Link>.
          </p>
        ) : (
          <ul className="mt-3 list-none space-y-4 p-0">
            {live.map((s) => (
              <li key={s.id} className="border-2 border-ink p-4" data-testid="schedule-row">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="break-words text-lg font-extrabold">{s.businessName}</h3>
                  <span className="border-2 border-ink px-2 text-sm font-bold">{s.state === "paused" ? "Paused" : "Active"}</span>
                </div>
                <p className="break-all text-sm text-ink-soft">{s.url}</p>
                <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                  <div><dt className="text-ink-soft">Frequency</dt><dd className="font-semibold">{FREQ(s)}</dd></div>
                  <div><dt className="text-ink-soft">Time zone</dt><dd className="font-semibold">{s.timeZone}</dd></div>
                  <div><dt className="text-ink-soft">Next due</dt><dd className="font-semibold">On or after {day(s.nextRunAt, s.timeZone)}</dd></div>
                  <div><dt className="text-ink-soft">Last run</dt><dd className="font-semibold">{s.lastRunAt ? when(s.lastRunAt) : "Never"} ({STATUS[s.lastStatus] ?? s.lastStatus})</dd></div>
                  {s.lastError && <div className="sm:col-span-2"><dt className="text-ink-soft">Last error</dt><dd className="break-words font-semibold">{s.lastError}</dd></div>}
                </dl>
                <div className="mt-3">
                  <ScheduleActions id={s.id} state={s.state} due={s.due} name={s.businessName} />
                </div>
                <History s={s} when={when} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {cancelled.length > 0 && (
        <section aria-labelledby="cx-h">
          <h2 id="cx-h" className="text-lg font-extrabold">
            Cancelled ({cancelled.length})
          </h2>
          <ul className="mt-2 list-disc pl-5 text-sm">
            {cancelled.map((s) => (
              <li key={s.id}>
                {s.businessName}, {FREQ(s).toLowerCase()}, {s.history.length} runs kept in history.
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function History({ s, when }: { s: ScheduleView; when: (iso: string) => string }) {
  if (s.history.length === 0) return <p className="mt-3 text-sm text-ink-soft">No runs yet.</p>;
  return (
    <details className="mt-3">
      <summary className="min-h-11 cursor-pointer py-2 font-semibold">History ({s.history.length})</summary>
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">Run history of {s.businessName}, newest first</caption>
        <thead>
          <tr className="border-b-2 border-ink">
            <th scope="col" className="py-1 pr-3">Run at</th>
            <th scope="col" className="py-1 pr-3">Result</th>
            <th scope="col" className="py-1 pr-3">Started by</th>
            <th scope="col" className="py-1">Note</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink/30">
          {s.history.map((h, i) => (
            <tr key={i}>
              <td className="py-1 pr-3">{when(h.at)}</td>
              <td className="pr-3">
                {h.status === "success" ? "Succeeded" : h.status === "retry" ? "Failed, will retry" : "Failed, gave up"}
                {h.auditId && (
                  <>
                    {" "}
                    <Link href={`/dashboard/audits/${h.auditId}`} className="underline underline-offset-4">
                      Open audit
                    </Link>
                  </>
                )}
              </td>
              <td className="pr-3">{h.trigger === "manual" ? "Run now" : "Daily job"}</td>
              <td className="break-words">{h.note || "None"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

export default function SchedulesPage() {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <Content />
    </Suspense>
  );
}
