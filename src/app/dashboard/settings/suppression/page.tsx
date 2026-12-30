import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import SuppressionView from "@/components/outreach/suppression-view";
import SettingsNav from "@/components/settings/settings-nav";
import { getAgencyTimeZone } from "@/lib/agency";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { listSuppression } from "@/lib/services/suppression";

export const metadata: Metadata = { title: "Do-not-contact list | Audit Desk" };

async function Content() {
  if (!(await getSession())) redirect("/login");
  await connectDb();
  const [list, tz] = await Promise.all([listSuppression(), getAgencyTimeZone()]);
  const day = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: tz }).format(d);
  return (
    <>
      <p className="mb-4 max-w-prose text-ink-soft">Addresses and domains on this list cannot be drafted to or marked as contacted. The app sends no email, so there is no public unsubscribe page: when someone replies STOP, record the opt-out on their prospect or lead.</p>
      <SuppressionView total={list.total} items={list.items.map((i) => ({ id: i.id, type: i.type, value: i.value, reason: i.reason, note: i.note, createdLabel: day(i.createdAt) }))} />
    </>
  );
}

export default function SuppressionPage() {
  return (
    <>
      <SettingsNav active="suppression" />
      <Suspense fallback={<p>Loading...</p>}>
        <Content />
      </Suspense>
    </>
  );
}
