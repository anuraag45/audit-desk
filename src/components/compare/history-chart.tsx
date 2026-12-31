// History of scores over the audits of one business. Server component: an SVG plus a table that carries the
// same numbers (the table is the accessible version and is always shown). Gaps are gaps: a missing value is
// never drawn as zero, and a line is only drawn between two neighbouring audits that both have a value.
// Lab scores move between runs, so the caption says so. Series differ by dash pattern and marker shape, not only colour.
import type { HistoryPoint } from "@/lib/audit-v2/compare";

type Series = { key: "mobile" | "desktop" | "accessibility" | "auditScore"; label: string; dash: string; marker: "circle" | "square" | "triangle" | "diamond" };
const SERIES: Series[] = [
  { key: "mobile", label: "Mobile performance (Lighthouse, lab)", dash: "", marker: "circle" },
  { key: "desktop", label: "Desktop performance (Lighthouse, lab)", dash: "6 4", marker: "square" },
  { key: "accessibility", label: "Accessibility (Lighthouse, mobile run)", dash: "2 3", marker: "triangle" },
  { key: "auditScore", label: "Audit Desk score (not Lighthouse)", dash: "10 3 2 3", marker: "diamond" },
];

const W = 640;
const H = 260;
const M = { l: 38, r: 14, t: 12, b: 34 };

export default function HistoryChart({ points, fmt }: { points: HistoryPoint[]; fmt: (iso: string) => string }) {
  if (points.length < 2) return <p className="text-ink-soft">History needs at least two audits of this business.</p>;
  const t0 = new Date(points[0].createdAt).getTime();
  const t1 = new Date(points[points.length - 1].createdAt).getTime();
  const x = (iso: string) => M.l + (t1 === t0 ? 0.5 : (new Date(iso).getTime() - t0) / (t1 - t0)) * (W - M.l - M.r);
  const y = (v: number) => M.t + (1 - v / 100) * (H - M.t - M.b);
  const shape = (m: Series["marker"], cx: number, cy: number) => {
    const r = 4.5;
    if (m === "circle") return <circle cx={cx} cy={cy} r={r} fill="currentColor" />;
    if (m === "square") return <rect x={cx - r} y={cy - r} width={r * 2} height={r * 2} fill="currentColor" />;
    if (m === "triangle") return <polygon points={`${cx},${cy - r - 1} ${cx + r + 1},${cy + r} ${cx - r - 1},${cy + r}`} fill="currentColor" />;
    return <polygon points={`${cx},${cy - r - 1} ${cx + r + 1},${cy} ${cx},${cy + r + 1} ${cx - r - 1},${cy}`} fill="currentColor" />;
  };
  const used = SERIES.filter((s) => points.some((p) => p[s.key] !== null));

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby="hist-t hist-d" className="h-auto w-full max-w-3xl text-ink" data-testid="history-chart">
        <title id="hist-t">Score history</title>
        <desc id="hist-d">{`Scores from 0 to 100 for ${points.length} audits between ${fmt(points[0].createdAt)} and ${fmt(points[points.length - 1].createdAt)}. The same numbers are in the table below.`}</desc>
        {[0, 25, 50, 75, 100].map((g) => (
          <g key={g}>
            <line x1={M.l} x2={W - M.r} y1={y(g)} y2={y(g)} stroke="currentColor" strokeOpacity={0.2} />
            <text x={M.l - 6} y={y(g) + 4} textAnchor="end" fontSize="11" fill="currentColor">
              {g}
            </text>
          </g>
        ))}
        {points.map((p, i) => (
          // The first and last dates are anchored inward so they are not cut off at the chart edges.
          <text key={p.id} x={x(p.createdAt)} y={H - 10} textAnchor={points.length > 1 && i === points.length - 1 ? "end" : i === 0 && points.length > 1 ? "start" : "middle"} fontSize="11" fill="currentColor">
            {fmt(p.createdAt)}
          </text>
        ))}
        {used.map((s) => (
          <g key={s.key} data-series={s.key}>
            {points.slice(1).map((p, i) => {
              const q = points[i];
              const a = q[s.key];
              const b = p[s.key];
              // Do not join Audit Desk scores computed with different score versions.
              if (a === null || b === null || (s.key === "auditScore" && q.scoreVersion !== p.scoreVersion)) return null;
              return <line key={p.id} x1={x(q.createdAt)} y1={y(a)} x2={x(p.createdAt)} y2={y(b)} stroke="currentColor" strokeWidth={2} strokeDasharray={s.dash || undefined} />;
            })}
            {points.map((p) => (p[s.key] === null ? null : <g key={p.id}>{shape(s.marker, x(p.createdAt), y(p[s.key] as number))}</g>))}
          </g>
        ))}
      </svg>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Chart key">
        {used.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <svg width="34" height="14" viewBox="0 0 34 14" aria-hidden="true" className="text-ink">
              <line x1="0" x2="34" y1="7" y2="7" stroke="currentColor" strokeWidth={2} strokeDasharray={s.dash || undefined} />
              {shape(s.marker, 17, 7)}
            </svg>
            {s.label}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-sm text-ink-soft">Lab scores come from one simulated test and move a few points between identical runs. A gap means that audit has no such measurement.</p>
      <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label="Score history table, scrolls sideways on small screens">
        <table className="w-full min-w-[28rem] border-2 border-ink text-left text-sm">
          <caption className="sr-only">Score history as a table</caption>
          <thead>
            <tr className="border-b-2 border-ink">
              <th scope="col" className="p-2">
                Audit date
              </th>
              {used.map((s) => (
                <th key={s.key} scope="col" className="p-2">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.id} className="border-t border-ink/30">
                <th scope="row" className="p-2 font-semibold">
                  {fmt(p.createdAt)}
                </th>
                {used.map((s) => (
                  <td key={s.key} className="p-2">
                    {p[s.key] === null ? "Not measured" : p[s.key]}
                    {s.key === "auditScore" && p.scoreVersion ? ` (v${p.scoreVersion})` : ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
