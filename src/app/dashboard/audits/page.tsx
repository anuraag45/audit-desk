import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import AuditsTable, { type TableRow } from "@/components/audits/audits-table";
import { getAgencyTimeZone } from "@/lib/agency";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { listAudits } from "@/lib/queries/audits";
import { auditListQuerySchema, type AuditListQuery } from "@/lib/schemas";

export const metadata: Metadata = { title: "Audits | Audit Desk" };

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const dateLabel = (d: Date, tz: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: tz }).format(d);

function displayUrl(url: string) {
  try {
    const u = new URL(url);
    return `${u.host.replace(/^www\./, "")}${u.pathname === "/" ? "" : u.pathname}`;
  } catch {
    return url;
  }
}

// Build a link that keeps every active filter, changing only what is passed.
function href(q: AuditListQuery, over: Partial<AuditListQuery>) {
  const next = { ...q, ...over };
  const p = new URLSearchParams();
  if (next.q) p.set("q", next.q);
  if (next.status) p.set("status", next.status);
  if (next.speed) p.set("speed", next.speed);
  if (next.type) p.set("type", next.type);
  if (next.from) p.set("from", next.from);
  if (next.to) p.set("to", next.to);
  if (next.sort !== "createdAt") p.set("sort", next.sort);
  if (next.order !== "desc") p.set("order", next.order);
  if (next.archived !== "active") p.set("archived", next.archived);
  if (next.pageSize !== 20) p.set("pageSize", String(next.pageSize));
  if (next.page > 1) p.set("page", String(next.page));
  const s = p.toString();
  return `/dashboard/audits${s ? `?${s}` : ""}`;
}

const FIELD = "mt-1 block min-h-11 w-full border-2 border-ink bg-paper px-2";

function Filters({ q }: { q: AuditListQuery }) {
  return (
    <form method="get" aria-label="Filter audits" className="border-2 border-ink p-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block text-sm font-semibold sm:col-span-2">
          Search name or website
          <input name="q" type="search" defaultValue={q.q} maxLength={100} className={FIELD} />
        </label>
        <label className="block text-sm font-semibold">
          Audit status
          <select name="status" defaultValue={q.status ?? ""} className={FIELD}>
            <option value="">Any</option>
            <option value="complete">Complete</option>
            <option value="pending">Pending</option>
            <option value="failed">Failed</option>
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Speed status
          <select name="speed" defaultValue={q.speed ?? ""} className={FIELD}>
            <option value="">Any</option>
            <option value="done">Measured</option>
            <option value="pending">Pending</option>
            <option value="failed">Not measured</option>
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Business type
          <select name="type" defaultValue={q.type ?? ""} className={FIELD}>
            <option value="">Any</option>
            <option value="dental">Dental clinic</option>
            <option value="other">Other</option>
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Created from
          <input name="from" type="date" defaultValue={q.from ?? ""} className={FIELD} />
        </label>
        <label className="block text-sm font-semibold">
          Created to
          <input name="to" type="date" defaultValue={q.to ?? ""} className={FIELD} />
        </label>
        <label className="block text-sm font-semibold">
          Show
          <select name="archived" defaultValue={q.archived} className={FIELD}>
            <option value="active">Active audits</option>
            <option value="archived">Archived audits</option>
            <option value="all">Active and archived</option>
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Sort by
          <select name="sort" defaultValue={q.sort} className={FIELD}>
            <option value="createdAt">Created date</option>
            <option value="businessName">Business name</option>
            <option value="speedScore">Mobile speed score</option>
            <option value="failCount">Failed checks</option>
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
        <Link href="/dashboard/audits" className="inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper">
          Reset filters
        </Link>
      </div>
    </form>
  );
}

async function Results({ q, tz }: { q: AuditListQuery; tz: string }) {
  let data;
  try {
    await connectDb();
    data = await listAudits(q, tz);
  } catch (err) {
    console.error("audits list failed", err);
    return (
      <div role="alert" className="mt-4 border-2 border-fail p-3">
        <p className="font-semibold">The audits could not be loaded.</p>
        {/* A plain link reloads this server-rendered page, so retry works without JavaScript. */}
        <a href={href(q, {})} className="mt-2 inline-flex min-h-11 items-center border-2 border-ink px-3 font-semibold hover:bg-ink hover:text-paper">
          Retry
        </a>
      </div>
    );
  }

  const filtered = !!(q.q || q.status || q.speed || q.type || q.from || q.to || q.archived !== "active");
  if (data.items.length === 0 && data.total > 0) {
    // Page beyond the last one (for example after deleting): send the owner to page 1.
    return (
      <p className="mt-4">
        There are no audits on this page. <Link className="underline" href={href(q, { page: 1 })}>Go to page 1</Link>.
      </p>
    );
  }
  if (data.total === 0) {
    return (
      <div className="mt-4 border-2 border-ink p-4">
        <p className="font-semibold">{filtered ? "No audits match these filters." : "No audits yet."}</p>
        <p className="mt-1 text-ink-soft">{filtered ? "Change or reset the filters to see more." : "Run your first audit to see it here."}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {filtered && (
            <Link href="/dashboard/audits" className="inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper">
              Reset filters
            </Link>
          )}
          <Link href="/dashboard/audits/new" className="inline-flex min-h-11 items-center bg-accent px-4 font-semibold text-white hover:bg-accent-strong">
            New audit
          </Link>
        </div>
      </div>
    );
  }

  const rows: TableRow[] = data.items.map((r) => ({
    id: r.id,
    slug: r.slug,
    businessName: r.businessName,
    url: r.url,
    vertical: r.vertical,
    speedState: r.speedState,
    status: r.status,
    shareState: r.shareState,
    archived: r.archivedAt !== null,
    displayUrl: displayUrl(r.url),
    passCount: r.passCount,
    failCount: r.failCount,
    unknownCount: r.unknownCount,
    speedScore: r.speedScore,
    createdLabel: dateLabel(r.createdAt, tz),
    updatedLabel: dateLabel(r.updatedAt, tz),
  }));
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const from = (data.page - 1) * data.pageSize + 1;
  const to = from + data.items.length - 1;
  const linkCls = "inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper";
  return (
    <section aria-label="Audit results" className="mt-4">
      <p className="text-sm text-ink-soft">
        Showing {from} to {to} of {data.total} audit{data.total === 1 ? "" : "s"}.
      </p>
      <AuditsTable rows={rows} />
      <nav aria-label="Pagination" className="mt-4 flex flex-wrap items-center gap-3">
        {data.page > 1 ? (
          <Link href={href(q, { page: data.page - 1 })} className={linkCls} rel="prev">
            Previous
          </Link>
        ) : (
          <span className={`${linkCls} opacity-50`} aria-disabled="true">
            Previous
          </span>
        )}
        <span className="text-sm">
          Page {data.page} of {pages}
        </span>
        {data.page < pages ? (
          <Link href={href(q, { page: data.page + 1 })} className={linkCls} rel="next">
            Next
          </Link>
        ) : (
          <span className={`${linkCls} opacity-50`} aria-disabled="true">
            Next
          </span>
        )}
      </nav>
    </section>
  );
}

async function Content({ searchParams }: { searchParams: Promise<SP> }) {
  // Real auth check here as well as in the layout and the API route.
  if (!(await getSession())) redirect("/login");
  const sp = await searchParams;
  const q = auditListQuerySchema.parse(Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, first(v)])));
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

export default function AuditsPage({ searchParams }: PageProps<"/dashboard/audits">) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold">Audits</h1>
        <Link href="/dashboard/audits/new" className="inline-flex min-h-11 items-center bg-accent px-4 font-semibold text-white hover:bg-accent-strong">
          New audit
        </Link>
      </div>
      <div className="mt-4">
        <Suspense fallback={<p>Loading...</p>}>
          <Content searchParams={searchParams} />
        </Suspense>
      </div>
    </>
  );
}
