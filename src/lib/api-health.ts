import mongoose from "mongoose";
import { getEnv } from "@/lib/env";
import { resolveModel } from "@/lib/gemini";
import { ApiEvent } from "@/models/ApiEvent";

// Health view for Settings. Everything here is either a live check or a count of what THIS APP recorded.
// It is not the provider's quota, and no key (or part of one) ever leaves this module.
export const USAGE_LABEL = "Recorded by this app. This is not your provider quota.";

export type ProviderHealth = {
  provider: "pagespeed" | "gemini";
  configured: boolean;
  model: string | null;
  calls24h: number;
  calls30d: number;
  failures30d: number;
  lastSuccessAt: Date | null;
  lastFailureAt: Date | null;
  lastFailureReason: string;
};

export type MongoHealth = { ok: boolean; pingMs: number | null; storageBytes: number | null; error: string };

async function providerHealth(provider: "pagespeed" | "gemini", configured: boolean, now: Date): Promise<ProviderHealth> {
  const d1 = new Date(now.getTime() - 86_400_000);
  const d30 = new Date(now.getTime() - 30 * 86_400_000);
  const [calls24h, calls30d, failures30d, lastOk, lastFail] = await Promise.all([
    ApiEvent.countDocuments({ provider, createdAt: { $gte: d1 } }),
    ApiEvent.countDocuments({ provider, createdAt: { $gte: d30 } }),
    ApiEvent.countDocuments({ provider, ok: false, createdAt: { $gte: d30 } }),
    ApiEvent.findOne({ provider, ok: true }).sort({ createdAt: -1 }).select("createdAt").lean(),
    ApiEvent.findOne({ provider, ok: false }).sort({ createdAt: -1 }).select("createdAt reason").lean(),
  ]);
  return {
    provider,
    configured,
    model: provider === "gemini" ? resolveModel(process.env.GEMINI_MODEL) : null,
    calls24h,
    calls30d,
    failures30d,
    lastSuccessAt: lastOk?.createdAt ?? null,
    lastFailureAt: lastFail?.createdAt ?? null,
    lastFailureReason: lastFail?.reason ?? "",
  };
}

export async function mongoHealth(timeoutMs = 3000): Promise<MongoHealth> {
  const started = Date.now();
  try {
    const db = mongoose.connection.db;
    if (!db) throw new Error("not connected");
    await Promise.race([db.admin().ping(), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), timeoutMs))]);
    const pingMs = Date.now() - started;
    // dbStats can be refused on some Atlas tiers: then storage is simply "Unavailable".
    const stats = await db.command({ dbStats: 1 }).catch(() => null);
    const bytes = typeof stats?.storageSize === "number" ? stats.storageSize : typeof stats?.dataSize === "number" ? stats.dataSize : null;
    return { ok: true, pingMs, storageBytes: bytes, error: "" };
  } catch (e) {
    return { ok: false, pingMs: null, storageBytes: null, error: e instanceof Error && e.message === "timeout" ? "No answer within 3 seconds." : "The database did not answer." };
  }
}

export async function getApiHealth(now: Date = new Date()) {
  const env = getEnv();
  const [mongo, pagespeed, gemini] = await Promise.all([
    mongoHealth(),
    providerHealth("pagespeed", !!env.PAGESPEED_API_KEY, now),
    providerHealth("gemini", !!env.GEMINI_API_KEY, now),
  ]);
  return { mongo, pagespeed, gemini, usageLabel: USAGE_LABEL };
}
