import type { Metadata } from "next";
import { redirect } from "next/navigation";
import SettingsNav from "@/components/settings/settings-nav";
import { Suspense } from "react";
import { PasswordSection, ProfileSection, ResultNotice, SessionsSection } from "@/components/settings/account-forms";
import { Section } from "@/components/settings/ui";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { User } from "@/models/User";

export const metadata: Metadata = { title: "Account settings | Audit Desk" };

async function Profile() {
  const session = await getSession();
  if (!session) redirect("/login");
  await connectDb();
  const user = await User.findById(session.userId).select("displayName").lean();
  return <ProfileSection email={session.email} displayName={user?.displayName ?? ""} />;
}

export default function AccountPage() {
  return (
    <div>
      <SettingsNav active="account" />
      <ResultNotice />
      <Suspense fallback={<p>Loading...</p>}>
        <Profile />
      </Suspense>
      <PasswordSection />
      <SessionsSection />
      <Section id="recovery-h" title="Recovery">
        <p className="mt-2">
          There is no &ldquo;forgot password&rdquo; email, because the free plan has no mail service and a web recovery page would be an extra way in. If you lose the password, reset it from the machine that holds the app&apos;s
          <code className="mx-1">.env.local</code> file: set <code>ADMIN_PASSWORD</code> to the new password, then run <code>npm run reset-admin-password -- --confirm</code>. The command never prints the password and signs out every session.
        </p>
      </Section>
    </div>
  );
}
