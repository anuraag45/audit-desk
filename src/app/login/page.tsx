import { Suspense } from "react";
import { safeNextPath } from "@/lib/safe-redirect";
import LoginForm from "./login-form";

// No signup link or route exists on purpose: the admin is created by scripts/seed-admin.ts only.
async function Form({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return <LoginForm next={safeNextPath(one(sp.next))} errorCode={one(sp.error) ?? ""} />;
}

export default function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <main className="mx-auto mt-24 max-w-sm p-6">
      <h1 className="mb-6 text-2xl font-semibold">Sign in</h1>
      <Suspense fallback={null}>
        <Form searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
