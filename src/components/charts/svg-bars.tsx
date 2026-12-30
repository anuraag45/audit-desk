// Server-rendered SVG horizontal bar chart. The picture has a text label, and the same numbers are in a table
// inside <details>, so nothing depends on seeing the chart. Renders nothing when there is nothing to show.
export function SvgBars({ title, rows, unit = "Count" }: { title: string; rows: { label: string; count: number }[]; unit?: string }) {
  const total = rows.reduce((a, r) => a + r.count, 0);
  if (rows.length === 0 || total === 0) return null;
  const max = Math.max(...rows.map((r) => r.count));
  const ROW = 26;
  const LABEL = 150;
  const W = 600;
  const H = rows.length * ROW;
  const top = rows.reduce((a, r) => (r.count > a.count ? r : a), rows[0]);
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}. ${total} in total. Most: ${top.label}, ${top.count}.`} className="h-auto w-full max-w-2xl">
        {rows.map((r, i) => {
          const w = r.count === 0 ? 0 : Math.max(3, (r.count / max) * (W - LABEL - 50));
          return (
            <g key={r.label} transform={`translate(0 ${i * ROW})`}>
              <text x="0" y="17" fontSize="13" fill="var(--ink)">
                {r.label.length > 22 ? `${r.label.slice(0, 21)}...` : r.label}
              </text>
              <rect x={LABEL} y="4" width={w} height="16" fill="var(--accent)" />
              <text x={LABEL + w + 6} y="17" fontSize="13" fontWeight="700" fill="var(--ink)">
                {r.count}
              </text>
            </g>
          );
        })}
      </svg>
      <details className="mt-1 text-sm">
        <summary className="min-h-11 cursor-pointer py-2 underline underline-offset-2">Show data as a table</summary>
        <table className="w-full max-w-md text-left">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr>
              <th scope="col" className="border-b-2 border-ink py-1 pr-4">Item</th>
              <th scope="col" className="border-b-2 border-ink py-1">{unit}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <th scope="row" className="py-1 pr-4 font-normal">{r.label}</th>
                <td className="py-1">{r.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
