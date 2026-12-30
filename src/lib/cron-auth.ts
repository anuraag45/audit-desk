import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Checks `Authorization: Bearer <CRON_SECRET>` for the cron route. This is the ONLY way into that route:
 * there is no session fallback. Both sides are hashed first so the comparison is constant time for any length.
 * Refuses when CRON_SECRET is unset or empty (https://vercel.com/docs/cron-jobs/manage-cron-jobs).
 */
export function isCronAuthorised(header: string | null, secret: string | undefined = process.env.CRON_SECRET): boolean {
  if (!secret || secret.trim() === "" || !header) return false;
  const m = /^Bearer (.+)$/.exec(header);
  if (!m) return false;
  const h = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(h(m[1]), h(secret));
}
