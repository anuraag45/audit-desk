import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import FollowUpActions from "@/components/crm/follow-up-actions";
import FollowUpForm, { type LinkOption } from "@/components/crm/follow-up-form";
import { getAgencyTimeZone } from "@/lib/agency";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { followUpListQuerySchema, FOLLOW_UP_VIEWS } from "@/lib/schemas-crm";
import { followUpCounts, listFollowUps, syncFollowUpNotifications } from "@/lib/services/followups";
import { Lead } from "@/models/Lead";
import { Prospect } from "@/models/Prospect";

export const metadata: Metadata = { title: "Follow-ups | Audit Desk" };

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const LABEL = { overdue: "Overdue", today: "Today", upcoming: "Upcoming", completed: "Completed" } as const;
const EMPTY = {
  overdue: "Nothing is overdue.",
  today: "Nothing else is due today.",
  upcoming: "No follow-ups in the next 30 days.",
  completed: "No follow-ups were completed in the last 90 days.",
} as const;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const linkCls = "inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper";

async function Content({ searchParams }: { searchParams: Promise<SP> }) {
  // Real auth check here as well as in the layout and the API routes.
  if (!(await getSession())) redirect("/login");
  const sp = await searchParams;
  const q = followUpListQuerySchema.parse(Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, first(v)])));
  let data, counts, options: LinkOption[], tz;
  try {
    await connectDb();
    tz = await getAgencyTimeZone();
    // Lazy and bounded: creates the "due soon" and "overdue" notifications (once each, see the service).
    await syncFollowUpNotifications().catch((err) => console.error("syncFollowUpNotifications failed", err));
    const [d, c, prospects, leads] = await Promise.all([
      listFollowUps(q.view, q.page, q.pageSize, new Date(), tz),
      followUpCounts(new Date(), tz),
      Prospect.find({ archivedAt: null, status: { $nin: ["do_not_contact", "converted"] } }).sort({ businessName: 1 }).limit(200).select("businessName").lean(),
      Lead.find({ archivedAt: null }).sort({ createdAt: -1 }).limit(200).select("businessName contactName").lean(),
    ]);
    data = d;
    counts = c;
    options = [
      ...prospects.map((p) => ({ kind: "prospect" as const, id: String(p._id), label: p.businessName as string })),
      ...leads.map((l) => ({ kind: "lead" as const, id: String(l._id), label: ((l.businessName || l.contactName) as string) || "Lead" })),
    ];
  } catch (err) {
    console.error("follow-ups failed", err);
    return (
      <div role="alert" className="border-2 border-fail p-3">
        <p className="font-semibold">Follow-ups could not be loaded.</p>
        <a href="/dashboard/follow-ups" className="mt-2 inline-flex min-h-11 items-center border-2 border-ink px-3 font-semibold hover:bg-ink hover:text-paper">Retry</a>
      </div>
    );
  }
  const stamp = (d: Date, zone: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: zone }).format(d);
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const href = (view: string, page = 1) => `/dashboard/follow-ups?view=${view}${page > 1 ? `&page=${page}` : ""}`;

  return (
    <>
      <nav aria-label="Follow-up views" className="flex flex-wrap gap-2">
        {FOLLOW_UP_VIEWS.map((v) => (
          <Link key={v} href={href(v)} aria-current={q.view === v ? "page" : undefined} className={`inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold ${q.view === v ? "bg-ink text-paper" : "hover:bg-ink hover:text-paper"}`}>
            {LABEL[v]} ({counts[v]})
          </Link>
        ))}
      </nav>
      <p className="mt-2 text-sm text-ink-soft">Times are shown in the time zone each follow-up was set in. &quot;Today&quot; follows the agency time zone ({tz}).</p>

      <section aria-labelledby="list-h" className="mt-4">
        <h2 id="list-h" className="text-lg font-extrabold">{LABEL[q.view]}</h2>
        {data.items.length === 0 ? (
          <p className="mt-2 border-2 border-ink p-4">{data.total > 0 ? <>No follow-ups on this page. <Link className="underline" href={href(q.view)}>Go to page 1</Link>.</> : EMPTY[q.view]}</p>
        ) : (
          <ul className="mt-2 max-w-3xl divide-y divide-ink/30 border-y-2 border-ink">
            {data.items.map((f) => {
              const name = f.link?.label ?? "Follow-up";
              return (
                <li key={f.id} className="space-y-2 py-3">
                  <p>
                    {f.link ? <Link className="font-semibold underline underline-offset-2" href={f.link.href}>{name}</Link> : <span className="font-semibold">{name}</span>}
                    <span className="text-ink-soft">, {f.link ? f.link.kind : ""}</span>
                  </p>
                  <p className="text-sm">
                    {cap(f.type)}, {q.view === "completed" && f.completedAt ? `completed ${stamp(f.completedAt, f.timeZone)}` : `due ${stamp(f.effectiveDueAt, f.timeZone)} (${f.timeZone})`}
                    {f.snoozed && q.view !== "completed" ? ", snoozed" : ""}
                  </p>
                  {f.note && <p className="break-words text-sm text-ink-soft">{f.note}</p>}
                  {f.state === "open" && f.link && (f.link.kind === "prospect" || f.link.kind === "lead") && (
                    <p className="text-sm">
                      <Link className="inline-flex min-h-11 items-center underline underline-offset-2" href={`/dashboard/outreach/new?kind=follow_up&${f.link.kind}Id=${f.link.id}`}>
                        Draft a follow-up message<span className="sr-only"> for {name}</span>
                      </Link>
                    </p>
                  )}
                  {f.state === "open" && <FollowUpActions id={f.id} label={name} timeZone={f.timeZone} link={f.link ? { kind: f.link.kind, id: f.link.id } : undefined} />}
                </li>
              );
            })}
          </ul>
        )}
        {pages > 1 && (
          <nav aria-label="Pagination" className="mt-4 flex items-center gap-3">
            {data.page > 1 ? <Link className={linkCls} href={href(q.view, data.page - 1)} rel="prev">Previous</Link> : <span className={`${linkCls} opacity-50`} aria-disabled="true">Previous</span>}
            <span className="text-sm">Page {data.page} of {pages}</span>
            {data.page < pages ? <Link className={linkCls} href={href(q.view, data.page + 1)} rel="next">Next</Link> : <span className={`${linkCls} opacity-50`} aria-disabled="true">Next</span>}
          </nav>
        )}
      </section>

      <section aria-labelledby="new-h" className="mt-8">
        <h2 id="new-h" className="text-lg font-extrabold">New follow-up</h2>
        {options.length === 0 ? (
          <p className="mt-2 max-w-prose text-ink-soft">
            Follow-ups belong to a prospect or lead. <Link className="underline" href="/dashboard/prospects/new">Add a prospect</Link> first.
          </p>
        ) : (
          <div className="mt-2">
            <FollowUpForm options={options} defaultZone={tz} zones={Intl.supportedValuesOf("timeZone")} />
          </div>
        )}
      </section>
    </>
  );
}

export default function FollowUpsPage({ searchParams }: PageProps<"/dashboard/follow-ups">) {
  return (
    <>
      <h1 className="text-2xl font-extrabold">Follow-ups</h1>
      <div className="mt-4">
        <Suspense fallback={<p>Loading...</p>}>
          <Content searchParams={searchParams} />
        </Suspense>
      </div>
    </>
  );
}
