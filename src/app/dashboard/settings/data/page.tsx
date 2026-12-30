import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import ImportWizard from "@/components/data/import-wizard";
import SettingsNav from "@/components/settings/settings-nav";
import { getSession } from "@/lib/auth";

export const metadata: Metadata = { title: "Import and export | Audit Desk" };

const EXPORTS = [
  { type: "audits", label: "Audits", note: "Name, address, status, counts, speed score and the report link of publicly visible reports." },
  { type: "prospects", label: "Prospects", note: "Includes the contact details you typed in." },
  { type: "leads", label: "Leads", note: "Includes names, emails and phone numbers of enquiries and manual leads." },
  { type: "follow-ups", label: "Follow-ups", note: "Dates, state and the linked record ids." },
] as const;

async function Content() {
  if (!(await getSession())) redirect("/login");
  return (
    <div className="space-y-10">
      <section aria-labelledby="exp-h" className="max-w-3xl">
        <h2 id="exp-h" className="text-lg font-extrabold">Export to CSV</h2>
        <p className="mt-1 text-sm text-ink-soft">Files are UTF-8 with a byte order mark, so Excel reads them correctly, with dates in UTC. Up to 5000 rows each. Erased records, screenshots, speed data and passwords are never included. Private notes are left out unless you choose the second link. Limit: 10 exports per hour.</p>
        <ul className="mt-3 divide-y divide-ink/30 border-y-2 border-ink">
          {EXPORTS.map((e) => (
            <li key={e.type} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
              <div className="min-w-0"><p className="font-semibold">{e.label}</p><p className="text-sm text-ink-soft">{e.note}</p></div>
              <p className="flex flex-wrap gap-x-4">
                <a className="inline-flex min-h-11 items-center underline underline-offset-2" href={`/api/export/${e.type}`} download>Download {e.label.toLowerCase()} CSV<span className="sr-only"> without notes</span></a>
                <a className="inline-flex min-h-11 items-center underline underline-offset-2" href={`/api/export/${e.type}?notes=1`} download>With notes<span className="sr-only"> ({e.label.toLowerCase()})</span></a>
              </p>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="imp-h">
        <h2 id="imp-h" className="text-lg font-extrabold">Import prospects or leads</h2>
        <p className="mb-4 mt-1 max-w-prose text-sm text-ink-soft">Import only people and businesses you may lawfully contact and store. The file is checked first and nothing is saved until you confirm. Limit: 5 imports per hour.</p>
        <ImportWizard />
      </section>
    </div>
  );
}

export default function DataPage() {
  return (
    <>
      <SettingsNav active="data" />
      <Suspense fallback={<p>Loading...</p>}>
        <Content />
      </Suspense>
    </>
  );
}
