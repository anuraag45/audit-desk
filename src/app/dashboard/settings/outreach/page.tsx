import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import OutreachForm from "@/components/settings/outreach-form";
import SettingsNav from "@/components/settings/settings-nav";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { OUTREACH_DEFAULTS, readOutreachSettings } from "@/lib/settings-store";

export const metadata: Metadata = { title: "Outreach settings | Audit Desk" };

async function Content() {
  if (!(await getSession())) redirect("/login");
  await connectDb();
  return <OutreachForm initial={await readOutreachSettings()} defaults={OUTREACH_DEFAULTS} />;
}

export default function OutreachSettingsPage() {
  return (
    <>
      <SettingsNav active="outreach" />
      <Suspense fallback={<p>Loading...</p>}>
        <Content />
      </Suspense>
    </>
  );
}
