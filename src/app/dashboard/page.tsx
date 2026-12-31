import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ColumnChart, HorizontalBars } from "@/components/charts/bars";
import { siteAnalytics } from "@/lib/analytics/queries";
import { GroupError, Metric } from "@/components/overview/metric";
import { statusLabel } from "@/lib/crm-constants";
import { getAgencyTimeZone, DEFAULT_TIME_ZONE } from "@/lib/agency";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import {
  METRIC_DEFINITIONS as DEF,
  countAllAudits,
  getAuditActivity,
  getAuditMetrics,
  getFollowUpOverview,
  getLeadMetrics,
  getProspectMetrics,
  getRecentActivity,
  getRecentAudits,
  getRecentLeads,
  parseRange,
  type OverviewRange,
} from "@/lib/overview";

export const metadata: Metadata = { title: "Overview | Audit Desk" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const dateTime = (d: Date, tz: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(d);
const day = (d: Date, tz: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: tz }).format(d);
const STATUS_TEXT: Record<string, string> = { complete: "Complete", failed: "Failed", pending: "Pending" };

// Run one query group. A failure is logged and becomes null, so only that group shows an error.
async function safe<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    console.error(`overview ${label} failed`, err);
    return null;
  }
}

type Ctx = { range: OverviewRange; includeArchived: boolean; tz: string; retryHref: string };

function FilterForm({ range, includeArchived, tz }: Omit<Ctx, "retryHref">) {
  return (
    <form method="get" className="flex flex-wrap items-end gap-3 border-2 border-ink p-3" aria-label="Date range">
      <label className="block text-sm">
        <span className="block font-semibold">Range</span>
        <select name="range" defaultValue={range.preset} className="mt-1 min-h-11 border-2 border-ink bg-paper px-2">
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="90d">Last 90 days</option>
          <option value="month">This month</option>
          <option value="all">All time</option>
          <option value="custom">Custom dates</option>
        </select>
      </label>
      <label className="block text-sm">
        <span className="block font-semibold">From (custom)</span>
        <input type="date" name="from" defaultValue={range.fromInput} className="mt-1 min-h-11 border-2 border-ink bg-paper px-2" />
      </label>
      <label className="block text-sm">
        <span className="block font-semibold">To (custom)</span>
        <input type="date" name="to" defaultValue={range.toInput} className="mt-1 min-h-11 border-2 border-ink bg-paper px-2" />
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" name="archived" value="1" defaultChecked={includeArchived} className="h-5 w-5" />
        Include archived audits
      </label>
      <button className="min-h-11 bg-accent px-4 font-semibold text-white hover:bg-accent-strong">Apply</button>
      <Link href="/dashboard" className="inline-flex min-h-11 items-center px-2 text-sm underline underline-offset-2">
        Reset
      </Link>
      <p className="basis-full text-sm text-ink-soft">
        Showing {range.label}. Days and months follow the {tz === DEFAULT_TIME_ZONE ? "UTC" : tz} time zone.
      </p>
    </form>
  );
}

async function AuditGroup({ range, includeArchived, tz, retryHref }: Ctx) {
  const m = await safe("audits", () => getAuditMetrics(range, includeArchived, tz));
  if (!m) return <GroupError title="Audit counts" retryHref={retryHref} />;
  return (
    <section aria-labelledby="audits-h">
      <h2 id="audits-h" className="text-lg font-extrabold">
        Audits
      </h2>
      <ul className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Metric label="Audits in range" value={m.total} definition={DEF.total} />
        <Metric label="Completed" value={m.completed} definition={DEF.completed} />
        <Metric label="Failed" value={m.failed} definition={DEF.failed} />
        <Metric label="Pending" value={m.pending} definition={DEF.pending} />
        <Metric label="This month" value={m.thisMonth} definition={DEF.thisMonth} />
      </ul>
    </section>
  );
}

async function LeadGroup({ range, retryHref }: Ctx) {
  const m = await safe("leads", () => getLeadMetrics(range));
  if (!m) return <GroupError title="Lead counts" retryHref={retryHref} />;
  const { won, denominator } = m.conversion;
  return (
    <section aria-labelledby="leads-h">
      <h2 id="leads-h" className="text-lg font-extrabold">
        Leads
      </h2>
      <p className="text-sm text-ink-soft">Enquiries from public reports. These are separate from the audit counts above and are not added to them.</p>
      <ul className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Metric label="Leads in range" value={m.total} definition={DEF.leads} />
        <Metric label="New" value={m.new} definition={DEF.new} />
        <Metric label="Contacted" value={m.contacted} definition={DEF.contacted} />
        <Metric label="Qualified or later" value={m.qualified + m.proposal_sent + m.negotiation} note="Qualified, proposal sent, negotiation" definition="Leads in the range that are qualified, have a proposal sent, or are in negotiation." />
        <Metric label="Won" value={m.won} definition={DEF.won} />
        <Metric label="Lost" value={m.lost} definition={DEF.lost} />
        <Metric
          label="Conversion"
          value={denominator === 0 ? "No data" : `${Math.round((won / denominator) * 1000) / 10}%`}
          note={denominator === 0 ? "No lead has moved past new" : `${won} won of ${denominator}`}
          definition={DEF.conversion}
        />
      </ul>
      {m.total > 0 && (
        <div className="mt-4 max-w-xl">
          <h3 className="text-base font-extrabold">Leads by status</h3>
          <HorizontalBars
            title="Leads by status"
            rows={m.byStatus.map((r) => ({ label: statusLabel(r.status), count: r.count }))}
          />
        </div>
      )}
    </section>
  );
}

async function PipelineGroup({ range, retryHref }: Ctx) {
  const r = await safe("pipeline", async () => {
    const leads = await getLeadMetrics(range);
    return getProspectMetrics(range, leads.total);
  });
  if (!r) return <GroupError title="Prospect counts" retryHref={retryHref} />;
  return (
    <section aria-labelledby="pros-h">
      <h2 id="pros-h" className="text-lg font-extrabold">
        Prospects and pipeline
      </h2>
      <p className="text-sm text-ink-soft">A prospect that became a lead is counted once, as the lead.</p>
      <ul className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Metric label="Prospects" value={r.prospects} definition={DEF.prospects} />
        <Metric label="Active leads" value={r.leads} definition={DEF.leads} />
        <Metric label="In pipeline" value={r.pipeline} note={`${r.prospects} prospects + ${r.leads} leads`} definition={DEF.pipeline} />
      </ul>
      {r.prospects === 0 && (
        <p className="mt-2 text-ink-soft">
          No prospects in this range. <Link className="underline" href="/dashboard/prospects/new">Add one</Link> or save an audit as a prospect.
        </p>
      )}
    </section>
  );
}

async function ReportViewsGroup({ range, retryHref }: Ctx) {
  const a = await safe("report views", () => siteAnalytics(range.from, range.to));
  if (!a) return <GroupError title="Report views" retryHref={retryHref} />;
  return (
    <section aria-labelledby="rv-h">
      <h2 id="rv-h" className="text-lg font-extrabold">
        Public report views (estimates)
      </h2>
      <p className="text-sm text-ink-soft">Approximate figures. Bots and your own previews are left out where they can be recognised. These do not say who viewed a report.</p>
      <ul className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Metric label="Views (est.)" value={a.totalViews} definition={DEF.reportViews} />
        <Metric label="Unique views (est.)" value={a.approxUniqueViews} definition={DEF.reportUnique} />
        <Metric label="Enquiries" value={a.enquiries} definition={DEF.reportEnquiries} />
        <Metric label="Enquiries per unique view (est.)" value={a.conversion === null ? "No data" : `${Math.round(a.conversion * 1000) / 10}%`} note={a.conversion === null ? "No counted views yet" : `${a.enquiries} of ${a.approxUniqueViews}`} definition={DEF.reportConversion} />
      </ul>
    </section>
  );
}

async function FollowUpGroup({ tz, retryHref }: Ctx) {
  const f = await safe("follow-ups", () => getFollowUpOverview(tz));
  if (!f) return <GroupError title="Follow-ups" retryHref={retryHref} />;
  return (
    <section aria-labelledby="fu-h">
      <h2 id="fu-h" className="text-lg font-extrabold">
        Follow-ups
      </h2>
      <ul className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Metric label="Overdue follow-ups" value={f.overdue} definition={DEF.overdue} />
        <Metric label="Due today" value={f.dueToday} definition={DEF.dueToday} />
      </ul>
      <h3 className="mt-4 text-base font-extrabold">Upcoming</h3>
      {f.upcoming.length === 0 ? (
        <p className="mt-1 text-ink-soft">
          No upcoming follow-ups. <Link className="underline" href="/dashboard/follow-ups">Open follow-ups</Link>.
        </p>
      ) : (
        <ul className="mt-1 max-w-xl divide-y divide-ink/30 border-y-2 border-ink">
          {f.upcoming.map((u) => (
            <li key={u.id} className="py-2 text-sm">
              <Link className="font-semibold underline underline-offset-2" href={u.href}>
                {u.label}
              </Link>
              <p className="text-ink-soft">
                {u.type}, {dateTime(u.effectiveDueAt, u.timeZone)} ({u.timeZone})
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

async function ActivityChart({ range, includeArchived, tz, retryHref }: Ctx) {
  const activity = await safe("chart", () => getAuditActivity(range, includeArchived, tz));
  if (!activity) return <GroupError title="The audit chart" retryHref={retryHref} />;
  const { unit, buckets } = activity;
  const hasData = buckets.some((b) => b.count > 0);
  return (
    <section aria-labelledby="chart-h">
      <h2 id="chart-h" className="text-lg font-extrabold">
        Audits per {unit}
      </h2>
      {hasData ? (
        <div className="mt-2 max-w-3xl">
          <ColumnChart title={`Audits per ${unit}`} buckets={buckets} unitLabel={unit === "day" ? "Day" : "Month"} />
        </div>
      ) : (
        <p className="mt-2 text-ink-soft">No audits in this range.</p>
      )}
    </section>
  );
}

async function RecentGroup({ includeArchived, tz, retryHref }: Ctx) {
  const recent = await safe("recent", () => Promise.all([getRecentAudits(includeArchived), getRecentLeads(), getRecentActivity()]));
  if (!recent) return <GroupError title="Recent items" retryHref={retryHref} />;
  const [audits, leads, activity] = recent;
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <section aria-labelledby="ra-h">
        <h2 id="ra-h" className="text-lg font-extrabold">
          Recent audits
        </h2>
        {audits.length === 0 ? (
          <p className="mt-2 text-ink-soft">No audits yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-ink/30 border-y-2 border-ink">
            {audits.map((a) => (
              <li key={a.slug} className="py-2">
                <a className="font-semibold underline underline-offset-2" href={`/r/${a.slug}`}>
                  {a.businessName}
                </a>
                <p className="break-all text-sm text-ink-soft">{a.url}</p>
                <p className="text-sm">
                  {STATUS_TEXT[a.status as string] ?? a.status}, speed {a.speedState}. {day(a.createdAt as Date, tz)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="rl-h">
        <h2 id="rl-h" className="text-lg font-extrabold">
          Recent leads
        </h2>
        {leads.length === 0 ? (
          <p className="mt-2 text-ink-soft">No enquiries yet. They appear when a visitor asks for help from a public report.</p>
        ) : (
          <ul className="mt-2 divide-y divide-ink/30 border-y-2 border-ink">
            {leads.map((l) => (
              <li key={l.id} className="py-2">
                <Link className="font-semibold underline underline-offset-2" href={`/dashboard/leads/${l.id}`}>
                  {l.contactName}
                </Link>
                <p className="text-sm text-ink-soft">{l.businessName ?? "Audit no longer available"}</p>
                <p className="text-sm">
                  Status: {l.status}. {day(l.createdAt, tz)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="act-h">
        <h2 id="act-h" className="text-lg font-extrabold">
          Recent activity
        </h2>
        {activity.length === 0 ? (
          <p className="mt-2 text-ink-soft">Nothing recorded yet. New audits and enquiries show up here.</p>
        ) : (
          <ul className="mt-2 divide-y divide-ink/30 border-y-2 border-ink">
            {activity.map((a) => (
              <li key={String(a._id)} className="py-2 text-sm">
                <p>{a.summary as string}</p>
                <p className="text-ink-soft">{dateTime(a.createdAt as Date, tz)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Skeleton() {
  return <div aria-busy="true" className="h-28 bg-paper-2"><span className="sr-only">Loading</span></div>;
}

async function Content({ searchParams }: { searchParams: Promise<SP> }) {
  // The real auth check lives here, not only in the layout or the proxy.
  const session = await getSession();
  if (!session) redirect("/login");
  const sp = await searchParams;

  let tz = DEFAULT_TIME_ZONE;
  let hasAudits = true;
  try {
    await connectDb();
    [tz, hasAudits] = await Promise.all([getAgencyTimeZone(), countAllAudits().then((n) => n > 0)]);
  } catch (err) {
    console.error("overview setup failed", err);
    return <GroupError title="The overview" retryHref="/dashboard" />;
  }
  const range = parseRange({ range: one(sp.range), from: one(sp.from), to: one(sp.to) }, tz);
  const includeArchived = one(sp.archived) === "1";
  const qs = new URLSearchParams();
  for (const k of ["range", "from", "to", "archived"] as const) {
    const v = one(sp[k]);
    if (v) qs.set(k, v);
  }
  const ctx: Ctx = { range, includeArchived, tz, retryHref: `/dashboard${qs.size ? `?${qs}` : ""}` };

  if (!hasAudits) {
    return (
      <div className="border-2 border-ink p-6">
        <h2 className="text-xl font-extrabold">Run your first audit</h2>
        <p className="mt-2 max-w-prose text-ink-soft">Nothing to show yet. Audit a website and its results, leads and activity will appear here.</p>
        <Link href="/dashboard/audits/new" className="mt-4 inline-flex min-h-11 items-center bg-accent px-4 font-semibold text-white hover:bg-accent-strong">
          New audit
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <FilterForm range={range} includeArchived={includeArchived} tz={tz} />
      <Suspense fallback={<Skeleton />}>
        <AuditGroup {...ctx} />
      </Suspense>
      <Suspense fallback={<Skeleton />}>
        <ActivityChart {...ctx} />
      </Suspense>
      <Suspense fallback={<Skeleton />}>
        <LeadGroup {...ctx} />
      </Suspense>
      <Suspense fallback={<Skeleton />}>
        <PipelineGroup {...ctx} />
      </Suspense>
      <Suspense fallback={<Skeleton />}>
        <ReportViewsGroup {...ctx} />
      </Suspense>
      <Suspense fallback={<Skeleton />}>
        <FollowUpGroup {...ctx} />
      </Suspense>
      <Suspense fallback={<Skeleton />}>
        <RecentGroup {...ctx} />
      </Suspense>
      <section aria-labelledby="qa-h">
        <h2 id="qa-h" className="text-lg font-extrabold">
          Quick actions
        </h2>
        <ul className="mt-2 flex flex-wrap gap-3">
          <li>
            <Link href="/dashboard/audits/new" className="inline-flex min-h-11 items-center bg-accent px-4 font-semibold text-white hover:bg-accent-strong">
              New audit
            </Link>
          </li>
          <li>
            <Link href="/dashboard/leads" className="inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper">
              View leads
            </Link>
          </li>
          <li>
            <Link href="/dashboard/prospects/new" className="inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper">
              Add prospect
            </Link>
          </li>
          <li>
            <Link href="/dashboard/follow-ups" className="inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper">
              Follow-ups
            </Link>
          </li>
        </ul>
      </section>
    </div>
  );
}

export default function OverviewPage({ searchParams }: PageProps<"/dashboard">) {
  return (
    <>
      <h1 className="text-2xl font-extrabold">Overview</h1>
      <div className="mt-4">
        <Suspense fallback={<Skeleton />}>
          <Content searchParams={searchParams} />
        </Suspense>
      </div>
    </>
  );
}
