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
    <div className="max-w-3xl">
      <h1 className="text-2xl font-extrabold">Leads</h1>
      <Suspense fallback={<p className="mt-2">Loading...</p>}>
        <Content />
      </Suspense>
    </div>
  );
}
