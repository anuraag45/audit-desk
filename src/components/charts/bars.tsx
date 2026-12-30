import type { Bucket } from "@/lib/overview";

// Server-rendered SVG column chart. The image has a text label and a data table in <details>,
// so the numbers are available without seeing the picture. Not rendered when there is nothing to show.
export function ColumnChart({ title, buckets, unitLabel }: { title: string; buckets: Bucket[]; unitLabel: string }) {
  const total = buckets.reduce((a, b) => a + b.count, 0);
  if (buckets.length === 0 || total === 0) return null;
  const max = Math.max(...buckets.map((b) => b.count));
  const peak = buckets.find((b) => b.count === max)!;
  const W = 600;
  const H = 140;
  const gap = buckets.length > 45 ? 1 : 3;
  const bw = Math.max(1, (W - gap * (buckets.length - 1)) / buckets.length);
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H + 4}`} role="img" aria-label={`${title}. ${total} in total. Highest: ${peak.count} on ${peak.label}.`} className="h-auto w-full" preserveAspectRatio="none">
        <line x1="0" x2={W} y1={H + 1} y2={H + 1} stroke="var(--ink)" strokeWidth="2" />
        {buckets.map((b, i) => {
          const h = b.count === 0 ? 0 : Math.max(3, (b.count / max) * H);
          return <rect key={b.key} x={i * (bw + gap)} y={H - h} width={bw} height={h} fill="var(--accent)" />;
        })}
      </svg>
      <figcaption className="mt-1 flex justify-between text-xs text-ink-soft">
        <span>{buckets[0].label}</span>
        <span>Highest: {max}</span>
        <span>{buckets[buckets.length - 1].label}</span>
      </figcaption>
      <details className="mt-2 text-sm">
        <summary className="min-h-11 cursor-pointer py-2 underline underline-offset-2">Show data as a table</summary>
        <div className="max-h-64 overflow-auto">
          <table className="w-full text-left">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr>
                <th scope="col" className="border-b-2 border-ink py-1 pr-4">
                  {unitLabel}
                </th>
                <th scope="col" className="border-b-2 border-ink py-1">
                  Audits
                </th>
              </tr>
            </thead>
            <tbody>
              {buckets.map((b) => (
                <tr key={b.key}>
                  <th scope="row" className="py-1 pr-4 font-normal">
                    {b.label}
                  </th>
                  <td className="py-1">{b.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

// Horizontal bars where every row carries its own label and number, so the picture adds only the length.
export function HorizontalBars({ title, rows }: { title: string; rows: { label: string; count: number }[] }) {
  const total = rows.reduce((a, r) => a + r.count, 0);
  if (total === 0) return null;
  const max = Math.max(...rows.map((r) => r.count));
  return (
    <figure>
      <figcaption className="sr-only">{title}</figcaption>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[6rem_1fr_2.5rem] items-center gap-2 text-sm">
            <span>{r.label}</span>
            <span aria-hidden className="block h-4 bg-paper-2">
              <span className="block h-4 bg-accent" style={{ width: `${(r.count / max) * 100}%` }} />
            </span>
            <span className="text-right font-semibold">{r.count}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
