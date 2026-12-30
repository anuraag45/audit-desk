import type { AuditAnalytics } from "@/lib/analytics/queries";

// Server component. Numbers are estimates and say so. Never states or implies that a particular person viewed.
export default function ReportAnalytics({ data, timeZone }: { data: AuditAnalytics; timeZone: string }) {
  const when = (d: Date | null) => (d ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone }).format(d) : "No views counted yet");
  const rows: [string, string][] = [
    ["Page loads counted", String(data.totalViews)],
    ["Approximate unique visitors", data.totalViews === 0 ? "0" : `about ${data.approxUniqueViews}`],
    ["First counted load", when(data.firstViewAt)],
    ["Latest counted load", when(data.lastViewAt)],
    ["Enquiries from this report", String(data.enquiries)],
    ["Fixes ticked in enquiries", String(data.selectedFixes)],
    ["Enquiries per approximate visitor", data.conversion === null ? "No data" : `${(data.conversion * 100).toFixed(1)}%`],
  ];
  return (
    <div>
      <dl className="mt-2 grid max-w-2xl grid-cols-1 gap-x-6 border-y-2 border-ink sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 border-b border-ink/30 py-2 text-sm last:border-b-0 sm:[&:nth-last-child(2)]:border-b-0">
            <dt>{k}</dt>
            <dd className="font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 max-w-prose text-sm text-ink-soft">
        These are estimates. A load is counted once the public page is requested by a browser that does not look like a known crawler or link preview, and not while you are signed in. The visitor token changes every day, so the same person on two days counts twice, and two people behind one address and browser count once. The numbers cannot show who looked at the report. Counting started when this feature was released, so earlier visits are not included. Counts are kept for 400 days.
      </p>
    </div>
  );
}
