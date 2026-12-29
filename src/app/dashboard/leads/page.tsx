import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import LeadsList from "./leads-list";

async function Content() {
  // Real auth check here as well as in the API routes.
  if (!(await getSession())) redirect("/login");
  return <LeadsList />;
}

export default function LeadsPage() {
  return (
    <main className="mx-auto mt-12 max-w-3xl p-6">
      <h1 className="text-2xl font-semibold">Leads</h1>
      <p className="mt-1">
        <a className="underline" href="/dashboard">
          Back to dashboard
        </a>
      </p>
      <Suspense fallback={<p className="mt-2">Loading...</p>}>
        <Content />
      </Suspense>
    </main>
  );
}
