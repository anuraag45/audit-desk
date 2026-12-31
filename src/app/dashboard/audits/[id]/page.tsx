import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import SharePanel from "@/components/audits/share-panel";
import DetailActions from "@/components/audits/detail-actions";
import NotesEditor from "@/components/audits/notes-editor";
import { StatusPill } from "@/components/audits/status-pill";
import { StatusChip } from "@/components/report/status-chip";
import ExtendedResults from "@/components/audits/extended-results";
import { CreateSchedule } from "@/components/schedules/schedule-actions";
import { ScheduledAudit } from "@/models/ScheduledAudit";
import ReportAnalytics from "@/components/audits/report-analytics";
import { auditAnalytics } from "@/lib/analytics/queries";
import { getAgencyTimeZone } from "@/lib/agency";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { checkView, speedPhase } from "@/lib/report/journey";
import { getAuditDetail } from "@/lib/queries/audit-detail";
import { objectIdSchema } from "@/lib/schemas";
import { toRichChecks } from "@/lib/audit-v2/adapter";
import { withPsiDefaults } from "@/lib/audit-v2/psi-metrics";
import { readExtended } from "@/lib/audit-v2/types";
import { Audit } from "@/models/Audit";

export const metadata: Metadata = { title: "Audit | Audit Desk" };

const TYPE_LABEL: Record<string, string> = { dental: "Dental clinic", other: "Other" };
const ORDER = ["meta", "crawl", "schema", "speed", "contact"];

async function Content({ params }: { params: Promise<{ id: string }> }) {
  // Real auth check here as well as in the layout and the API routes.
  if (!(await getSession())) redirect("/login");
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) notFound();

  await connectDb();
  const [a, tz, analytics] = await Promise.all([getAuditDetail(id.data), getAgencyTimeZone(), auditAnalytics(id.data).catch(() => null)]);
  if (!a) notFound();
  // Phase 3 extended results live beside the legacy checks and are read separately (the detail query drops them).
  const ext = await Audit.findById(id.data).select("extended extendedAt scoreVersion auditScore coverage psiMetrics psiMetricsDesktop checks createdAt psi.fetchedAt").lean<{ extended?: unknown; extendedAt?: Date; scoreVersion?: string; auditScore?: number; coverage?: number; psiMetrics?: unknown; psiMetricsDesktop?: unknown; checks: never[]; createdAt: Date; psi?: { fetchedAt?: string } | null } | null>();

  const hasSchedule = !!(await ScheduledAudit.exists({ auditId: id.data, liveFor: { $exists: true } }));
  const isCompetitor = !!(await Audit.exists({ _id: id.data, competitorOf: { $exists: true } }));
  const when = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(d);
  const day = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: tz }).format(d);
  const phase = speedPhase(a.speedState, a.ageMs);
  const views = ORDER.map((cid) => checkView(cid, a.checks.find((c) => c.id === cid), phase));
  const publicOk = a.share.label === "public";
  const actionAudit = { status: a.status, id: a.id, slug: a.slug, businessName: a.businessName, url: a.url, vertical: a.vertical, speedState: a.speedState, shareState: a.share.label, archived: a.archivedAt !== null };
  const h2 = "text-lg font-extrabold";

  return (
    <div className="space-y-8">
      <header>
        <h1 className="break-words text-2xl font-extrabold">
          {a.businessName}
          {a.archivedAt && <span className="ml-3 border-2 border-ink px-2 align-middle text-sm font-semibold">Archived</span>}
        </h1>
        <p className="mt-1 break-all text-ink-soft">{a.url}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <StatusPill kind="audit" value={a.status} />
          <StatusPill kind="speed" value={a.speedState} />
        </div>
      </header>

      <section aria-labelledby="actions-h">
        <h2 id="actions-h" className="sr-only">
          Actions
        </h2>
        <DetailActions audit={actionAudit} />
      </section>

      <nav aria-label="More about this audit" className="flex flex-wrap gap-2">
        <Link href={`/dashboard/audits/${a.id}/pages`} className="inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper">
          Pages of this site
        </Link>
        <Link href={`/dashboard/audits/${a.id}/competitors`} className="inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper">
          Competitors
        </Link>
        <Link href={`/print/audits/${a.id}/report`} className="inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper">
          Internal report
        </Link>
      </nav>

      <section aria-labelledby="info-h">
        <h2 id="info-h" className={h2}>
          Business and audit
        </h2>
        <dl className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {[
            ["Business name", a.businessName],
            ["Type", TYPE_LABEL[a.vertical] ?? a.vertical],
            ["Website address", a.url],
            ["Address after redirects", a.finalUrl || "Not recorded"],
            ["Created", when(a.createdAt)],
            ["Last updated", when(a.updatedAt)],
          ].map(([k, v]) => (
            <div key={k} className="border-t border-ink/30 pt-2">
              <dt className="text-sm text-ink-soft">{k}</dt>
              <dd className="break-all font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="checks-h">
        <h2 id="checks-h" className={h2}>
          Checks
        </h2>
        <p className="mt-1 text-sm text-ink-soft">&ldquo;Could not verify&rdquo; means we could not tell. It is never counted as a failure.</p>
        <ul className="mt-3 divide-y divide-ink/30 border-y-2 border-ink">
          {views.map((v) => (
            <li key={v.id} className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">{v.title}</h3>
                <StatusChip state={v.state} />
              </div>
              <p className="mt-1 text-sm">
                <span className="font-semibold">Evidence: </span>
                {v.evidence}
              </p>
              {v.showAdvice && v.recommendation && (
                <p className="mt-1 text-sm">
                  <span className="font-semibold">Recommendation: </span>
                  {v.recommendation}
                  {v.service && <span className="text-ink-soft"> Service: {v.service}.</span>}
                </p>
              )}
            </li>
          ))}
        </ul>
      </section>

      {ext && (
        <ExtendedResults
          v={{
            id: a.id,
            checks: readExtended(ext.extended),
            legacy: toRichChecks({ checks: ext.checks, createdAt: ext.createdAt, psi: ext.psi }),
            extendedAt: ext.extendedAt ? ext.extendedAt.toISOString() : null,
            score: { value: typeof ext.auditScore === "number" ? ext.auditScore : null, coverage: typeof ext.coverage === "number" ? ext.coverage : null, version: ext.scoreVersion ?? null },
            psiMetrics: withPsiDefaults(ext.psiMetrics),
            psiDesktop: withPsiDefaults(ext.psiMetricsDesktop),
            when: (iso) => when(new Date(iso)),
          }}
        />
      )}

      <section aria-labelledby="sched-h">
        <h2 id="sched-h" className={h2}>
          Scheduled re-audits
        </h2>
        {hasSchedule ? (
          <p className="mt-2">
            This audit has a schedule. <Link href="/dashboard/schedules" className="font-semibold underline underline-offset-4">Open schedules</Link> to pause, run or cancel it.
          </p>
        ) : a.status === "complete" && !isCompetitor && !a.archivedAt ? (
          <CreateSchedule auditId={a.id} timeZone={tz} />
        ) : (
          <p className="mt-2 text-ink-soft">Only finished, active audits of your own prospects can be scheduled.</p>
        )}
      </section>

      <section aria-labelledby="speed-h">
        <h2 id="speed-h" className={h2}>
          Mobile speed
        </h2>
        <p className="mt-2">
          PageSpeed performance score:{" "}
          {a.speedScore === null ? <span className="font-semibold text-ink-soft">Not recorded</span> : <strong className="font-display text-2xl">{a.speedScore}</strong>}
          {a.speedScore !== null && <span className="text-ink-soft"> out of 100</span>}
        </p>
        <p className="mt-1 text-sm text-ink-soft">
          {a.speedScore === null
            ? "No score is stored for this audit (the speed test has not produced one). Largest Contentful Paint and the other measurements are in the speed check evidence above when available."
            : "A single simulated mobile test (lab data) that can vary between runs. Largest Contentful Paint is in the speed check evidence above."}
        </p>
      </section>

      <section aria-labelledby="shot-h">
        <h2 id="shot-h" className={h2}>
          Screenshot
        </h2>
        {!a.hasFinalShot ? (
          <p className="mt-2 text-ink-soft">No screenshot was stored for this audit.</p>
        ) : publicOk ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- served by the existing report screenshot route; next/image would re-encode it */}
            <img src={`/r/${a.slug}/screenshot?kind=final`} alt={`Stored screenshot of ${a.businessName}`} loading="lazy" decoding="async" className="mt-2 max-h-96 w-auto max-w-full border-2 border-ink" />
          </>
        ) : (
          <p className="mt-2 text-ink-soft">A screenshot is stored. It is not shown here while the public report link is off, because it is served through that link.</p>
        )}
      </section>

      <section aria-labelledby="history-h">
        <h2 id="history-h" className={h2}>
          History
        </h2>
        {a.history.length <= 1 ? (
          <p className="mt-2 text-ink-soft">This is the only audit of this website. Re-audit to start a history.</p>
        ) : (
          <ol className="mt-2 divide-y divide-ink/30 border-y-2 border-ink">
            {a.history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
                {h.id === a.id ? (
                  <span aria-current="true" className="font-semibold">
                    {day(h.createdAt)} (this audit)
                  </span>
                ) : (
                  <Link href={`/dashboard/audits/${h.id}`} className="font-semibold underline underline-offset-2">
                    {day(h.createdAt)}
                  </Link>
                )}
                <span>
                  {h.passCount} pass, {h.failCount} fail, {h.unknownCount} could not verify
                </span>
                <span>Speed score: {h.speedScore === null ? "Not recorded" : h.speedScore}</span>
                {h.archived && <span className="border border-ink px-1">Archived</span>}
                {h.id !== a.id && h.status !== "failed" && a.status !== "failed" && (
                  <Link href={`/dashboard/audits/compare?a=${h.id}&b=${a.id}`} className="underline underline-offset-2">
                    Compare with this audit
                  </Link>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section aria-labelledby="leads-h">
        <h2 id="leads-h" className={h2}>
          Linked leads
        </h2>
        {a.leads.length === 0 ? (
          <p className="mt-2 text-ink-soft">No enquiries have come from this report yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-ink/30 border-y-2 border-ink">
            {a.leads.map((l) => (
              <li key={l.id} className="py-2 text-sm">
                <span className="font-semibold">{l.contactName}</span> ({l.email}), status {l.status}, {day(l.createdAt)}.{" "}
                <Link href="/dashboard/leads" className="underline underline-offset-2">
                  Open leads
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="share-h">
        <h2 id="share-h" className={h2}>
          Public report
        </h2>
        <SharePanel id={a.id} businessName={a.businessName} slug={a.slug} label={a.share.label} revoked={a.share.revoked} expiresAt={a.share.expiresAt ? a.share.expiresAt.toISOString() : null} timeZone={tz} />
        {a.archivedAt && a.share.label === "public" && <p className="mt-1 text-sm text-ink-soft">This audit is archived, but its public link still works because it was not revoked.</p>}
      </section>

      <section aria-labelledby="analytics-h">
        <h2 id="analytics-h" className={h2}>
          Report views (estimates)
        </h2>
        {analytics ? <ReportAnalytics data={analytics} timeZone={tz} /> : <p className="mt-2 text-ink-soft">Report analytics could not be loaded. Reload the page to try again.</p>}
      </section>

      <section aria-labelledby="notes-h">
        <h2 id="notes-h" className="sr-only">
          Notes
        </h2>
        <NotesEditor id={a.id} initial={a.privateNotes} />
      </section>
    </div>
  );
}

export default function AuditDetailPage({ params }: PageProps<"/dashboard/audits/[id]">) {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <Content params={params} />
    </Suspense>
  );
}
