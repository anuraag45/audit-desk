import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { ColumnChart } from "@/components/charts/bars";
import { SvgBars } from "@/components/charts/svg-bars";
import { GroupError, Metric } from "@/components/overview/metric";
import { DEFAULT_TIME_ZONE, getAgencyTimeZone } from "@/lib/agency";
import { NO_CURRENCY, parts, type Analytics, type Ratio } from "@/lib/analytics/dashboard";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { LEAD_STATUSES, prospectStatusLabel, statusLabel } from "@/lib/crm-constants";
import { parseRange, type OverviewRange } from "@/lib/overview";

export const metadata: Metadata = { title: "Analytics | Audit Desk" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
type Ctx = { range: OverviewRange; tz: string; retryHref: string };

const pct = (r: Ratio) => (r.rate === null ? "No data" : `${Math.round(r.rate * 100)}%`);
const frac = (r: Ratio, what: string) => (r.denominator === 0 ? `No ${what} in this range` : `${r.numerator} of ${r.denominator}`);
const fmtMoney = (n: number, currency: string) => {
  const plain = n.toLocaleString("en-GB", { maximumFractionDigits: 2 });
  if (currency === NO_CURRENCY) return plain;
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
  } catch {
    return `${plain} ${currency}`; // not a real ISO code: show it as typed
  }
};

const DEF = {
  audits: "Audits you created in the range that are not archived. Competitor audits are not counted.",
  failures: "Checks with the result 'needs attention' across finished audits created in the range. 'Could not verify' is never counted as a failure.",
  response: "Of the prospects and leads with an outbound message logged in the range, the share with an inbound reply logged after their first outbound message. Replies logged after the range ends are not counted.",
  prospectToLead: "Prospects created in the range that are now converted, divided by all prospects created in the range.",
  leadToWon: "Leads created in the range that are won, divided by leads that moved past 'New'. Same definition as the Overview.",
  winRate: "Won leads divided by won plus lost leads, among leads created in the range. Leads still open are not in it.",
  followUp: "Follow-ups that fell due in the range and are in the past, that you marked done, divided by all of those that were not cancelled.",
  improvements: "For re-audits created in the range, what the Compare page finds against the previous audit: checks resolved and new problems. It is what the checks found, not a business result.",
} as const;

async function load<K extends keyof Analytics>(key: K, ctx: Ctx): Promise<Analytics[K] | null> {
  try {
    return (await parts(ctx.range, ctx.tz)[key]()) as Analytics[K];
  } catch (err) {
    console.error(`analytics ${key} failed`, err);
    return null;
  }
}

function Block({ id, title, intro, children }: { id: string; title: string; intro?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="text-xl font-extrabold">{title}</h2>
      {intro && <p className="max-w-prose text-sm text-ink-soft">{intro}</p>}
      {children}
    </section>
  );
}
const Grid = ({ children }: { children: ReactNode }) => <ul className="grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 lg:grid-cols-4">{children}</ul>;
const Empty = ({ children }: { children: ReactNode }) => <p className="border-2 border-dashed border-ink p-4">{children}</p>;

async function AuditsBlock(ctx: Ctx) {
  const [m, activity, f, ind] = await Promise.all([load("audits", ctx), load("activity", ctx), load("failures", ctx), load("industries", ctx)]);
  if (!m || !activity || !f || !ind) return <GroupError title="Audits" retryHref={ctx.retryHref} />;
  return (
    <>
      <Block id="vol-h" title="Audit volume" intro="Audits you created in the range, by day or month.">
        <Grid>
          <Metric label="Audits created" value={m.total} definition={DEF.audits} />
          <Metric label="Finished" value={m.completed} definition="Audits whose scan finished." />
          <Metric label="Failed" value={m.failed} definition="Audits whose scan could not be completed." />
        </Grid>
        {m.total === 0 ? <Empty>No audits in this range.</Empty> : <ColumnChart title="Audits created" buckets={activity.buckets} unitLabel={activity.unit === "day" ? "Day" : "Month"} />}
      </Block>
      <Block id="fail-h" title="Most common failures" intro={DEF.failures}>
        {f.rows.length === 0 ? <Empty>{f.auditsConsidered === 0 ? "No finished audits in this range." : `No failed checks across ${f.auditsConsidered} finished audits.`}</Empty> : (
          <>
            <p className="text-sm">Across {f.auditsConsidered} finished audits.</p>
            <SvgBars title="Most common failed checks" rows={f.rows.map((r) => ({ label: r.name, count: r.count }))} unit="Audits failing" />
          </>
        )}
      </Block>
      <Block id="ind-h" title="Industries" intro="Prospects by the industry you typed, and audits by their type. Records without one are in Not set.">
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <h3 className="font-semibold">Prospects</h3>
            {ind.prospects.length === 0 ? <p className="mt-1">No prospects in this range.</p> : <SvgBars title="Prospects by industry" rows={ind.prospects} unit="Prospects" />}
          </div>
          <div>
            <h3 className="font-semibold">Audits</h3>
            {ind.audits.length === 0 ? <p className="mt-1">No audits in this range.</p> : <SvgBars title="Audits by type" rows={ind.audits} unit="Audits" />}
          </div>
        </div>
      </Block>
    </>
  );
}

async function PipelineBlock(ctx: Ctx) {
  const [leads, pros] = await Promise.all([load("leads", ctx), load("prospects", ctx)]);
  if (!leads || !pros) return <GroupError title="Pipeline" retryHref={ctx.retryHref} />;
  return (
    <Block id="pipe-h" title="Pipeline" intro="Prospects and leads created in the range, each person once. A converted prospect is counted as the lead it became.">
      {pros.pipeline === 0 ? <Empty>No prospects or leads in this range.</Empty> : (
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <h3 className="font-semibold">Prospects by status ({pros.prospects})</h3>
            {pros.byStatus.length === 0 ? <p className="mt-1">None.</p> : <SvgBars title="Prospects by status" rows={pros.byStatus.map((r) => ({ label: prospectStatusLabel(r.status), count: r.count }))} unit="Prospects" />}
          </div>
          <div>
            <h3 className="font-semibold">Leads by status ({leads.total})</h3>
            {leads.total === 0 ? <p className="mt-1">None.</p> : <SvgBars title="Leads by status" rows={LEAD_STATUSES.map((s) => ({ label: statusLabel(s), count: leads.byStatus.find((b) => b.status === s)?.count ?? 0 }))} unit="Leads" />}
          </div>
        </div>
      )}
    </Block>
  );
}

async function OutcomeBlock(ctx: Ctx) {
  const [o, resp, conv, leads] = await Promise.all([load("outreach", ctx), load("response", ctx), load("conversion", ctx), load("leads", ctx)]);
  if (!o || !resp || !conv || !leads) return <GroupError title="Outreach and conversion" retryHref={ctx.retryHref} />;
  return (
    <>
      <Block id="out-h" title="Outreach and response" intro="Nothing is sent by Audit Desk. These count drafts you saved and messages you logged yourself.">
        <Grid>
          <Metric label="Drafts saved" value={o.draftsSaved} definition="Outreach drafts created in the range." />
          <Metric label="Marked contacted" value={o.markedContacted} definition="Drafts you marked as contacted in the range." />
          <Metric label="Messages logged" value={`${o.outboundLogged} out, ${o.inboundLogged} in`} definition="Outbound and inbound communications you logged in the range." />
          <Metric label="Response rate" value={pct(resp)} note={frac(resp, "contacted people")} definition={DEF.response} />
        </Grid>
      </Block>
      <Block id="conv-h" title="Conversion, won and lost" intro="Leads and prospects created in the range, by their current status.">
        <Grid>
          <Metric label="Prospect to lead" value={pct(conv.prospectToLead)} note={frac(conv.prospectToLead, "prospects")} definition={DEF.prospectToLead} />
          <Metric label="Lead to won" value={pct(conv.leadToWon)} note={frac(conv.leadToWon, "leads past New")} definition={DEF.leadToWon} />
          <Metric label="Win rate" value={pct(conv.winRate)} note={frac(conv.winRate, "closed leads")} definition={DEF.winRate} />
          <Metric label="Won / lost" value={`${leads.won} / ${leads.lost}`} definition="Leads created in the range that are now won, and now lost." />
        </Grid>
      </Block>
    </>
  );
}

async function MoneyBlock(ctx: Ctx) {
  const rows = await load("money", ctx);
  if (!rows) return <GroupError title="Deal values" retryHref={ctx.retryHref} />;
  const shown = rows;
  return (
    <>
      <Block id="est-h" title="Estimated pipeline (estimates, not revenue)" intro="The values you entered on open leads and open prospects. They are your guesses. Currencies are never added together and no exchange rate is used.">
        {shown.filter((r) => r.estimatedCount > 0).length === 0 ? <Empty>No open leads or prospects with a value in this range.</Empty> : (
          <table className="w-full max-w-2xl table-fixed break-words border-collapse text-left text-sm sm:text-base" data-testid="estimated-table">
            <caption className="sr-only">Estimated pipeline per currency</caption>
            <thead><tr className="border-b-2 border-ink"><th scope="col" className="py-1 pr-4">Currency</th><th scope="col" className="py-1 pr-4">Estimated pipeline</th><th scope="col" className="py-1">Records with a value</th></tr></thead>
            <tbody className="divide-y divide-ink/30">
              {shown.filter((r) => r.estimatedCount > 0).map((r) => (
                <tr key={r.currency}><th scope="row" className="py-1.5 pr-4 font-semibold">{r.currency}</th><td className="pr-4">{fmtMoney(r.estimatedPipeline, r.currency)}</td><td>{r.estimatedCount}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </Block>
      <Block id="closed-h" title="Closed and average deal value (recorded by you)" intro="Deal values you recorded on won leads, per currency. The average is the closed total divided by the number of won deals that have a value, in the same currency.">
        {shown.filter((r) => r.wonWithValue > 0 || r.lostValue > 0).length === 0 ? <Empty>No won or lost leads with a value in this range.</Empty> : (
          <table className="w-full max-w-3xl table-fixed break-words border-collapse text-left text-sm sm:text-base" data-testid="closed-table">
            <caption className="sr-only">Closed deal value per currency</caption>
            <thead><tr className="border-b-2 border-ink"><th scope="col" className="py-1 pr-4">Currency</th><th scope="col" className="py-1 pr-4">Closed (won)</th><th scope="col" className="py-1 pr-4">Won deals</th><th scope="col" className="py-1 pr-4">Average deal</th><th scope="col" className="py-1">Lost value</th></tr></thead>
            <tbody className="divide-y divide-ink/30">
              {shown.filter((r) => r.wonWithValue > 0 || r.lostValue > 0).map((r) => (
                <tr key={r.currency}><th scope="row" className="py-1.5 pr-4 font-semibold">{r.currency}</th><td className="pr-4">{fmtMoney(r.closedWon, r.currency)}</td><td className="pr-4">{r.wonWithValue}</td><td className="pr-4">{r.averageDeal === null ? "No data" : fmtMoney(r.averageDeal, r.currency)}</td><td>{fmtMoney(r.lostValue, r.currency)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </Block>
    </>
  );
}

async function EngagementBlock(ctx: Ctx) {
  const [fu, eng, imp] = await Promise.all([load("followUps", ctx), load("engagement", ctx), load("improvements", ctx)]);
  if (!fu || !eng || !imp) return <GroupError title="Follow-ups, reports and improvements" retryHref={ctx.retryHref} />;
  return (
    <>
      <Block id="fu-h" title="Follow-ups">
        <Grid>
          <Metric label="Completion rate" value={pct(fu)} note={frac(fu, "follow-ups due")} definition={DEF.followUp} />
        </Grid>
      </Block>
      <Block id="eng-h" title="Report engagement (estimates)" intro="Approximate counts of public report page loads. Bots and your own previews are filtered on a best-effort basis. These are not counts of people.">
        <Grid>
          <Metric label="Report views" value={eng.totalViews} definition="Estimate. Page loads of public reports in the range." />
          <Metric label="Approx. unique visitors" value={eng.approxUniqueViews} definition="Estimate. Daily visitor tokens summed over days, so one person on two days counts twice." />
          <Metric label="Enquiries from reports" value={eng.enquiries} definition="Enquiries received in the range." />
          <Metric label="Enquiries per unique view" value={eng.conversion === null ? "No data" : `${(eng.conversion * 100).toFixed(1)}%`} definition="Estimate. A rough ratio, not a rate." />
        </Grid>
      </Block>
      <Block id="imp-h" title="Audit improvements (detected by Audit Desk, not a business result)" intro={DEF.improvements}>
        {imp.reAudits === 0 ? <Empty>No re-audits in this range.</Empty> : (
          <>
            <Grid>
              <Metric label="Re-audits" value={imp.reAudits} definition="Audits created in the range that have an earlier audit of the same site." />
              <Metric label="Compared" value={imp.compared} definition="Pairs measured in compatible ways." />
              <Metric label="Checks resolved" value={imp.resolved} definition="Checks that needed attention before and look fine now." />
              <Metric label="New problems" value={imp.newProblems} definition="Checks that looked fine before and need attention now." />
            </Grid>
            <p className="text-sm text-ink-soft">
              {imp.improvedAudits} of {imp.compared} compared re-audits resolved more checks than they added.
              {imp.notComparable > 0 && ` ${imp.notComparable} pair${imp.notComparable === 1 ? " was" : "s were"} left out because the two audits were measured in ways that cannot be compared.`}
              {imp.capped && " Only the newest 50 re-audits are compared."}
            </p>
          </>
        )}
      </Block>
    </>
  );
}

function Filter({ range, tz }: { range: OverviewRange; tz: string }) {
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
      <button className="min-h-11 bg-accent px-4 font-semibold text-white hover:bg-accent-strong">Apply</button>
      <Link href="/dashboard/analytics" className="inline-flex min-h-11 items-center px-2 text-sm underline underline-offset-2">Reset</Link>
      <p className="basis-full text-sm text-ink-soft">Showing {range.label}. Days follow the {tz === DEFAULT_TIME_ZONE ? "UTC" : tz} time zone. Everything is counted from real records; the range applies to when each record was created.</p>
    </form>
  );
}

async function Content({ searchParams }: { searchParams: Promise<SP> }) {
  if (!(await getSession())) redirect("/login");
  const sp = await searchParams;
  let tz = DEFAULT_TIME_ZONE;
  try {
    await connectDb();
    tz = await getAgencyTimeZone();
  } catch (err) {
    console.error("analytics setup failed", err);
    return <GroupError title="Analytics" retryHref="/dashboard/analytics" />;
  }
  const range = parseRange({ range: one(sp.range), from: one(sp.from), to: one(sp.to) }, tz);
  const qs = new URLSearchParams();
  for (const k of ["range", "from", "to"] as const) {
    const v = one(sp[k]);
    if (v) qs.set(k, v);
  }
  const ctx: Ctx = { range, tz, retryHref: `/dashboard/analytics${qs.size ? `?${qs}` : ""}` };
  const skeleton = <p className="p-4">Loading...</p>;
  return (
    <div className="space-y-10">
      <header>
        <h1 className="text-2xl font-extrabold">Analytics</h1>
        <p className="mt-1 max-w-prose text-ink-soft">Real numbers from your own records. Estimates are labelled and kept apart from recorded values. Each number has a short definition behind its question mark.</p>
      </header>
      <Filter range={range} tz={tz} />
      <Suspense fallback={skeleton}><AuditsBlock {...ctx} /></Suspense>
      <Suspense fallback={skeleton}><PipelineBlock {...ctx} /></Suspense>
      <Suspense fallback={skeleton}><OutcomeBlock {...ctx} /></Suspense>
      <Suspense fallback={skeleton}><MoneyBlock {...ctx} /></Suspense>
      <Suspense fallback={skeleton}><EngagementBlock {...ctx} /></Suspense>
    </div>
  );
}

export default function AnalyticsPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
