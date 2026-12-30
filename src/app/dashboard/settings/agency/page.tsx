import type { Metadata } from "next";
import { redirect } from "next/navigation";
import SettingsNav from "@/components/settings/settings-nav";
import { Suspense } from "react";
import AgencyForm from "@/components/settings/agency-form";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { CURRENCIES } from "@/lib/schemas";
import { readAgency } from "@/lib/settings-store";

export const metadata: Metadata = { title: "Agency settings | Audit Desk" };

async function Content() {
  if (!(await getSession())) redirect("/login");
  await connectDb();
  const { agency } = await readAgency();
  const zones = Intl.supportedValuesOf("timeZone");
  return <AgencyForm initial={agency} zones={zones.includes("UTC") ? zones : ["UTC", ...zones]} currencies={[...CURRENCIES]} />;
}

export default function AgencyPage() {
  return (
    <>
      <SettingsNav active="agency" />
    <Suspense fallback={<p>Loading...</p>}>
      <Content />
    </Suspense>
    </>
  );
}
