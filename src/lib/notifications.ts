import { Notification } from "@/models/Notification";

// Unread = readAt not set. Served by the {readAt, createdAt} index.
export const unreadNotificationCount = () => Notification.countDocuments({ readAt: { $exists: false } });
