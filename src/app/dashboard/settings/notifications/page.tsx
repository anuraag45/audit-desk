import type { Metadata } from "next";
import { redirect } from "next/navigation";
import SettingsNav from "@/components/settings/settings-nav";
import { Suspense } from "react";
import PrefsForm from "@/components/settings/notification-prefs";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { notificationPrefs, NOTIFICATION_LABELS } from "@/lib/notifications";

export const metadata: Metadata = { title: "Notification settings | Audit Desk" };

async function Content() {
  if (!(await getSession())) redirect("/login");
  await connectDb();
  return <PrefsForm initial={await notificationPrefs()} labels={NOTIFICATION_LABELS} />;
}

export default function NotificationSettingsPage() {
  return (
    <>
      <SettingsNav active="notifications" />
    <Suspense fallback={<p>Loading...</p>}>
      <Content />
    </Suspense>
    </>
  );
}
