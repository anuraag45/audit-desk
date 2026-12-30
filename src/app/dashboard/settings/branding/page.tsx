import type { Metadata } from "next";
import { redirect } from "next/navigation";
import SettingsNav from "@/components/settings/settings-nav";
import { Suspense } from "react";
import BrandingForm from "@/components/settings/branding-form";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { readAgency } from "@/lib/settings-store";

export const metadata: Metadata = { title: "Report branding | Audit Desk" };

async function Content() {
  if (!(await getSession())) redirect("/login");
  await connectDb();
  const { agency, branding, logo } = await readAgency();
  return <BrandingForm initial={branding} agencyName={agency.name} logo={logo ? { bytes: logo.bytes, version: logo.updatedAt ? new Date(logo.updatedAt).getTime() : 0 } : null} />;
}

export default function BrandingPage() {
  return (
    <>
      <SettingsNav active="branding" />
    <Suspense fallback={<p>Loading...</p>}>
      <Content />
    </Suspense>
    </>
  );
}
