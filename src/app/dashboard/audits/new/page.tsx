import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSession } from "@/lib/auth";
import NewAuditForm from "./new-audit-form";

export const metadata: Metadata = { title: "New audit | Audit Desk" };

async function Content() {
  // Real auth check here as well as in the layout and the API route.
  if (!(await getSession())) redirect("/login");
  return <NewAuditForm />;
}

export default function NewAuditPage() {
  return (
    <>
      <h1 className="text-2xl font-extrabold">New audit</h1>
      <p className="mt-1 max-w-prose text-ink-soft">Scan a website, then run its separate speed test. The public report link appears when the scan is saved.</p>
      <Suspense fallback={<p className="mt-4">Loading...</p>}>
        <Content />
      </Suspense>
    </>
  );
}
