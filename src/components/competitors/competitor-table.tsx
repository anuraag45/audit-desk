// Competitor comparison table and sourced findings. Server component, shared by the dashboard page and the print view.
import type { Cell, Findings, Table } from "@/lib/audit-v2/competitors";
import type { RichStatus } from "@/lib/audit-v2/types";

const WORD: Record<RichStatus | "absent", { label: string; mark: string }> = {
  pass: { label: "Looks fine", mark: "✓" },
  fail: { label: "Needs attention", mark: "✗" },
  warning: { label: "Worth a look", mark: "!" },
  unknown: { label: "Could not verify", mark: "?" },
  not_applicable: { label: "Not applicable", mark: "-" },
  absent: { label: "Not checked", mark: "?" },
};

function CellView({ cell }: { cell: Cell }) {
  if (cell.kind === "score")
    return cell.value === null ? (
      <span className="font-semibold text-unknown">Not measured</span>
    ) : (
      <span>
        <strong className="font-display text-xl">{cell.value}</strong> / 100 <span className="block text-xs text-ink-soft">{cell.note}</span>
      </span>
    );
  return (
    <ul className="space-y-1">
      {cell.items.map((i) => (
        <li key={i.id} className="text-sm" title={i.evidence}>
          <span aria-hidden="true" className="mr-1 font-bold">
            {WORD[i.status].mark}
          </span>
          <span className="font-semibold">{WORD[i.status].label}:</span> {i.name}
        </li>
      ))}
    </ul>
  );
}

export default function CompetitorTable({ table, hrefFor }: { table: Table; hrefFor?: (auditId: string) => string }) {
  return (
    <div className="overflow-x-auto" data-testid="competitor-table" tabIndex={0} role="region" aria-label="Competitor comparison table, scrolls sideways on small screens">
      <table className="w-full min-w-[40rem] border-2 border-ink text-left">
        <caption className="sr-only">Measured results for the audited business and its competitors</caption>
        <thead>
          <tr className="border-b-2 border-ink align-top">
            <th scope="col" className="p-2">
              What was measured
            </th>
            {table.subjects.map((s, i) => (
              <th key={s.id} scope="col" className="p-2">
                {hrefFor ? (
                  <a href={hrefFor(s.id)} className="underline underline-offset-2">
                    {s.businessName}
                  </a>
                ) : (
                  s.businessName
                )}
                <span className="block break-all text-xs font-normal text-ink-soft">{i === 0 ? "Audited business" : "Competitor"}: {s.url}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r) => (
            <tr key={r.id} className="border-t border-ink/30 align-top">
              <th scope="row" className="p-2">
                {r.label}
                <span className="block text-xs font-normal text-ink-soft">{r.what}</span>
              </th>
              {r.cells.map((c, i) => (
                <td key={table.subjects[i].id} className="p-2">
                  <CellView cell={c} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function FindingsView({ items }: { items: { competitor: string; competitorId: string; findings: Findings }[] }) {
  return (
    <div className="space-y-4">
      {items.map((it) => (
        <div key={it.competitorId} className="avoid-break border-2 border-ink p-3">
          <h3 className="font-semibold">Against {it.competitor}</h3>
          <div className="mt-2 grid gap-4 md:grid-cols-2">
            <div>
              <h4 className="font-semibold">Strengths ({it.findings.strengths.length})</h4>
              {it.findings.strengths.length === 0 ? (
                <p className="text-sm text-ink-soft">No measured check where the audited business is ahead.</p>
              ) : (
                <ul className="mt-1 list-disc pl-5 text-sm">
                  {it.findings.strengths.map((f) => (
                    <li key={f.text}>{f.text}</li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h4 className="font-semibold">Opportunities ({it.findings.opportunities.length})</h4>
              {it.findings.opportunities.length === 0 ? (
                <p className="text-sm text-ink-soft">No measured check where the competitor is ahead.</p>
              ) : (
                <ul className="mt-1 list-disc pl-5 text-sm">
                  {it.findings.opportunities.map((f) => (
                    <li key={f.text}>{f.text}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <p className="mt-2 text-sm text-ink-soft">{it.findings.notCompared} measurement(s) could not be compared because one side was not measured or the methods differ. These are not counted either way.</p>
        </div>
      ))}
      <p className="text-sm text-ink-soft">These statements describe only what was measured on each home page on the audit dates. They say nothing about revenue, search rankings, customers, traffic or market share.</p>
    </div>
  );
}
