import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import AddLead from "@/components/leads/add-lead";
import LeadsViews from "@/components/leads/leads-views";
import { getSession } from "@/lib/auth";
import { LEAD_STATUSES, statusLabel } from "@/lib/crm-constants";
import { connectDb } from "@/lib/db";
import { leadSummary } from "@/lib/services/leads";
import LeadsList from "./leads-list";

export const metadata: Metadata = { title: "Leads | Audit Desk" };

type SP = Record<string, string | string[] | undefined>;
const VIEWS = [
  ["list", "List"],
  ["table", "Table"],
  ["board", "Board"],
] as const;

const money = (rows: { currency: string; value: number }[]) => (rows.length ? rows.map((r) => `${r.value.toLocaleString("en-GB")} ${r.currency}`).join(" and ") : "None");

async function Summary() {
  let s;
  try {
    await connectDb();
    s = await leadSummary();
  } catch (err) {
    console.error("lead summary failed", err);
    return <p role="alert" className="mt-3 font-semibold text-fail">The lead summary could not be loaded.</p>;
  }
  const rate = s.conversion.denominator === 0 ? "No data" : `${Math.round((s.conversion.won / s.conversion.denominator) * 1000) / 10}%`;
  return (
    <section aria-labelledby="sum-h" className="mt-4">
      <h2 id="sum-h" className="text-lg font-extrabold">Summary</h2>
      <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {LEAD_STATUSES.map((st) => (
          <li key={st}>{statusLabel(st)}: <strong>{s.counts[st] ?? 0}</strong></li>
        ))}
      </ul>
      <p className="mt-2 text-sm">
        Open pipeline value: <strong>{money(s.openValue)}</strong>. Won value: <strong>{money(s.wonValue)}</strong>. Conversion: <strong>{rate}</strong>
        {s.conversion.denominator > 0 && ` (${s.conversion.won} won of ${s.conversion.denominator} that left new)`}.
      </p>
      <p className="text-xs text-ink-soft">Values in different currencies are listed separately and never added together. Archived leads are left out.</p>
    </section>
  );
}

async function Content({ searchParams }: { searchParams?: Promise<SP> }) {
  // Real auth check here as well as in the API routes.
  if (!(await getSession())) redirect("/login");
  const raw = (await searchParams)?.view;
  const view = (VIEWS.map((v) => v[0]) as string[]).includes(String(raw)) ? (raw as "list" | "table" | "board") : "list";
  return (
    <>
      <Suspense fallback={<p className="mt-2">Loading...</p>}>
        <Summary />
      </Suspense>
      <nav aria-label="Lead views" className="mt-4 flex flex-wrap gap-2">
        {VIEWS.map(([key, label]) => (
          <Link key={key} href={key === "list" ? "/dashboard/leads" : `/dashboard/leads?view=${key}`} aria-current={view === key ? "page" : undefined} className={`inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold ${view === key ? "bg-ink text-paper" : "hover:bg-ink hover:text-paper"}`}>
            {label}
          </Link>
        ))}
      </nav>
      {view === "list" ? <LeadsList /> : <LeadsViews view={view} />}
    </>
  );
}

export default function LeadsPage({ searchParams }: { searchParams?: Promise<SP> } = {}) {
  return (
    <div className="max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold">Leads</h1>
        <AddLead />
      </div>
      <Suspense fallback={<p className="mt-2">Loading...</p>}>
        <Content searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
