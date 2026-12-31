// Private audit detail: extended (phase 3) results, the Audit Desk score and stored PageSpeed
// metrics with lab and field in separate blocks. Server component, no client JS except the run button.
// Every string from a check can contain text from the audited site, so it is rendered as plain text
// (React escapes it); nothing here uses dangerouslySetInnerHTML.
import type { Category, RichCheck, RichStatus } from "@/lib/audit-v2/types";
import { CATEGORIES } from "@/lib/audit-v2/types";
import type { PsiMetrics } from "@/lib/audit-v2/psi-metrics";
import { SCORE_VERSION } from "@/lib/audit-v2/score";
import RunExtended from "./run-extended";
import RunLighthouse from "./run-lighthouse";

const CATEGORY_LABEL: Record<Category, string> = {
  seo: "SEO",
  performance: "Performance",
  accessibility: "Accessibility",
  mobile: "Mobile",
  configuration: "Configuration",
  business: "Business signals",
  technology: "Technology indicators",
};
// Word, shape and border differ per status so colour is never the only signal.
const STATUS: Record<RichStatus, { label: string; cls: string; mark: string }> = {
  pass: { label: "Looks fine", cls: "border-2 border-pass text-pass", mark: "✓" },
  fail: { label: "Needs attention", cls: "border-2 border-fail bg-fail text-white", mark: "✗" },
  warning: { label: "Worth a look", cls: "border-2 border-ink", mark: "!" },
  unknown: { label: "Could not verify", cls: "border-2 border-dashed border-unknown text-unknown", mark: "?" },
  not_applicable: { label: "Not applicable", cls: "border border-ink/50 text-ink-soft", mark: "-" },
};

export type ExtendedView = {
  id: string;
  checks: RichCheck[];
  legacy: RichCheck[];
  extendedAt: string | null;
  score: { value: number | null; coverage: number | null; version: string | null };
  psiMetrics: PsiMetrics | null;
  psiDesktop?: PsiMetrics | null;
  /** Date formatter bound to the agency time zone. */
  when: (iso: string) => string;
};

function Chip({ status }: { status: RichStatus }) {
  const s = STATUS[status];
  return (
    <span data-chip={status} className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-sm font-semibold ${s.cls}`}>
      <span aria-hidden="true">{s.mark}</span>
      {s.label}
    </span>
  );
}

function CheckRow({ c }: { c: RichCheck }) {
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-semibold">{c.name}</h4>
        <Chip status={c.status} />
        {c.severity && <span className="border border-ink px-1 text-sm">Severity: {c.severity}</span>}
      </div>
      <p className="mt-1 text-sm">
        <span className="font-semibold">Evidence: </span>
        {c.evidence}
      </p>
      {c.severityReason && (
        <p className="mt-1 text-sm">
          <span className="font-semibold">Why this severity: </span>
          {c.severityReason}
        </p>
      )}
      <p className="mt-1 text-sm text-ink-soft">{c.explanation}</p>
      {(c.status === "fail" || c.status === "warning") && (
        <p className="mt-1 text-sm">
          <span className="font-semibold">Recommendation: </span>
          {c.recommendation} <span className="text-ink-soft">Service: {c.service}.</span>
        </p>
      )}
      {c.limitations.length > 0 && (
        <details className="mt-1 text-sm">
          <summary className="cursor-pointer underline underline-offset-2">Limits of this check</summary>
          <ul className="mt-1 list-disc pl-5 text-ink-soft">
            {c.limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </details>
      )}
      <p className="mt-1 text-xs text-ink-soft">
        Source: {c.source}. Measured {c.measuredAt.slice(0, 16).replace("T", " ")} UTC.
        {c.thresholdSource && (
          <>
            {" "}
            Threshold source:{" "}
            <a className="break-all underline underline-offset-2" href={c.thresholdSource} rel="noreferrer noopener">
              {c.thresholdSource}
            </a>
          </>
        )}
      </p>
    </li>
  );
}

const fmtS = (ms?: number) => (ms === undefined ? "Not available" : `${(ms / 1000).toFixed(1)} s`);

function PsiBlocks({ m, label, testId }: { m: PsiMetrics; label: string; testId: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2" data-testid={testId}>
      <div className="border-2 border-ink p-3">
        <h3 className="font-semibold">Lab data (simulated, {label})</h3>
        <p className="text-sm text-ink-soft">One Lighthouse run. It varies between runs and is not what real visitors experienced.</p>
        <dl className="mt-2 text-sm">
          {[
            ["Lighthouse performance score", m.scores.performance === undefined ? "Not available" : `${m.scores.performance} / 100`],
            ["Largest Contentful Paint", fmtS(m.lab.lcpMs)],
            ["First Contentful Paint", fmtS(m.lab.fcpMs)],
            ["Total Blocking Time", m.lab.tbtMs === undefined ? "Not available" : `${Math.round(m.lab.tbtMs)} ms`],
            ["Cumulative Layout Shift", m.lab.cls === undefined ? "Not available" : m.lab.cls.toFixed(3)],
            ["Speed Index", fmtS(m.lab.speedIndexMs)],
          ].map(([k, val]) => (
            <div key={k} className="flex justify-between gap-3 border-t border-ink/30 py-1">
              <dt>{k}</dt>
              <dd className="font-semibold">{val}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="border-2 border-ink p-3">
        <h3 className="font-semibold">Field data (real Chrome users)</h3>
        <p className="text-sm text-ink-soft">75th percentile over 28 days from the Chrome UX Report. Not filled in from lab numbers.</p>
        {m.field.present ? (
          <dl className="mt-2 text-sm">
            {[
              ["Largest Contentful Paint", m.field.lcp ? `${fmtS(m.field.lcp.ms)} (${m.field.lcp.category ?? "no category"})` : "Not reported"],
              ["Cumulative Layout Shift", m.field.cls ? `${m.field.cls.value.toFixed(2)} (${m.field.cls.category ?? "no category"})` : "Not reported"],
              ["Interaction to Next Paint", m.field.inp ? `${Math.round(m.field.inp.ms)} ms (${m.field.inp.category ?? "no category"})` : "Not reported"],
            ].map(([k, val]) => (
              <div key={k} className="flex justify-between gap-3 border-t border-ink/30 py-1">
                <dt>{k}</dt>
                <dd className="font-semibold">{val}</dd>
              </div>
            ))}
            <p className="mt-1 text-ink-soft">Scope: {m.field.scope === "origin" ? "whole site" : "this page"}.</p>
          </dl>
        ) : (
          <p className="mt-2 text-sm font-semibold">Not enough real-user data for this page or site.</p>
        )}
      </div>
    </div>
  );
}

export default function ExtendedResults({ v }: { v: ExtendedView }) {
  const ran = v.extendedAt !== null;
  const m = v.psiMetrics;
  return (
    <section aria-labelledby="ext-h" className="space-y-4">
      <div>
        <h2 id="ext-h" className="text-lg font-extrabold">
          Extended checks
        </h2>
        <p className="mt-1 text-sm text-ink-soft">
          Additional checks stored separately from the five checks above. &ldquo;Could not verify&rdquo; means we could not tell and is never counted as a failure. Our crawler does not run JavaScript.
        </p>
        <RunExtended id={v.id} hasResults={ran} />
        {ran && <p className="mt-1 text-sm text-ink-soft">Last run {v.when(v.extendedAt!)}.</p>}
      </div>

      {ran && (
        <div className="border-2 border-ink p-3" data-testid="audit-score">
          <h3 className="font-semibold">Audit Desk score (not a Lighthouse score)</h3>
          {v.score.value === null ? (
            <p className="mt-1">
              <strong>Score not available.</strong> Fewer than half of the applicable checks could be measured.
            </p>
          ) : (
            <p className="mt-1">
              <strong className="font-display text-2xl">{v.score.value}</strong> out of 100
            </p>
          )}
          <p className="text-sm">
            Coverage: {v.score.coverage === null ? "not recorded" : `${Math.round(v.score.coverage * 100)}% of applicable checks were measured`}. Score version {v.score.version ?? SCORE_VERSION}.
          </p>
          <p className="mt-1 text-sm text-ink-soft">
            A weighted summary of our own checks, defined in docs/audit-checks.md. It is separate from the Lighthouse scores, which are shown unchanged under Mobile speed and below, and the two are
            not comparable.
          </p>
        </div>
      )}

      {m ? (
        <PsiBlocks m={m} label="mobile" testId="psi-blocks" />
      ) : (
        <p className="text-sm text-ink-soft">No PageSpeed metrics are stored for this audit. Run the speed test to record lab and field numbers.</p>
      )}
      {v.psiDesktop && <PsiBlocks m={v.psiDesktop} label="desktop" testId="psi-blocks-desktop" />}
      <div>
        <h3 className="font-semibold">Extra PageSpeed runs</h3>
        <p className="text-sm text-ink-soft">
          Desktop numbers and the Lighthouse accessibility, contrast and tap target results are unknown until these runs are made. Each run uses one PageSpeed request.
        </p>
        <RunLighthouse id={v.id} hasDesktop={!!v.psiDesktop} />
      </div>
      {m && m.opportunities.length > 0 && (
        <div className="text-sm">
          <h3 className="font-semibold">Lighthouse opportunities (as reported by Lighthouse)</h3>
          <ul className="mt-1 list-disc pl-5">
            {m.opportunities.map((o) => (
              <li key={o.id}>
                {o.title}
                {o.savingsMs ? `, about ${(o.savingsMs / 1000).toFixed(1)} s` : ""}
                {o.savingsBytes ? `, about ${Math.round(o.savingsBytes / 1024)} KiB` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      {ran &&
        CATEGORIES.map((cat) => {
          const list = [...v.legacy, ...v.checks].filter((c) => c.category === cat);
          if (list.length === 0) return null;
          return (
            <div key={cat}>
              <h3 className="font-semibold">{CATEGORY_LABEL[cat]}</h3>
              <ul className="divide-y divide-ink/30 border-y-2 border-ink">
                {list.map((c) => (
                  <CheckRow key={c.id} c={c} />
                ))}
              </ul>
            </div>
          );
        })}
    </section>
  );
}
