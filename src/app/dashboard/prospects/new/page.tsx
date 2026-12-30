import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import ProspectForm, { EMPTY_PROSPECT } from "@/components/crm/prospect-form";
import { getSession } from "@/lib/auth";

export const metadata: Metadata = { title: "New prospect | Audit Desk" };

async function Content() {
  if (!(await getSession())) redirect("/login");
  return (
    <>
      <p className="mb-4 max-w-prose text-ink-soft">Add a business you are researching. Type the contact details yourself; the app never collects them from a website.</p>
      <ProspectForm initial={EMPTY_PROSPECT} />
    </>
  );
}

export default function NewProspectPage() {
  return (
    <>
      <h1 className="text-2xl font-extrabold">New prospect</h1>
      <div className="mt-4">
        <Suspense fallback={<p>Loading...</p>}>
          <Content />
        </Suspense>
      </div>
    </>
  );
}
