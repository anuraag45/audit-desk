import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import MarkReadButtons from "@/components/notifications/mark-read";
import { getAgencyTimeZone } from "@/lib/agency";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { listNotifications, NOTIFICATION_LABELS, syncExpiryNotifications } from "@/lib/notifications";
import { notificationListQuerySchema } from "@/lib/schemas";

export const metadata: Metadata = { title: "Notifications | Audit Desk" };

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await getSession())) redirect("/login");
  const sp = await searchParams;
  const q = notificationListQuerySchema.parse({ page: Array.isArray(sp.page) ? sp.page[0] : sp.page, pageSize: 20, unread: Array.isArray(sp.unread) ? sp.unread[0] : sp.unread });
  await connectDb();
  await syncExpiryNotifications().catch(() => 0);
  const [r, tz] = await Promise.all([listNotifications({ page: q.page, pageSize: q.pageSize, unreadOnly: q.unread === "1" }), getAgencyTimeZone()]);
  const when = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(d);
  const pages = Math.max(1, Math.ceil(r.total / r.pageSize));
  const link = (page: number, unread = q.unread === "1") => `/dashboard/notifications?${new URLSearchParams({ ...(unread ? { unread: "1" } : {}), ...(page > 1 ? { page: String(page) } : {}) })}`;

  return (
    <div className="max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold">Notifications</h1>
        <Link href="/dashboard/settings/notifications" className="inline-flex min-h-11 items-center underline underline-offset-2">
          Notification settings
        </Link>
      </div>
      <p className="mt-1 text-ink-soft">{r.unread} unread. Read notifications are removed after 90 days.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Link href={link(1, false)} aria-current={q.unread !== "1" ? "page" : undefined} className={`inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold ${q.unread !== "1" ? "bg-ink text-paper" : ""}`}>
          All
        </Link>
        <Link href={link(1, true)} aria-current={q.unread === "1" ? "page" : undefined} className={`inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold ${q.unread === "1" ? "bg-ink text-paper" : ""}`}>
          Unread
        </Link>
        <MarkReadButtons mode="all" disabled={r.unread === 0} />
      </div>
      {r.items.length === 0 ? (
        <p className="mt-6 border-2 border-ink p-4">{q.unread === "1" ? "Nothing unread." : "No notifications yet. They appear here when an enquiry arrives, an audit finishes or fails, or a provider call fails."}</p>
      ) : (
        <ul className="mt-4 divide-y divide-ink/30 border-y-2 border-ink">
          {r.items.map((n) => (
            <li key={n.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-ink-soft">
                  {NOTIFICATION_LABELS[n.type]} &middot; {when(n.createdAt)} &middot; <span className="font-semibold text-ink">{n.read ? "Read" : "Unread"}</span>
                </p>
                <p className={`break-words ${n.read ? "" : "font-bold"}`}>
                  {n.href ? (
                    <Link href={n.href} className="underline underline-offset-2">
                      {n.title}
                    </Link>
                  ) : (
                    n.title
                  )}
                </p>
                {n.body && <p className="break-words text-sm">{n.body}</p>}
              </div>
              {!n.read && <MarkReadButtons mode="one" id={n.id} label={n.title} />}
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center gap-3">
          {q.page > 1 && (
            <Link href={link(q.page - 1)} className="inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold">
              Previous
            </Link>
          )}
          <span>
            Page {q.page} of {pages}
          </span>
          {q.page < pages && (
            <Link href={link(q.page + 1)} className="inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold">
              Next
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}

export default function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
