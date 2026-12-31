import { AgencySettings } from "@/models/AgencySettings";
import { Audit } from "@/models/Audit";
import { Notification, NOTIFICATION_TYPES } from "@/models/Notification";

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_LABELS: Record<NotificationType, string> = {
  new_lead: "New enquiry or lead",
  audit_complete: "Audit completed",
  audit_failed: "Audit failed",
  speed_failed: "PageSpeed test failed",
  gemini_failed: "Gemini draft failed",
  report_expiring: "Public report expiring soon",
  follow_up_due: "Follow-up due soon",
  follow_up_overdue: "Follow-up overdue",
};

const READ_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const EXPIRY_WINDOW_MS = 48 * 60 * 60 * 1000;

// Unread = readAt not set. Served by the {readAt, createdAt} index.
export const unreadNotificationCount = () => Notification.countDocuments({ readAt: { $exists: false } });

// Per-type switch. A type is on unless the owner turned it off.
export async function notificationPrefs(): Promise<Record<NotificationType, boolean>> {
  const doc = await AgencySettings.findOne({ key: "agency" }).select("notificationPrefs").lean();
  const stored = (doc?.notificationPrefs ?? {}) as Record<string, boolean> | Map<string, boolean>;
  const get = (k: string) => (stored instanceof Map ? stored.get(k) : stored[k]);
  return Object.fromEntries(NOTIFICATION_TYPES.map((t) => [t, get(t) !== false])) as Record<NotificationType, boolean>;
}

export type NewNotification = { type: NotificationType; title: string; body?: string; href?: string; dedupeKey: string };

// Best-effort and idempotent: the same dedupeKey never creates a second notification, a disabled type
// creates none, and a failure here never fails the request that caused it. Returns true when one was created.
export async function createNotification(n: NewNotification): Promise<boolean> {
  try {
    if (!(await notificationPrefs())[n.type]) return false;
    const href = n.href && n.href.startsWith("/") && !n.href.startsWith("//") ? n.href : "";
    const res = await Notification.updateOne(
      { dedupeKey: n.dedupeKey },
      { $setOnInsert: { type: n.type, title: n.title.slice(0, 120), body: (n.body ?? "").slice(0, 200), href, dedupeKey: n.dedupeKey } },
      { upsert: true },
    );
    return res.upsertedCount === 1;
  } catch (err) {
    console.error("createNotification failed", err);
    return false;
  }
}

export type NotificationItem = { id: string; type: NotificationType; title: string; body: string; href: string; read: boolean; createdAt: Date };

export async function listNotifications(opts: { page: number; pageSize: number; unreadOnly?: boolean }) {
  const filter = opts.unreadOnly ? { readAt: { $exists: false } } : {};
  const [rows, total, unread] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((opts.page - 1) * opts.pageSize)
      .limit(opts.pageSize)
      .lean(),
    Notification.countDocuments(filter),
    unreadNotificationCount(),
  ]);
  const items: NotificationItem[] = rows.map((r) => ({
    id: String(r._id),
    type: r.type,
    title: r.title,
    body: r.body ?? "",
    href: r.href ?? "",
    read: !!r.readAt,
    createdAt: r.createdAt,
  }));
  return { items, total, unread, page: opts.page, pageSize: opts.pageSize };
}

// Marking read sets expireAt so the TTL index removes it 90 days later. Unread ones never expire.
export async function markRead(id: string | "all"): Promise<number> {
  const now = new Date();
  const filter = id === "all" ? { readAt: { $exists: false } } : { _id: id, readAt: { $exists: false } };
  const res = await Notification.updateMany(filter, { $set: { readAt: now, expireAt: new Date(now.getTime() + READ_RETENTION_MS) } });
  return res.modifiedCount;
}

// Lazy, bounded: called when the owner loads the shell or polls. No cron needed. At most 50 audits are
// looked at per call and the unique dedupeKey makes repeated calls harmless.
export async function syncExpiryNotifications(now: Date = new Date()): Promise<number> {
  const soon = new Date(now.getTime() + EXPIRY_WINDOW_MS);
  const audits = await Audit.find({
    "share.expiresAt": { $gt: now, $lte: soon },
    "share.enabled": { $ne: false },
    "share.revokedAt": { $exists: false },
  })
    .select("businessName share.expiresAt")
    .limit(50)
    .lean();
  let created = 0;
  for (const a of audits) {
    const at = (a.share as { expiresAt: Date }).expiresAt;
    const ok = await createNotification({
      type: "report_expiring",
      title: `Public report expires soon: ${a.businessName}`,
      body: `The public link stops working on ${at.toISOString().slice(0, 16).replace("T", " ")} UTC.`,
      href: `/dashboard/audits/${a._id}`,
      dedupeKey: `report_expiring:${a._id}:${at.toISOString()}`,
    });
    if (ok) created++;
  }
  return created;
}
