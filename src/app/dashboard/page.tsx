import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import LogoutButton from "./logout-button";

// Reading cookies is request-time data. With Cache Components (on by default in
// this Next.js version) it must sit inside <Suspense> so the static shell can still prerender.
async function SessionInfo() {
  // The real auth check lives HERE, not only in the proxy.
  const session = await getSession();
  if (!session) redirect("/login");
  return (
    <>
      <p className="mt-2">Signed in as {session.email}</p>
      <LogoutButton />
    </>
  );
}

// Stub for gate 1.
export default function DashboardPage() {
  return (
    <main className="mx-auto mt-24 max-w-2xl p-6">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      <Suspense fallback={<p className="mt-2">Loading...</p>}>
        <SessionInfo />
      </Suspense>
    </main>
  );
}
