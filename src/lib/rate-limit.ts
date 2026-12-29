import { RateLimit } from "@/models/RateLimit";

export type RateLimitResult = { allowed: boolean; remaining: number; retryAfterSec: number };

/**
 * Fixed-window limiter backed by Mongo. Reusable: pick any `key`
 * (e.g. "login:ip:1.2.3.4", "audit:ip:...") plus a limit and window.
 *
 * One atomic upsert does everything, so concurrent requests cannot both
 * read the same count. The update pipeline resets the counter when the old
 * window has already ended but the TTL monitor has not deleted the row yet.
 */
export async function rateLimit(key: string, limit: number, windowSec: number): Promise<RateLimitResult> {
  const now = new Date();
  const newExpiry = new Date(now.getTime() + windowSec * 1000);
  const expired = { $lte: ["$expiresAt", now] };

  const run = () =>
    RateLimit.findOneAndUpdate(
      { key },
      [
        {
          $set: {
            count: { $cond: [{ $ifNull: ["$count", false] }, { $cond: [expired, 1, { $add: ["$count", 1] }] }, 1] },
            expiresAt: { $cond: [{ $ifNull: ["$expiresAt", false] }, { $cond: [expired, newExpiry, "$expiresAt"] }, newExpiry] },
          },
        },
      ],
      { upsert: true, returnDocument: "after", updatePipeline: true },
    );

  let doc;
  try {
    doc = await run();
  } catch (err) {
    // Two first-ever requests can race on the unique key; the loser retries once and updates.
    if ((err as { code?: number }).code === 11000) doc = await run();
    else throw err;
  }
  if (!doc) throw new Error("rate limit upsert returned nothing");

  const retryAfterSec = Math.max(1, Math.ceil((doc.expiresAt.getTime() - now.getTime()) / 1000));
  return { allowed: doc.count <= limit, remaining: Math.max(0, limit - doc.count), retryAfterSec };
}
