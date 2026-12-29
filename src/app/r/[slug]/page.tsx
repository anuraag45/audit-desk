import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connectDb } from "@/lib/db";
import { slugSchema } from "@/lib/schemas";
import { JS_CAVEAT } from "@/lib/checks/types";
import { Audit } from "@/models/Audit";
import EnquiryForm from "./enquiry-form";
import SpeedRefresh from "./speed-refresh";

// Public, unguessable link: keep it out of search results (the X-Robots-Tag header is set in next.config.ts).
export const metadata: Metadata = {
  title: "Website audit report",
  robots: { index: false, follow: false, nocache: true },
};

const TITLES: Record<string, string> = {
  meta: "Page title and description",
  crawl: "Crawling and indexing",
  schema: "Business structured data",
  speed: "Mobile speed",
  contact: "Ways to contact the clinic",
};

// The speed request starts right after the audit is saved and ends within 60 s (PSI times out at 45 s).
// Still pending after this long means it was never finished (tab closed, function killed...).
const SPEED_STALL_MS = 3 * 60 * 1000;

const LABEL = { pass: "Looks fine", fail: "Needs attention", unknown: "Could not verify" } as const;

type Check = { id: string; status: "pass" | "fail" | "unknown"; evidence: string; recommendation: string; service: string };
type Crawler = { token: string; vendor: string; access: string };
type AiInfo = { search: Crawler[]; training: Crawler[]; note: string } | null;

export default function ReportPage({ params }: { params: Promise<{ slug: string }> }) {
  // Params and the database are request-time data, so they live inside Suspense (Cache Components).
  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-8">
      <Suspense fallback={<p role="status">Loading report...</p>}>
        <Report params={params} />
      </Suspense>
    </main>
  );
}

async function Report({ params }: { params: Promise<{ slug: string }> }) {
  const slug = slugSchema.safeParse((await params).slug);
  if (!slug.success) notFound(); // wrong shape: do not even query the database
  await connectDb();
  // Lookup by the unique slug index. The heavy psi field is not needed here.
  const audit = await Audit.findOne({ slug: slug.data }).select("-psi").lean();
  if (!audit) notFound();

  const checks = (audit.checks ?? []) as Check[];
  const ai = audit.aiCrawlers as AiInfo;
  // The clock is read after the database read, i.e. after request-time data (Cache Components rule).
  const stalled = audit.speedState === "pending" && new Date().getTime() - new Date(audit.createdAt).getTime() > SPEED_STALL_MS;
  const pending = audit.speedState === "pending" && !stalled;
  const options = checks.filter((c) => c.status !== "pass").map((c) => ({ id: c.id, label: TITLES[c.id] ?? c.id }));

  return (
    <article>
      {pending && <SpeedRefresh />}
      <header>
        <h1 className="text-2xl font-semibold">Website audit: {audit.businessName}</h1>
        <p className="mt-1 text-sm">
          {audit.finalUrl || audit.url} &middot; {new Date(audit.createdAt).toISOString().slice(0, 10)}
        </p>
        <p className="mt-3 text-sm">
          This is an automated check of what our crawler could read on your public website. It does not predict search
          rankings or whether AI tools will recommend you.
        </p>
      </header>

      {checks.length === 0 ? (
        <p className="mt-6">No results were saved for this report.</p>
      ) : (
        <ul className="mt-6 space-y-4">
          {checks.map((c) => {
            const speedPending = c.id === "speed" && pending;
            const speedStalled = c.id === "speed" && stalled;
            return (
              <li key={c.id} className="avoid-break rounded border p-4">
                <h2 className="font-semibold">
                  {TITLES[c.id] ?? c.id}: <span style={{ color: "var(--accent)" }}>{speedPending ? "Pending" : speedStalled ? "Not completed" : LABEL[c.status]}</span>
                </h2>
                <p className="mt-2">
                  {speedPending
                    ? "The speed test is running separately and can take up to a minute. This page updates by itself."
                    : speedStalled
                      ? "The speed test did not finish, so there is no speed result in this report. Ask us to run it again."
                      : c.evidence}
                </p>
                {!speedPending && !speedStalled && c.status !== "pass" && c.recommendation && <p className="mt-2">Suggestion: {c.recommendation}</p>}
                {!speedPending && !speedStalled && c.status !== "pass" && c.service && <p className="mt-1 text-sm">Related service: {c.service}</p>}
              </li>
            );
          })}
        </ul>
      )}

      <section className="avoid-break mt-6 rounded border p-4">
        <h2 className="font-semibold">AI crawler access (information only)</h2>
        {ai ? (
          <>
            <p className="mt-2 text-sm">{ai.note}</p>
            <h3 className="mt-3 font-medium">Search crawlers</h3>
            <p className="text-sm">{ai.search.map((c) => `${c.token} (${c.vendor}): ${c.access}`).join("; ")}</p>
            <h3 className="mt-3 font-medium">Training crawlers</h3>
            <p className="text-sm">{ai.training.map((c) => `${c.token} (${c.vendor}): ${c.access}`).join("; ")}</p>
          </>
        ) : (
          <p className="mt-2 text-sm">Not available for this report.</p>
        )}
      </section>

      <p className="mt-6 text-sm">{JS_CAVEAT}</p>

      <section className="no-print mt-8 border-t pt-4">
        <h2 className="font-semibold">Questions about this report?</h2>
        <EnquiryForm slug={slug.data} options={options} />
      </section>
    </article>
  );
}
