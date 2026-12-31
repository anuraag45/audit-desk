import { CATEGORY_LABEL, SEVERITY_LABEL, type Finding, type ReportModel } from "@/lib/report/view-model";
import type { PsiMetrics } from "@/lib/audit-v2/psi-metrics";
import { cn } from "@/lib/utils";

// Server components that render a ReportModel. No client JavaScript, no data of their own: everything shown
// here was put into the model by buildReportModel, which already applied the variant rules.
const H2 = "font-display text-2xl font-extrabold tracking-tight";
const day = (iso: string, tz: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: tz }).format(new Date(iso));

// Severity is always a word, never colour alone.
function Sev({ s }: { s: Finding["severity"] }) {
  return <span className={cn("inline-flex items-center border-2 px-2 text-sm font-bold", s === "critical" || s === "high" ? "border-fail text-fail" : "border-ink text-ink")}>{SEVERITY_LABEL[s]}</span>;
}

export function ReportCover({ m, tz }: { m: ReportModel; tz: string }) {
  // Shown only when printing: the first page of a printed or saved report. On screen the existing header is the cover.
  return (
    <section aria-label="Cover" className="print-cover hidden print:flex" data-testid="report-cover">
      <div className="flex min-h-[230mm] flex-col justify-between">
        <p className="text-lg font-extrabold">{m.cover.preparedBy || "Website audit"}</p>
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide">Website audit report</p>
          <p className="mt-3 font-display text-5xl font-extrabold leading-tight">{m.cover.businessName}</p>
          <p className="mt-3 break-all text-xl">{m.cover.url}</p>
          <p className="mt-6 text-lg">{day(m.cover.dateIso, tz)}</p>
          {m.cover.introduction && <p className="mt-6 max-w-prose">{m.cover.introduction}</p>}
        </div>
        <p className="text-sm">Automated check of what a crawler could read on the public website on the date shown.</p>
      </div>
    </section>
  );
}

export function ExecutiveSummary({ m }: { m: ReportModel }) {
  const s = m.summary;
  const sevs = (["critical", "high", "medium", "low", "info"] as const).filter((k) => s.bySeverity[k] > 0);
  return (
    <section aria-labelledby="exec-h" className="report-section mt-10 max-w-3xl" data-testid="exec-summary">
      <h2 id="exec-h" className={H2}>
        Executive summary
      </h2>
      <p className="mt-3 text-lg font-medium">
        {s.problems === 0 ? "No verified problems were found in the checks that could be measured." : `${s.problems} verified ${s.problems === 1 ? "problem" : "problems"} found.`}
        {sevs.length > 0 && <span className="font-normal"> By severity: {sevs.map((k) => `${s.bySeverity[k]} ${SEVERITY_LABEL[k].toLowerCase()}`).join(", ")}.</span>}
      </p>
      <ul className="mt-2 list-disc pl-5 text-sm">
        <li>{s.passed} checks looked fine.</li>
        <li>{s.unverified} checks could not be verified. These are not counted as problems.</li>
        {s.coverage !== null && <li>Coverage of the extended checks: {Math.round(s.coverage * 100)}% measured.</li>}
        {s.score && (
          <li>
            Audit Desk score (not a Lighthouse score, method version {s.score.version}): {s.score.value === null ? "not shown, too few checks could be measured" : `${s.score.value} out of 100`}.
          </li>
        )}
      </ul>
    </section>
  );
}

export function BusinessInfo({ m, tz }: { m: ReportModel; tz: string }) {
  const b = m.business;
  const rows: [string, string][] = [
    ["Business", b.name],
    ["Website", b.finalUrl || b.url],
    ["Type", b.type],
    ["Audit date", day(b.dateIso, tz)],
    ...(b.pagesAudited ? ([["Pages checked", String(b.pagesAudited)]] as [string, string][]) : []),
  ];
  return (
    <section aria-labelledby="biz-h" className="report-section mt-10 max-w-3xl">
      <h2 id="biz-h" className={H2}>
        About this business
      </h2>
      <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="avoid-break border-t border-ink/30 pt-2">
            <dt className="text-sm text-ink-soft">{k}</dt>
            <dd className="break-all font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function FindingCard({ f, compact = false }: { f: Finding; compact?: boolean }) {
  return (
    <li className={cn("avoid-break border-b-2 border-ink", compact ? "py-2 print:py-1.5" : "py-4")}>
      <h3 className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-lg font-extrabold">
        {f.name}
        <Sev s={f.severity} />
      </h3>
      <p className="mt-1 text-sm text-ink-soft">
        {CATEGORY_LABEL[f.category]} &middot; {f.service}
      </p>
      <p className="mt-2">{f.evidence}</p>
      {!compact && f.severityReason && <p className="mt-1 text-sm text-ink-soft">Why this severity: {f.severityReason}</p>}
      {f.recommendation && <p className="mt-2">Suggestion: {f.recommendation}</p>}
    </li>
  );
}

export function KeyFindings({ m, compact = false }: { m: ReportModel; compact?: boolean }) {
  if (m.keyFindings.length === 0) return null;
  return (
    <section aria-labelledby="key-h" className="mt-10 max-w-3xl" data-testid="key-findings">
      <h2 id="key-h" className={H2}>
        Key findings
      </h2>
      <p className="mt-1 text-sm text-ink-soft">The most important verified problems, ordered by severity, then by service.</p>
      <ol className="mt-3 list-none border-t-2 border-ink p-0">{m.keyFindings.map((f) => <FindingCard key={f.id} f={f} compact={compact} />)}</ol>
    </section>
  );
}

export function PrioritisedFindings({ m }: { m: ReportModel }) {
  if (m.moreFindings.length === 0 && m.unverifiedNames.length === 0) return null;
  return (
    <section aria-labelledby="prio-h" className="mt-10 max-w-3xl" data-testid="prioritised-findings">
      <h2 id="prio-h" className={H2}>
        Other findings by priority
      </h2>
      {m.moreFindings.length > 0 && <ol className="mt-3 list-none border-t-2 border-ink p-0">{m.moreFindings.map((f) => <FindingCard key={f.id} f={f} />)}</ol>}
      {m.unverifiedNames.length > 0 && (
        <p className="mt-4 text-sm">
          <span className="font-semibold">Could not verify (not counted as problems): </span>
          {m.unverifiedNames.join(", ")}.
        </p>
      )}
    </section>
  );
}

const STATUS_WORD: Record<string, string> = { pass: "Looks fine", fail: "Needs attention", warning: "Worth a look", unknown: "Could not verify" };

export function Categories({ m }: { m: ReportModel }) {
  if (m.categories.length === 0) return null;
  return (
    <section aria-labelledby="cat-h" className="mt-10 max-w-3xl" data-testid="categories">
      <h2 id="cat-h" className={H2}>
        Results by category
      </h2>
      {m.categories.map((c) => (
        <div key={c.category} className="avoid-break mt-5">
          <h3 className="text-lg font-extrabold">{c.label}</h3>
          <p className="text-sm text-ink-soft">
            {c.counts.pass} fine, {c.counts.fail + c.counts.warning} to look at, {c.counts.unknown} could not be verified.
          </p>
          <ul className="mt-2 list-none divide-y divide-ink/30 border-y border-ink/60 p-0 text-sm">
            {c.items.map((i, k) => (
              <li key={k} className="grid gap-x-3 py-1.5 sm:grid-cols-[minmax(0,14rem)_8rem_minmax(0,1fr)]">
                <span className="font-semibold">{i.name}</span>
                <span>{STATUS_WORD[i.status] ?? i.status}</span>
                <span className="text-ink-soft">{i.evidence}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

const sec = (ms?: number) => (ms === undefined ? "Not measured" : `${(ms / 1000).toFixed(1)} s`);
const sc = (n?: number) => (n === undefined ? "Not measured" : `${n} / 100`);

function MetricsTable({ title, p }: { title: string; p: PsiMetrics | null }) {
  if (!p) return <p className="mt-2 text-sm">{title}: not measured for this audit.</p>;
  const f = p.field;
  return (
    <div className="avoid-break mt-4">
      <h3 className="text-lg font-extrabold">{title}</h3>
      <p className="text-sm text-ink-soft">Lighthouse {p.lighthouseVersion ?? "version unknown"}, run on {p.fetchedAt.slice(0, 10)}.</p>
      <table className="mt-2 w-full border-collapse text-left text-sm">
        <caption className="sr-only">{title}: lab measurements from one simulated run, and field data from real visitors</caption>
        <thead>
          <tr className="border-b-2 border-ink">
            <th scope="col" className="py-1 pr-3">Measure</th>
            <th scope="col" className="py-1 pr-3">Value</th>
            <th scope="col" className="py-1">Kind</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink/30">
          <tr><th scope="row" className="py-1 pr-3 font-semibold">Performance score</th><td className="pr-3">{sc(p.scores.performance)}</td><td>Lab</td></tr>
          <tr><th scope="row" className="py-1 pr-3 font-semibold">Accessibility score</th><td className="pr-3">{sc(p.scores.accessibility)}</td><td>Lab</td></tr>
          <tr><th scope="row" className="py-1 pr-3 font-semibold">Largest Contentful Paint</th><td className="pr-3">{sec(p.lab.lcpMs)}</td><td>Lab</td></tr>
          <tr><th scope="row" className="py-1 pr-3 font-semibold">Cumulative Layout Shift</th><td className="pr-3">{p.lab.cls === undefined ? "Not measured" : p.lab.cls.toFixed(2)}</td><td>Lab</td></tr>
          <tr><th scope="row" className="py-1 pr-3 font-semibold">Total Blocking Time</th><td className="pr-3">{p.lab.tbtMs === undefined ? "Not measured" : `${Math.round(p.lab.tbtMs)} ms`}</td><td>Lab</td></tr>
          <tr><th scope="row" className="py-1 pr-3 font-semibold">Real visitors, LCP</th><td className="pr-3">{f.present && f.lcp ? sec(f.lcp.ms) : "No field data"}</td><td>Field</td></tr>
          <tr><th scope="row" className="py-1 pr-3 font-semibold">Real visitors, CLS</th><td className="pr-3">{f.present && f.cls ? f.cls.value.toFixed(2) : "No field data"}</td><td>Field</td></tr>
        </tbody>
      </table>
    </div>
  );
}

export function Metrics({ m }: { m: ReportModel }) {
  if (!m.metrics || (!m.metrics.mobile && !m.metrics.desktop)) return null;
  return (
    <section aria-labelledby="met-h" className="mt-10 max-w-3xl" data-testid="metrics">
      <h2 id="met-h" className={H2}>
        Speed and quality metrics
      </h2>
      <p className="mt-1 text-sm text-ink-soft">Lab numbers come from one simulated run and move a little between runs. Field numbers come from real Chrome visitors and exist only when Google has enough data. The two are never mixed.</p>
      <MetricsTable title="Mobile" p={m.metrics.mobile} />
      <MetricsTable title="Desktop" p={m.metrics.desktop} />
    </section>
  );
}

export function PageFindings({ m }: { m: ReportModel }) {
  if (m.pages.length === 0) return null;
  return (
    <section aria-labelledby="pages-h" className="mt-10 max-w-3xl" data-testid="page-findings">
      <h2 id="pages-h" className={H2}>
        Page findings
      </h2>
      <table className="mt-3 w-full border-collapse text-left text-sm">
        <caption className="sr-only">Pages checked and the number of problems found on each</caption>
        <thead>
          <tr className="border-b-2 border-ink">
            <th scope="col" className="py-1 pr-3">Page</th>
            <th scope="col" className="py-1 pr-3">Problems</th>
            <th scope="col" className="py-1">Could not verify</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink/30">
          {m.pages.map((p) => (
            <tr key={p.url} className="avoid-break">
              <th scope="row" className="break-all py-1.5 pr-3 font-normal">
                <span className="font-semibold">{p.title || "Untitled page"}</span>
                <br />
                <span className="text-ink-soft">{p.url}</span>
              </th>
              <td className="pr-3">{p.problems}</td>
              <td>{p.unverified}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function BeforeAfterLink({ m, tz }: { m: ReportModel; tz: string }) {
  const b = m.beforeAfter;
  if (!b) return null;
  return (
    <section aria-labelledby="ba-h" className="report-section mt-10 max-w-3xl" data-testid="before-after">
      <h2 id="ba-h" className={H2}>
        Before and after
      </h2>
      {b.compatible ? (
        <p className="mt-2">
          Compared with the audit of {day(new Date(b.earlierDate).toISOString(), tz)}: {b.resolved} resolved, {b.newProblems} new, {b.unchanged} unchanged. These are changes in what the checks found, not a business result.
        </p>
      ) : (
        <p className="mt-2">An earlier audit exists, but the two were measured in ways that cannot be compared.</p>
      )}
      <p className="mt-2 no-print">
        <a href={b.href} className="font-semibold underline underline-offset-4">
          See the full before and after report
        </a>
      </p>
    </section>
  );
}

export function NextSteps({ m }: { m: ReportModel }) {
  return (
    <section aria-labelledby="next-h" className="report-section mt-10 max-w-3xl" data-testid="next-steps">
      <h2 id="next-h" className={H2}>
        Suggested next steps
      </h2>
      {m.nextSteps.length === 0 ? (
        <p className="mt-2">No verified problems need action. Run the audit again after any website change to confirm.</p>
      ) : (
        <ol className="mt-2 list-decimal pl-5">
          {m.nextSteps.map((s, i) => (
            <li key={i} className="avoid-break py-1">
              {s.text} <span className="text-sm text-ink-soft">(Service: {s.service})</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function Contacts({ m }: { m: ReportModel }) {
  if (m.contact.lines.length === 0 && !m.cta) return null;
  return (
    <section aria-labelledby="contact-h" className="report-section mt-10 max-w-3xl" data-testid="contacts">
      <h2 id="contact-h" className={H2}>
        Contact
      </h2>
      {m.contact.lines.length > 0 && (
        <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {m.contact.lines.map((l) => (
            <div key={l.label} className="avoid-break">
              <dt className="text-sm text-ink-soft">{l.label}</dt>
              <dd className="break-all font-semibold">{l.href ? <a href={l.href} className="underline underline-offset-4">{l.value}</a> : l.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {m.cta && (
        <p className="mt-4">
          <a href={m.cta.url} rel="noopener noreferrer" className="inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold underline-offset-4 hover:underline">
            {m.cta.label}
          </a>
        </p>
      )}
    </section>
  );
}

export function InternalPanel({ m }: { m: ReportModel }) {
  if (!m.internal) return null;
  const i = m.internal;
  return (
    <section aria-labelledby="int-h" className="report-section mt-6 max-w-3xl border-2 border-fail p-4" data-testid="internal-panel">
      <h2 id="int-h" className="font-display text-xl font-extrabold">
        Internal only: do not share
      </h2>
      <p className="mt-1 text-sm">This variant is only for you. It is never served to the public link.</p>
      <h3 className="mt-3 font-semibold">Private notes</h3>
      <p className="whitespace-pre-wrap">{i.privateNotes || "No notes."}</p>
      <h3 className="mt-3 font-semibold">Value on linked prospects and leads</h3>
      {i.estimates.length === 0 ? (
        <p className="text-sm">None recorded.</p>
      ) : (
        <ul className="list-disc pl-5 text-sm">
          {i.estimates.map((e, k) => (
            <li key={k}>
              {e.label}: {e.amount} {e.currency} ({e.kind === "estimate" ? "Estimate, not revenue" : "Recorded by you"})
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The sections added below the existing public report, in reading order. */
export function ReportExtras({ m, tz }: { m: ReportModel; tz: string }) {
  return (
    <>
      <ExecutiveSummary m={m} />
      <BusinessInfo m={m} tz={tz} />
      <KeyFindings m={m} />
      <PrioritisedFindings m={m} />
      <Categories m={m} />
      <Metrics m={m} />
      <PageFindings m={m} />
      <BeforeAfterLink m={m} tz={tz} />
      <NextSteps m={m} />
      <Contacts m={m} />
    </>
  );
}
