import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import CompetitorTable, { FindingsView } from "@/components/competitors/competitor-table";
import PrintButton from "@/components/competitors/print-button";
import { getAgencyTimeZone } from "@/lib/agency";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { competitorView } from "@/lib/services/competitors";

// Private print view: outside the dashboard shell so nothing but the content is printed. It checks the session itself.
export const metadata: Metadata = { title: "Competitor comparison | Audit Desk", robots: { index: false, follow: false } };

async function Content({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getSession())) redirect("/login");
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  await connectDb();
  const [v, tz] = await Promise.all([competitorView(id.data), getAgencyTimeZone()]);
  if (!v) notFound();
  const today = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: tz }).format(new Date());
  return (
    <article className="space-y-6">
      <header>
        <h1 className="break-words text-2xl font-extrabold">Competitor comparison: {v.audit.businessName}</h1>
        <p className="mt-1 text-ink-soft">Printed {today}. Measurements are from the audit dates, not from today.</p>
        <div className="mt-3">
          <PrintButton />
        </div>
      </header>
      {v.competitors.length === 0 ? <p>No competitors have been added.</p> : <CompetitorTable table={v.table} />}
      {v.competitors.length > 0 && <FindingsView items={v.findings} />}
    </article>
  );
}

export default function PrintCompetitorsPage({ params }: PageProps<"/print/audits/[id]/competitors">) {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-8 print:max-w-none print:p-0">
      <Suspense fallback={<p>Loading...</p>}>
        <Content params={params} />
      </Suspense>
    </main>
  );
}
