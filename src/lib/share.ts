// Public gate for a report. Absence of `share` (every audit saved before phase 1) means public.
// Expiry is compared at request time in UTC, never by a background job.
export type ShareState = { enabled?: boolean | null; expiresAt?: Date | null; revokedAt?: Date | null } | null | undefined;

export function isPubliclyVisible(share: ShareState, now: Date = new Date()): boolean {
  if (!share) return true;
  if (share.enabled === false) return false;
  if (share.revokedAt) return false;
  if (share.expiresAt && share.expiresAt.getTime() <= now.getTime()) return false;
  return true;
}

export type ShareLabel = "public" | "disabled" | "expired";
export function shareLabel(share: ShareState, now: Date = new Date()): ShareLabel {
  if (!share) return "public";
  if (share.enabled === false || share.revokedAt) return "disabled";
  if (share.expiresAt && share.expiresAt.getTime() <= now.getTime()) return "expired";
  return "public";
}
