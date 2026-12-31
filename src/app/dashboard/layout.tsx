import { redirect } from "next/navigation";
import ShellClient from "@/components/shell/shell-client";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { unreadNotificationCount } from "@/lib/notifications";
import { followUpBadgeCount } from "@/lib/services/followups";
import { User } from "@/models/User";

// Layouts do not re-render on every navigation, so each page also calls getSession() itself.
export default async function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  const session = await getSession();
  if (!session) redirect("/login");

  // The shell must still render if these lookups fail: no badge, no display name.
  let unread: number | null = null;
  let displayName = "";
  let followUps: number | null = null;
  try {
    await connectDb();
    const [count, user] = await Promise.all([unreadNotificationCount(), User.findById(session.userId).select("displayName").lean()]);
    unread = count;
    followUps = await followUpBadgeCount().catch(() => null);
    displayName = user?.displayName ?? "";
  } catch (err) {
    console.error("dashboard shell lookups failed", err);
  }

  return (
    <ShellClient email={session.email} displayName={displayName} unread={unread} followUps={followUps}>
      {children}
    </ShellClient>
  );
}
