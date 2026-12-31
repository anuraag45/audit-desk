import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BrandFooter, BrandHeader } from "@/components/report/branding";
import ComparisonView from "@/components/compare/comparison-view";
import HistoryChart from "@/components/compare/history-chart";
import { getAgencyTimeZone } from "@/lib/agency";
import { connectDb } from "@/lib/db";
import { slugSchema } from "@/lib/schemas";
import { compareAudits } from "@/lib/services/compare";
import { readAgency } from "@/lib/settings-store";
import { isPubliclyVisible } from "@/lib/share";
import { BeforeAfterShare } from "@/models/BeforeAfterShare";

// Public, unguessable link with its own controls. Server rendered, no client JavaScript on this page.
export const metadata: Metadata = {
  title: "Website improvements over time",
  robots: { index: false, follow: false, nocache: true },
};

export default function BeforeAfterPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 sm:py-10 print:max-w-none print:p-0">
      <Content params={params} />
    </main>
  );
}

async function Content({ params }: { params: Promise<{ slug: string }> }) {
  const slug = slugSchema.safeParse((await params).slug);
  if (!slug.success) notFound();
  await connectDb();
  const link = await BeforeAfterShare.findOne({ slug: slug.data }).select("fromAuditId toAuditId enabled expiresAt revokedAt").lean<{ fromAuditId: { toString(): string }; toAuditId: { toString(): string }; enabled?: boolean; expiresAt?: Date; revokedAt?: Date } | null>();
  // Disabled, revoked, expired, unknown and malformed all look the same.
  if (!link || !isPubliclyVisible(link)) notFound();
  const r = await compareAudits(String(link.fromAuditId), String(link.toAuditId));
  if (!r.ok) notFound();

  const [tz, brand] = await Promise.all([getAgencyTimeZone(), readAgency().catch(() => null)]);
  const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: tz }).format(new Date(iso));
  const shot = (side: "before" | "after", label: string, has: boolean) => (
    <figure className="min-w-0 avoid-break">
      <figcaption className="mb-1 font-semibold">{label}</figcaption>
      {has ? (
        // eslint-disable-next-line @next/next/no-img-element -- served by ./screenshot/route.ts, gated by this link
        <img src={`/r/compare/${slug.data}/screenshot?side=${side}`} alt={`${label}: stored screenshot of ${r.businessName}`} loading="lazy" decoding="async" className="max-h-96 w-auto max-w-full border-2 border-ink print:max-h-[90mm]" />
      ) : (
        <p className="text-sm text-ink-soft">No screenshot was stored for this audit.</p>
      )}
    </figure>
  );

  return (
    <article className="space-y-8">
      {brand && <BrandHeader settings={brand} />}
      <header>
        <h1 className="break-words text-2xl font-extrabold sm:text-3xl">Website improvements over time: {r.businessName}</h1>
        <p className="mt-2 text-ink-soft">
          Two website audits, {day(r.comparison.before.createdAt)} and {day(r.comparison.after.createdAt)}, compared check by check.
        </p>
      </header>

      <ComparisonView c={r.comparison} fmt={day} />

      <section aria-labelledby="shots-h">
        <h2 id="shots-h" className="text-lg font-extrabold">
          Screenshots
        </h2>
        <div className="mt-2 grid gap-4 md:grid-cols-2">
          {shot("before", `Earlier, ${day(r.comparison.before.createdAt)}`, r.before.hasFinalShot)}
          {shot("after", `Later, ${day(r.comparison.after.createdAt)}`, r.after.hasFinalShot)}
        </div>
      </section>

      <section aria-labelledby="hist-h">
        <h2 id="hist-h" className="text-lg font-extrabold">
          Scores on the two dates
        </h2>
        <div className="mt-2">
          <HistoryChart points={r.history.filter((p) => p.id === r.before.id || p.id === r.after.id)} fmt={day} />
        </div>
      </section>

      {brand && <BrandFooter settings={brand} />}
    </article>
  );
}
