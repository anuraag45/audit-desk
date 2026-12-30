import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSession } from "@/lib/auth";
import NewAuditForm from "./new-audit-form";

export const metadata: Metadata = { title: "New audit | Audit Desk" };

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Real auth check here as well as in the layout and the API route.
  if (!(await getSession())) redirect("/login");
  // "Duplicate configuration" links here with ?url=&name=&type=. Values are only prefilled into inputs; the
  // server validates them again on submit.
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const type = one(sp.type);
  return <NewAuditForm defaults={{ url: one(sp.url).slice(0, 2048), name: one(sp.name).slice(0, 120), type: type === "other" ? "other" : "dental" }} />;
}

export default function NewAuditPage({ searchParams = Promise.resolve({}) }: Partial<PageProps<"/dashboard/audits/new">> = {}) {
  return (
    <>
      <h1 className="text-2xl font-extrabold">New audit</h1>
      <p className="mt-1 max-w-prose text-ink-soft">Scan a website, then run its separate speed test. The public report link appears when the scan is saved.</p>
      <Suspense fallback={<p className="mt-4">Loading...</p>}>
        <Content searchParams={searchParams} />
      </Suspense>
    </>
  );
}
