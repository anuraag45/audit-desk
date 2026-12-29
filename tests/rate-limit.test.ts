import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "./db-helper";
import { rateLimit } from "@/lib/rate-limit";
import { RateLimit } from "@/models/RateLimit";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

describe("rateLimit", () => {
  it("allows up to the limit then blocks", async () => {
    const r = [];
    for (let i = 0; i < 4; i++) r.push(await rateLimit("k", 3, 60));
    expect(r.map((x) => x.allowed)).toEqual([true, true, true, false]);
    expect(r[0].remaining).toBe(2);
    expect(r[3].retryAfterSec).toBeGreaterThan(0);
  });
  it("keeps keys independent", async () => {
    await rateLimit("a", 1, 60);
    expect((await rateLimit("a", 1, 60)).allowed).toBe(false);
    expect((await rateLimit("b", 1, 60)).allowed).toBe(true);
  });
  it("is atomic under concurrency (exactly `limit` allowed)", async () => {
    const res = await Promise.all(Array.from({ length: 20 }, () => rateLimit("c", 5, 60)));
    expect(res.filter((x) => x.allowed)).toHaveLength(5);
  });
  it("starts a fresh window when the old one expired but TTL has not purged it", async () => {
    await rateLimit("d", 1, 60);
    await rateLimit("d", 1, 60); // now blocked
    await RateLimit.updateOne({ key: "d" }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const r = await rateLimit("d", 1, 60);
    expect(r.allowed).toBe(true);
    expect((await RateLimit.findOne({ key: "d" }))!.count).toBe(1);
  });
});
