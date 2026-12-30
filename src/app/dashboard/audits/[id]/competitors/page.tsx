import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import CompetitorTable, { FindingsView } from "@/components/competitors/competitor-table";
import { AddCompetitor, CompetitorRow } from "@/components/competitors/competitor-actions";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { competitorView } from "@/lib/services/competitors";

export const metadata: Metadata = { title: "Competitors | Audit Desk" };
const h2 = "text-lg font-extrabold";

async function Content({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getSession())) redirect("/login");
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  await connectDb();
  const v = await competitorView(id.data);
  if (!v) notFound();

  return (
    <div className="space-y-8">
      <header>
        <h1 className="break-words text-2xl font-extrabold">Competitors: {v.audit.businessName}</h1>
        <p className="mt-1 break-all text-ink-soft">{v.audit.url}</p>
        <p className="mt-2 text-sm">
          <Link href={`/dashboard/audits/${v.audit.id}`} className="underline underline-offset-2">
            Back to the audit
          </Link>
          {" · "}
          <Link href={`/print/audits/${v.audit.id}/competitors`} className="underline underline-offset-2">
            Print view
          </Link>
        </p>
        <p className="mt-2 text-sm text-ink-soft">Up to three competitors you choose, measured the same way as the audited business. The table shows what could be seen on each home page. It says nothing about revenue, rankings, customers, traffic or market share. &ldquo;Could not verify&rdquo; means we could not tell.</p>
      </header>

      <section aria-labelledby="add-h">
        <h2 id="add-h" className={h2}>
          Add a competitor
        </h2>
        <div className="mt-2">
          <AddCompetitor auditId={v.audit.id} remaining={v.remaining} />
        </div>
      </section>

      {v.competitors.length > 0 && (
        <section aria-labelledby="list-h">
          <h2 id="list-h" className={h2}>
            Competitors in the table
          </h2>
          <ul className="mt-2 divide-y divide-ink/30 border-y-2 border-ink">
            {v.competitors.map((c) => (
              <CompetitorRow key={c.id} id={c.id} parentId={v.audit.id} name={c.businessName} hasExtended={c.hasExtended} hasMobileMetrics={c.hasMobileMetrics} speedState={c.speedState} />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="table-h">
        <h2 id="table-h" className={h2}>
          Comparison table
        </h2>
        {v.competitors.length === 0 ? <p className="mt-2 text-ink-soft">Add a competitor to see the table.</p> : <div className="mt-2"><CompetitorTable table={v.table} hrefFor={(a) => `/dashboard/audits/${a}`} /></div>}
      </section>

      {v.competitors.length > 0 && (
        <section aria-labelledby="find-h">
          <h2 id="find-h" className={h2}>
            Strengths and opportunities
          </h2>
          <p className="mt-1 text-sm text-ink-soft">Each line comes from a check where one site passed and the other did not, measured the same way on both. Run the extended checks and PageSpeed for every site to get more of them.</p>
          <div className="mt-2">
            <FindingsView items={v.findings} />
          </div>
        </section>
      )}
    </div>
  );
}

export default function CompetitorsPage({ params }: PageProps<"/dashboard/audits/[id]/competitors">) {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <Content params={params} />
    </Suspense>
  );
}
