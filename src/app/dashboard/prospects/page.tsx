import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getAgencyTimeZone } from "@/lib/agency";
import { getSession } from "@/lib/auth";
import { PROSPECT_PRIORITIES, PROSPECT_SOURCES, PROSPECT_STATUSES, prospectStatusLabel } from "@/lib/crm-constants";
import { connectDb } from "@/lib/db";
import { prospectListQuerySchema, type ProspectListQuery } from "@/lib/schemas-crm";
import { listProspects } from "@/lib/services/prospects";

export const metadata: Metadata = { title: "Prospects | Audit Desk" };

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const FIELD = "mt-1 block min-h-11 w-full border-2 border-ink bg-paper px-2";
const linkCls = "inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper";

function href(q: ProspectListQuery, over: Partial<ProspectListQuery>) {
  const n = { ...q, ...over };
  const p = new URLSearchParams();
  for (const k of ["q", "status", "priority", "source", "tag", "country", "hasFollowUp"] as const) if (n[k]) p.set(k, String(n[k]));
  if (n.archived !== "active") p.set("archived", n.archived);
  if (n.sort !== "createdAt") p.set("sort", n.sort);
  if (n.order !== "desc") p.set("order", n.order);
  if (n.pageSize !== 20) p.set("pageSize", String(n.pageSize));
  if (n.page > 1) p.set("page", String(n.page));
  const s = p.toString();
  return `/dashboard/prospects${s ? `?${s}` : ""}`;
}

function Filters({ q }: { q: ProspectListQuery }) {
  return (
    <form method="get" aria-label="Filter prospects" className="border-2 border-ink p-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block text-sm font-semibold sm:col-span-2">
          Search name, website, contact, email, city or tag
          <input name="q" type="search" defaultValue={q.q} maxLength={100} className={FIELD} />
        </label>
        <label className="block text-sm font-semibold">
          Status
          <select name="status" defaultValue={q.status ?? ""} className={FIELD}>
            <option value="">Any</option>
            {PROSPECT_STATUSES.map((s) => (
              <option key={s} value={s}>{prospectStatusLabel(s)}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Priority
          <select name="priority" defaultValue={q.priority ?? ""} className={FIELD}>
            <option value="">Any</option>
            {PROSPECT_PRIORITIES.map((p) => (
              <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Source
          <select name="source" defaultValue={q.source ?? ""} className={FIELD}>
            <option value="">Any</option>
            {PROSPECT_SOURCES.map((s) => (
              <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Tag
          <input name="tag" defaultValue={q.tag} maxLength={30} className={FIELD} />
        </label>
        <label className="block text-sm font-semibold">
          Country
          <input name="country" defaultValue={q.country} maxLength={80} className={FIELD} />
        </label>
        <label className="block text-sm font-semibold">
          Follow-up
          <select name="hasFollowUp" defaultValue={q.hasFollowUp ?? ""} className={FIELD}>
            <option value="">Any</option>
            <option value="yes">Has a follow-up</option>
            <option value="no">No follow-up</option>
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Show
          <select name="archived" defaultValue={q.archived} className={FIELD}>
            <option value="active">Active prospects</option>
            <option value="archived">Archived prospects</option>
            <option value="all">Active and archived</option>
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Sort by
          <select name="sort" defaultValue={q.sort} className={FIELD}>
            <option value="createdAt">Created date</option>
            <option value="businessName">Business name</option>
            <option value="lastContactedAt">Last contacted</option>
            <option value="nextFollowUpAt">Next follow-up</option>
            <option value="estimatedValue">Estimated value</option>
            <option value="priority">Priority</option>
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Order
          <select name="order" defaultValue={q.order} className={FIELD}>
            <option value="desc">Descending</option>
            <option value="asc">Ascending</option>
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Per page
          <select name="pageSize" defaultValue={String(q.pageSize)} className={FIELD}>
            <option value="10">10</option>
            <option value="20">20</option>
            <option value="50">50</option>
          </select>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="min-h-11 bg-accent px-5 font-semibold text-white hover:bg-accent-strong">Apply</button>
        <Link href="/dashboard/prospects" className={linkCls}>Reset filters</Link>
      </div>
    </form>
  );
}

async function Results({ q, tz }: { q: ProspectListQuery; tz: string }) {
  let data;
  try {
    await connectDb();
    data = await listProspects(q);
  } catch (err) {
    console.error("prospects list failed", err);
    return (
      <div role="alert" className="mt-4 border-2 border-fail p-3">
        <p className="font-semibold">The prospects could not be loaded.</p>
        <a href={href(q, {})} className="mt-2 inline-flex min-h-11 items-center border-2 border-ink px-3 font-semibold hover:bg-ink hover:text-paper">Retry</a>
      </div>
    );
  }
  const filtered = !!(q.q || q.status || q.priority || q.source || q.tag || q.country || q.hasFollowUp || q.archived !== "active");
  if (data.items.length === 0 && data.total > 0) {
    return (
      <p className="mt-4">
        There are no prospects on this page. <Link className="underline" href={href(q, { page: 1 })}>Go to page 1</Link>.
      </p>
    );
  }
  if (data.total === 0) {
    return (
      <div className="mt-4 border-2 border-ink p-4">
        <p className="font-semibold">{filtered ? "No prospects match these filters." : "No prospects yet."}</p>
        <p className="mt-1 text-ink-soft">{filtered ? "Change or reset the filters to see more." : "Add a business you are researching, or save an audit as a prospect."}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {filtered && <Link href="/dashboard/prospects" className={linkCls}>Reset filters</Link>}
          <Link href="/dashboard/prospects/new" className="inline-flex min-h-11 items-center bg-accent px-4 font-semibold text-white hover:bg-accent-strong">Add prospect</Link>
        </div>
      </div>
    );
  }
  const day = (d: Date | null) => (d ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: tz }).format(d) : "None");
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const from = (data.page - 1) * data.pageSize + 1;
  return (
    <section aria-label="Prospect results" className="mt-4">
      <p className="text-sm text-ink-soft">
        Showing {from} to {from + data.items.length - 1} of {data.total} prospect{data.total === 1 ? "" : "s"}.
      </p>
      <div role="region" aria-label="Prospects table, scrolls sideways on small screens" tabIndex={0} className="mt-2 overflow-x-auto border-2 border-ink">
        <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
          <caption className="sr-only">Prospects</caption>
          <thead className="bg-paper-2">
            <tr>
              {["Business", "Status", "Priority", "Contact", "Last contacted", "Next follow-up", "Value"].map((h) => (
                <th key={h} scope="col" className="border-b-2 border-ink px-3 py-2">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.items.map((p) => (
              <tr key={p.id} className="border-b border-ink/30 align-top">
                <th scope="row" className="px-3 py-2 font-semibold">
                  <Link className="underline underline-offset-2" href={`/dashboard/prospects/${p.id}`}>{p.businessName}</Link>
                  {p.archived && <span className="ml-2 border border-ink px-1 text-xs">Archived</span>}
                  {p.website && <span className="block break-all text-xs font-normal text-ink-soft">{p.website}</span>}
                </th>
                <td className="px-3 py-2">{prospectStatusLabel(p.status)}</td>
                <td className="px-3 py-2">{p.priority}</td>
                <td className="px-3 py-2">{p.contactName || p.email || "None"}</td>
                <td className="px-3 py-2">{day(p.lastContactedAt)}</td>
                <td className="px-3 py-2">{day(p.nextFollowUpAt)}</td>
                <td className="px-3 py-2">{p.estimatedValue != null ? `${p.estimatedValue} ${p.currency}`.trim() : "None"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <nav aria-label="Pagination" className="mt-4 flex flex-wrap items-center gap-3">
        {data.page > 1 ? <Link href={href(q, { page: data.page - 1 })} className={linkCls} rel="prev">Previous</Link> : <span className={`${linkCls} opacity-50`} aria-disabled="true">Previous</span>}
        <span className="text-sm">Page {data.page} of {pages}</span>
        {data.page < pages ? <Link href={href(q, { page: data.page + 1 })} className={linkCls} rel="next">Next</Link> : <span className={`${linkCls} opacity-50`} aria-disabled="true">Next</span>}
      </nav>
    </section>
  );
}

async function Content({ searchParams }: { searchParams: Promise<SP> }) {
  // Real auth check here as well as in the layout and the API routes.
  if (!(await getSession())) redirect("/login");
  const sp = await searchParams;
  const q = prospectListQuerySchema.parse(Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, first(v)])));
  let tz = "UTC";
  try {
    await connectDb();
    tz = await getAgencyTimeZone();
  } catch {
    /* the results group reports the database error */
  }
  return (
    <>
      <Filters q={q} />
      <Results q={q} tz={tz} />
    </>
  );
}

export default function ProspectsPage({ searchParams }: PageProps<"/dashboard/prospects">) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold">Prospects</h1>
        <Link href="/dashboard/prospects/new" className="inline-flex min-h-11 items-center bg-accent px-4 font-semibold text-white hover:bg-accent-strong">Add prospect</Link>
      </div>
      <div className="mt-4">
        <Suspense fallback={<p>Loading...</p>}>
          <Content searchParams={searchParams} />
        </Suspense>
      </div>
    </>
  );
}
