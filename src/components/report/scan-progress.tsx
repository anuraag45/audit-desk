import { cn } from "@/lib/utils";
import { StatusChip, STATE_LABEL } from "@/components/report/status-chip";
import { STEP_LABEL, type RowStatus, type ScanRow, type ScanState } from "@/lib/report/scan";
import type { ScanStep } from "@/lib/audit-runner";

const doneWord = (s: RowStatus | undefined) => STATE_LABEL[s ?? "unknown"];

function RowChip({ row }: { row: ScanRow }) {
  const base = "inline-flex items-center gap-1.5 px-2 py-0.5 text-sm font-semibold leading-snug";
  if (row.state === "done") return <StatusChip state={row.status ?? "unknown"} />;
  if (row.state === "running")
    return (
      <span data-chip="running" className={cn(base, "border-2 border-dotted border-pending text-pending")}>
        {/* Pulses only when the user has not asked for reduced motion; otherwise a still square. */}
        <span aria-hidden="true" className="size-2.5 bg-pending motion-safe:animate-pulse" />
        Running
      </span>
    );
  if (row.state === "failed-to-run") return <span data-chip="failed-to-run" className={cn(base, "border-2 border-dashed border-unknown text-unknown")}>Did not run</span>;
  return <span data-chip="waiting" className={cn(base, "border-2 border-transparent text-ink-soft")}>Waiting</span>;
}

const STEP_WORD = { waiting: "waiting", running: "in progress", done: "done", unreachable: "could not be reached" } as const;

// Shows the real checks and the real fetches as they start and finish. There is deliberately no
// percentage and no bar: how long a fetch takes is up to the clinic's server.
export default function ScanProgress({ scan }: { scan: ScanState }) {
  const finished = scan.rows.filter((r) => r.state === "done");
  return (
    <section aria-label="Audit progress" className="mt-6 border-2 border-ink p-4">
      <p className="text-sm text-ink-soft">
        Four of these checks are instant calculations that finish as soon as their page has been read. The waiting is the real
        requests to the clinic&apos;s site and, for speed, to PageSpeed Insights.
      </p>
      <ol className="mt-3 divide-y divide-ink/20" data-testid="scan-rows">
        {scan.rows.map((r) => (
          <li key={r.id} data-row={r.id} data-state={r.state} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
            <div>
              <div className="font-semibold">{r.label}</div>
              {(r.state === "running" || r.state === "waiting") && <div className="text-sm text-ink-soft">{r.state === "waiting" ? "Not started" : r.waitsFor}</div>}
            </div>
            <RowChip row={r} />
          </li>
        ))}
      </ol>
      <ul className="mt-3 border-t-2 border-ink/20 pt-3 text-sm" data-testid="scan-steps" aria-label="Requests to your site">
        {(Object.keys(STEP_LABEL) as ScanStep[]).map((k) => (
          <li key={k} data-step={k} data-state={scan.steps[k]}>
            {STEP_LABEL[k]}: {STEP_WORD[scan.steps[k]]}
          </li>
        ))}
      </ul>
      {/* Screen readers: only newly added lines are announced. */}
      <ul className="sr-only" aria-live="polite" aria-relevant="additions">
        {finished.map((r) => (
          <li key={r.id}>
            {r.label} check finished: {doneWord(r.status)}
          </li>
        ))}
        {scan.rows.filter((r) => r.state === "failed-to-run").map((r) => (
          <li key={r.id}>{r.label} check did not run</li>
        ))}
      </ul>
    </section>
  );
}
