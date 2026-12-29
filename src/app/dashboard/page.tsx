import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { Audit } from "@/models/Audit";
import LogoutButton from "./logout-button";
import NewAuditForm from "./new-audit-form";

// Reading cookies is request-time data. With Cache Components (on by default in
// this Next.js version) it must sit inside <Suspense> so the static shell can still prerender.
async function Content() {
  // The real auth check lives HERE, not only in the proxy.
  const session = await getSession();
  if (!session) redirect("/login");
  await connectDb();
  // Served by the createdAt:-1 index.
  const recent = await Audit.find().sort({ createdAt: -1 }).limit(20).select("slug businessName url createdAt speedState").lean();
  return (
    <>
      <p className="mt-2">Signed in as {session.email}</p>
      <p className="mt-2">
        <a className="underline" href="/dashboard/leads">
          View leads
        </a>
      </p>
      <NewAuditForm />
      <h2 className="mt-8 text-lg font-semibold">Recent audits</h2>
      {recent.length === 0 ? (
        <p className="mt-2">No audits yet.</p>
      ) : (
        <ul className="mt-2 space-y-1">
          {recent.map((a) => (
            <li key={a.slug}>
              <a className="underline" href={`/r/${a.slug}`}>
                {a.businessName}
              </a>{" "}
              <span className="text-sm">({a.url}, speed {a.speedState})</span>
            </li>
          ))}
        </ul>
      )}
      <LogoutButton />
    </>
  );
}

export default function DashboardPage() {
  return (
    <main className="mx-auto mt-12 max-w-2xl p-6">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      <Suspense fallback={<p className="mt-2">Loading...</p>}>
        <Content />
      </Suspense>
    </main>
  );
}
