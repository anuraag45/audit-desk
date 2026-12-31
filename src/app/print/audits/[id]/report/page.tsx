import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Types } from "mongoose";
import { Suspense } from "react";
import { BrandFooter, BrandHeader } from "@/components/report/branding";
import { InternalPanel, ReportExtras } from "@/components/report/sections";
import PrintButton from "@/components/competitors/print-button";
import { getAgencyTimeZone } from "@/lib/agency";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { buildReportModel } from "@/lib/report/view-model";
import { objectIdSchema } from "@/lib/schemas";
import { loadBeforeAfter, loadInternal, loadReportPages } from "@/lib/services/report-data";
import { readAgency } from "@/lib/settings-store";
import { Audit } from "@/models/Audit";

// INTERNAL report variant: private notes and recorded value are included, so it needs the owner's session
// (checked here, not only by the proxy) and is never served from /r. Outside the dashboard shell so only the report prints.
export const metadata: Metadata = { title: "Internal report | Audit Desk", robots: { index: false, follow: false } };

async function Content({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getSession())) redirect("/login");
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  await connectDb();
  const [audit] = await Audit.aggregate([
    { $match: { _id: new Types.ObjectId(id.data) } },
    { $limit: 1 },
    { $addFields: { hasFinalShot: { $regexMatch: { input: { $ifNull: ["$psi.finalScreenshot", ""] }, regex: /^data:image\/(jpeg|png|webp);base64,/ } } } },
    { $project: { privateNotes: 0, "psi.finalScreenshot": 0, "psi.fullPageScreenshot": 0, "psi.auditNodes": 0 } },
  ]);
  if (!audit) notFound();
  const [tz, brand, pages, beforeAfter, internal] = await Promise.all([getAgencyTimeZone(), readAgency().catch(() => null), loadReportPages(id.data), loadBeforeAfter(id.data).catch(() => null), loadInternal(id.data)]);
  const model = buildReportModel({ audit, agency: brand, pages, beforeAfter }, "internal", internal);
  return (
    <article data-variant="internal">
      {brand && <BrandHeader settings={brand} />}
      <header className="max-w-3xl">
        <p className="text-sm font-semibold text-ink-soft">Internal report</p>
        <h1 className="mt-2 break-words font-display text-3xl font-extrabold tracking-tight">{audit.businessName}</h1>
        <p className="mt-1 break-all text-ink-soft">{audit.finalUrl || audit.url}</p>
        <p className="mt-3">
          <PrintButton />
        </p>
      </header>
      <InternalPanel m={model} />
      {audit.hasFinalShot && (
        <section aria-labelledby="shot-h" className="report-section mt-10 max-w-3xl">
          <h2 id="shot-h" className="font-display text-2xl font-extrabold tracking-tight">
            Screenshot
          </h2>
          {/* eslint-disable-next-line @next/next/no-img-element -- private route, owner session required */}
          <img src={`/api/audits/${id.data}/screenshot`} alt={`Stored screenshot of ${audit.businessName}`} loading="lazy" decoding="async" className="mt-2 max-h-96 w-auto max-w-full border-2 border-ink print:max-h-[90mm]" />
        </section>
      )}
      <ReportExtras m={model} tz={tz} />
      {brand && <BrandFooter settings={brand} />}
    </article>
  );
}

export default function InternalReportPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 print:max-w-none print:p-0">
      <Suspense fallback={<p>Loading...</p>}>
        <Content params={params} />
      </Suspense>
    </main>
  );
}
