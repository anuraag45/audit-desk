import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connectDb } from "@/lib/db";
import { slugSchema } from "@/lib/schemas";
import { JS_CAVEAT } from "@/lib/checks/types";
import { isPubliclyVisible } from "@/lib/share";
import { Audit } from "@/models/Audit";
import JourneyPath from "@/components/report/journey-path";
import XrayViewer, { type ListItem } from "@/components/report/xray-viewer";
import { StatusChip } from "@/components/report/status-chip";
import { buildStops, initialOpenStop, journeySummary, speedPhase, type CheckLike } from "@/lib/report/journey";
import { buildXray, stopOfCheck, type XrayPsi } from "@/lib/report/xray";
import FixPlan from "@/components/report/fix-plan";
import { buildFixOptions } from "@/lib/report/fix-plan";
import SpeedRefresh from "./speed-refresh";
import { BrandFooter, BrandHeader } from "@/components/report/branding";
import { readAgency } from "@/lib/settings-store";
import { trackReportView } from "@/lib/analytics/track";
import { preload } from "react-dom";
import { DEFAULT_TIME_ZONE, isValidTimeZone } from "@/lib/agency";
import { buildReportModel } from "@/lib/report/view-model";
import { loadBeforeAfter, loadReportPages } from "@/lib/services/report-data";
import { ReportExtras, ReportCover, ExecutiveSummary, KeyFindings, NextSteps, Contacts } from "@/components/report/sections";
import PrintButton from "@/components/competitors/print-button";
import Link from "next/link";

// Public, unguessable link: keep it out of search results (the X-Robots-Tag header is set in next.config.ts).
export const metadata: Metadata = {
  title: "Website audit report",
  robots: { index: false, follow: false, nocache: true },
};

type Check = CheckLike;
type Crawler = { token: string; vendor: string; access: string };
type AiInfo = { search: Crawler[]; training: Crawler[]; note: string } | null;

export default function ReportPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams?: Promise<{ [key: string]: string | string[] | undefined }> }) {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-8 sm:py-10 print:max-w-none print:p-0">
      <Report params={params} searchParams={searchParams} />
    </main>
  );
}

async function Report({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams?: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const slug = slugSchema.safeParse((await params).slug);
  // Only "summary" is a public variant. Anything else (including "internal") is the normal report.
  const variant = (await searchParams)?.variant === "summary" ? "summary" : "public";
  if (!slug.success) notFound(); // wrong shape: do not even query the database
  await connectDb();
  // Lookup by the unique slug index. The base64 screenshots are megabytes, so they are dropped inside
  // the database and replaced by two flags; the image itself is served by ./screenshot/route.ts.
  const isImage = (path: string) => ({ $and: [{ $eq: [{ $type: path }, "string"] }, { $regexMatch: { input: { $ifNull: [path, ""] }, regex: /^data:image\/(jpeg|png|webp);base64,/ } }] });
  const [audit] = await Audit.aggregate([
    { $match: { slug: slug.data } },
    { $limit: 1 },
    { $addFields: { hasFullShot: isImage("$psi.fullPageScreenshot.screenshot.data"), hasFinalShot: isImage("$psi.finalScreenshot") } },
    { $project: { privateNotes: 0, "psi.finalScreenshot": 0, "psi.fullPageScreenshot.screenshot.data": 0 } },
  ]);
  if (!audit || !isPubliclyVisible(audit.share)) notFound(); // disabled, revoked and expired look like an unknown link

  await trackReportView(String(audit._id)); // best effort, after the response; never throws
  const checks = (audit.checks ?? []) as Check[];
  const ai = audit.aiCrawlers as AiInfo;
  // The clock is read after the database read, i.e. after request-time data (Cache Components rule).
  const phase = speedPhase(audit.speedState, new Date().getTime() - new Date(audit.createdAt).getTime());
  const stops = buildStops(checks, phase);
  const summary = journeySummary(stops);
  // Findings: every check that is not a verified pass, in report order, with its stop.
  // X-ray: only when real screenshot data was stored. Otherwise the Findings list below is the primary list.
  const views = stops.flatMap((s) => s.checks);
  const options = checks.length > 0 ? buildFixOptions(views) : [];
  const xray = buildXray(
    audit.psi ? ({ ...(audit.psi as XrayPsi), hasFullShot: audit.hasFullShot, hasFinalShot: audit.hasFinalShot } satisfies XrayPsi) : null,
    views.map((v) => ({ id: v.id, status: v.state })),
  );
  const viewOf = (id: string) => views.find((v) => v.id === id)!;
  const listItem = (checkId: string): ListItem => ({ title: viewOf(checkId).title, state: viewOf(checkId).state, stopId: stopOfCheck(checkId) });
  const screenshot = xray ? `/r/${slug.data}/screenshot${xray.imageKind === "final" ? "?kind=final" : ""}` : "";
  // Start the protected image request before waiting for the rest of the report.
  if (variant === "public" && checks.length && screenshot) preload(screenshot, { as: "image", fetchPriority: "high" });

  const id = String(audit._id);
  const [brand, pages, beforeAfter] = await Promise.all([
    readAgency().catch(() => null),
    variant === "public" ? loadReportPages(id).catch(() => []) : [],
    variant === "public" ? loadBeforeAfter(id).catch(() => null) : null,
  ]);
  const zone = brand?.agency.timeZone;
  const tz = zone && isValidTimeZone(zone) ? zone : DEFAULT_TIME_ZONE;
  const model = buildReportModel({ audit, agency: brand, pages, beforeAfter }, variant);
  const isDemo = audit.businessName.startsWith("DEV DEMO");
  const findings = stops.flatMap((s) => s.checks.filter((c) => c.state !== "pass").map((c) => ({ ...c, stop: s.label })));

  if (variant === "summary") {
    return (
      <article className="summary-page" data-variant="summary">
        {brand && <BrandHeader settings={brand} />}
        <header className="max-w-3xl">
          <p className="text-sm font-semibold text-ink-soft">Website audit summary</p>
          <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{audit.businessName}</h1>
          <p className="mt-1 break-all text-ink-soft">{audit.finalUrl || audit.url}</p>
        </header>
        <ExecutiveSummary m={model} />
        <KeyFindings m={model} compact />
        <NextSteps m={model} />
        <Contacts m={model} />
        <p className="no-print mt-8 flex flex-wrap items-center gap-4">
          <PrintButton />
          <Link href={`/r/${slug.data}`} className="font-semibold underline underline-offset-4">
            Full report
          </Link>
        </p>
        <p className="mt-6 max-w-prose text-sm text-ink-soft">{JS_CAVEAT}</p>
      </article>
    );
  }

  return (
    <article data-variant="public">
      <noscript>
        <style>{`
          article [role="region"], article .print-fixes { display: block }
          article form, article .print-button, article .xray-instructions, article [aria-expanded] .no-print, article .xray-handle { display: none }
        `}</style>
        <p className="no-print">All steps are expanded. Enable JavaScript to interact with the report or send an enquiry.</p>
      </noscript>
      {phase === "pending" && <SpeedRefresh />}
      <ReportCover m={model} tz={tz} />
      {brand && <BrandHeader settings={brand} />}
      <header className="max-w-3xl">
        <p className="text-sm font-semibold text-ink-soft">
          Website audit: {audit.businessName} &middot; {audit.finalUrl || audit.url} &middot; {new Date(audit.createdAt).toISOString().slice(0, 10)}
        </p>
        {checks.length === 0 ? (
          <p className="mt-4">No results were saved for this report.</p>
        ) : (
          <>
            <h1 className="mt-4 max-w-[16ch] text-balance font-display text-[2.25rem] font-extrabold leading-[1.02] tracking-tight sm:text-5xl lg:max-w-[22ch] lg:text-[3.5rem]">{summary.headline}</h1>
            <p className="mt-4 max-w-prose text-lg font-medium">{summary.subtext}</p>
          </>
        )}
        <p className="no-print print-button mt-4 flex flex-wrap items-center gap-4">
          <PrintButton />
          <Link prefetch={false} href={`/r/${slug.data}?variant=summary`} className="font-semibold underline underline-offset-4">
            One-page summary
          </Link>
        </p>
        <p className="mt-4 max-w-prose text-sm text-ink-soft">
          This is an automated check of what our crawler could read on your public website. It does not predict search
          rankings or whether AI tools will recommend you.
        </p>
      </header>

      {checks.length > 0 && (
        <div className={xray ? "lg:mt-10 lg:grid lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)] lg:items-start lg:gap-10" : "max-w-3xl"}>
          {xray && (
            <div className="mt-8 lg:mt-0">
              <XrayViewer
                src={screenshot}
                kind={xray.imageKind}
                width={xray.width}
                height={xray.height}
                outlines={xray.outlines}
                pins={xray.pins.map((p) => ({ ...p, ...listItem(p.checkId) }))}
                notFound={xray.notFound.map((n) => listItem(n.checkId))}
                unverified={xray.unverified.map((n) => listItem(n.checkId))}
                note={xray.note}
                isDemo={isDemo}
              />
            </div>
          )}
          <div className={xray ? "min-w-0 lg:[&>section:first-child]:mt-0" : undefined}>
          <JourneyPath stops={stops} initialOpen={initialOpenStop(stops)} />

          <section aria-labelledby="findings-heading" className="mt-10">
            <h2 id="findings-heading" className="font-display text-2xl font-extrabold tracking-tight">
              Findings
            </h2>
            {findings.length === 0 ? (
              <p className="mt-3">Every check we ran looked fine.</p>
            ) : (
              <ul className="mt-3 list-none border-t-2 border-ink p-0">
                {findings.map((c) => (
                  <li key={c.id} className="avoid-break border-b-2 border-ink py-4">
                    <h3 className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-lg font-extrabold">
                      {c.title}
                      <StatusChip state={c.state} />
                    </h3>
                    <p className="mt-1 text-sm text-ink-soft">{c.stop} step</p>
                    <p className="mt-2">{c.evidence}</p>
                    {c.showAdvice && c.recommendation && <p className="mt-2">Suggestion: {c.recommendation}</p>}
                    {c.showAdvice && c.service && <p className="mt-1 text-sm text-ink-soft">Related service: {c.service}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
          </div>
        </div>
      )}

      <section className="avoid-break mt-10 max-w-3xl border-2 border-ink p-4">
        <h2 className="font-display text-xl font-extrabold">AI crawler access (information only)</h2>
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

      <p className="mt-6 max-w-prose text-sm text-ink-soft">{JS_CAVEAT}</p>

      {checks.length > 0 && <ReportExtras m={model} tz={tz} />}

      <FixPlan slug={slug.data} options={options} />
      {brand && <BrandFooter settings={brand} />}
    </article>
  );
}
