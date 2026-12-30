// Shared by the private compare page and the public before/after page. Server component, no client JS.
// Receives a finished Comparison (src/lib/audit-v2/compare.ts) and renders it without adding any claim:
// no business outcome is ever stated, "within normal variation" is shown as such, and unavailable
// stays unavailable. It never renders audit ids, slugs or private notes.
import type { CheckChange, Comparison, MetricRow } from "@/lib/audit-v2/compare";

const VERDICT: Record<MetricRow["verdict"], string> = {
  improved: "Improved",
  worse: "Worse",
  within_variation: "Within normal variation",
  unchanged: "Same",
  not_comparable: "Not compared",
  unavailable: "Not measured",
};
const STATUS_WORD: Record<string, string> = { pass: "looks fine", fail: "needs attention", warning: "worth a look", unknown: "could not verify", not_applicable: "not applicable", absent: "not checked" };

function fmtValue(m: MetricRow, v: number | null): string {
  if (v === null) return "Not measured";
  if (m.unit === "ms") return `${(v / 1000).toFixed(1)} s`;
  if (m.unit === "cls") return v.toFixed(3);
  return `${Math.round(v)} / 100`;
}
function fmtDelta(m: MetricRow): string {
  if (m.delta === null) return "No difference calculated";
  const sign = m.delta > 0 ? "+" : m.delta < 0 ? "-" : "";
  const abs = Math.abs(m.delta);
  if (m.unit === "ms") return `${sign}${(abs / 1000).toFixed(1)} s`;
  if (m.unit === "cls") return `${sign}${abs.toFixed(3)}`;
  return `${sign}${Math.round(abs)} points`;
}

function ChangeList({ title, empty, items, note }: { title: string; empty: string; items: CheckChange[]; note?: string }) {
  return (
    <div>
      <h3 className="font-semibold">
        {title} ({items.length})
      </h3>
      {note && <p className="text-sm text-ink-soft">{note}</p>}
      {items.length === 0 ? (
        <p className="mt-1 text-sm text-ink-soft">{empty}</p>
      ) : (
        <ul className="mt-1 divide-y divide-ink/30 border-y-2 border-ink">
          {items.map((c) => (
            <li key={c.id} className="py-2 text-sm">
              <span className="font-semibold">{c.name}</span>: {STATUS_WORD[c.from]} then {STATUS_WORD[c.to]}
              {c.severity && (c.to === "fail" || c.to === "warning") ? ` (${c.severity})` : ""}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function ComparisonView({ c, fmt }: { c: Comparison; fmt: (iso: string) => string }) {
  const k = c.checks;
  return (
    <div className="space-y-6">
      <section aria-labelledby="cmp-sum">
        <h2 id="cmp-sum" className="text-lg font-extrabold">
          Summary
        </h2>
        <p className="mt-1">
          Earlier audit: <strong>{fmt(c.before.createdAt)}</strong>. Later audit: <strong>{fmt(c.after.createdAt)}</strong>.
        </p>
        {c.countsComparable ? (
          <p className="mt-1" data-testid="cmp-counts">
            {k.resolved.length} check(s) resolved, {k.new.length} new problem(s), {c.metrics.filter((m) => m.verdict === "improved").length} measurement(s) improved beyond normal variation, {c.metrics.filter((m) => m.verdict === "worse").length} worse.
          </p>
        ) : (
          <p className="mt-1 font-semibold" data-testid="cmp-counts">
            No totals are given because the audits may describe different sites.
          </p>
        )}
        <p className="mt-1 text-sm text-ink-soft">This compares what our checks could see on the two dates. It does not show what happened to visitors, enquiries or sales, and it does not prove that a change on the site caused a difference.</p>
      </section>

      {c.conditionsDiffer.length > 0 && (
        <section aria-labelledby="cmp-cond" className="border-2 border-ink p-3" data-testid="cmp-conditions">
          <h2 id="cmp-cond" className="text-lg font-extrabold">
            Conditions differ
          </h2>
          <p className="text-sm text-ink-soft">The audits were not measured in the same way. Affected numbers are left out of the totals above.</p>
          <ul className="mt-2 list-disc pl-5 text-sm">
            {c.conditionsDiffer.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="cmp-met">
        <h2 id="cmp-met" className="text-lg font-extrabold">
          Measurements
        </h2>
        <div className="mt-2 overflow-x-auto" tabIndex={0} role="region" aria-label="Measurements table, scrolls sideways on small screens">
          <table className="w-full min-w-[34rem] border-2 border-ink text-left text-sm">
            <caption className="sr-only">Measurements in the earlier and later audit</caption>
            <thead>
              <tr className="border-b-2 border-ink">
                <th scope="col" className="p-2">
                  Measurement
                </th>
                <th scope="col" className="p-2">
                  Earlier
                </th>
                <th scope="col" className="p-2">
                  Later
                </th>
                <th scope="col" className="p-2">
                  Result
                </th>
              </tr>
            </thead>
            <tbody>
              {c.metrics.map((m) => (
                <tr key={m.id} className="border-t border-ink/30 align-top" data-metric={m.id}>
                  <th scope="row" className="p-2 font-semibold">
                    {m.label}
                  </th>
                  <td className="p-2">{fmtValue(m, m.before)}</td>
                  <td className="p-2">{fmtValue(m, m.after)}</td>
                  <td className="p-2">
                    <span className="font-semibold">{VERDICT[m.verdict]}</span>
                    {m.delta !== null && m.delta !== 0 && <span> ({fmtDelta(m)})</span>}
                    <span className="block text-ink-soft">{m.note}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-1 text-sm text-ink-soft">Lab = one simulated test, which varies between runs. Field = real Chrome users over 28 days, available only for sites with enough visitors. The two are never compared with each other.</p>
      </section>

      <section aria-labelledby="cmp-chk" className="space-y-4">
        <h2 id="cmp-chk" className="text-lg font-extrabold">
          Checks
        </h2>
        <ChangeList title="Resolved" items={k.resolved} empty="No check moved from a problem to looks fine." note="Needed attention or was worth a look before, looks fine now." />
        <ChangeList title="New problems" items={k.new} empty="No check moved from looks fine to a problem." note="Looked fine before, needs attention or is worth a look now." />
        <ChangeList title="Unchanged" items={k.unchanged} empty="No unchanged checks." />
        <ChangeList title="Previously not measurable" items={k.previouslyUnavailable} empty="Nothing was newly measurable." note="Could not be verified, or was not run, in the earlier audit. These are not treated as new problems because they may have been there before." />
        <ChangeList title="No longer measurable" items={k.nowUnavailable} empty="Nothing became unmeasurable." note="Measured before but could not be verified now. This says something about our measuring, not about the site." />
        <ChangeList title="Measured by a different method" items={k.methodsDiffer} empty="No check changed method." note="Not compared." />
        {k.stillUnavailable > 0 && <p className="text-sm text-ink-soft">{k.stillUnavailable} check(s) could not be verified in either audit.</p>}
      </section>
    </div>
  );
}
