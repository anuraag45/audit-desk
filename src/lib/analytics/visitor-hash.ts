import crypto from "node:crypto";
import { getEnv } from "@/lib/env";

export const utcDay = (d: Date) => d.toISOString().slice(0, 10);

// The session signing key is never used directly: a separate key is derived for this purpose.
const derivedKey = () => crypto.createHmac("sha256", getEnv().AUTH_SECRET).update("report-view-v1").digest();

/**
 * Daily visitor token: 16 hex chars of HMAC-SHA256(day, ip, user agent). The day is part of the input, so the same
 * browser gets a different token tomorrow and visits cannot be followed across days. The IP is never stored.
 */
export function visitorHash(ip: string, userAgent: string, day: string): string {
  return crypto.createHmac("sha256", derivedKey()).update(`${day}\n${ip}\n${userAgent}`).digest("hex").slice(0, 16);
}
