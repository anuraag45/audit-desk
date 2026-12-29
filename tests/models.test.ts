import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "./db-helper";
import { User } from "@/models/User";
import { Audit } from "@/models/Audit";
import { Lead } from "@/models/Lead";
import { RateLimit } from "@/models/RateLimit";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

describe("User", () => {
  it("rejects duplicate emails (case-insensitive via lowercase)", async () => {
    await User.create({ email: "A@x.com", passwordHash: "h" });
    await expect(User.create({ email: "a@x.com", passwordHash: "h" })).rejects.toThrow(/duplicate key/);
  });
  it("requires passwordHash", async () => {
    await expect(User.create({ email: "b@x.com" })).rejects.toThrow(/passwordHash/);
  });
});

describe("Audit", () => {
  it("generates a 128-bit base64url slug and unique slugs", async () => {
    const a = await Audit.create({ url: "https://a.com", businessName: "A" });
    const b = await Audit.create({ url: "https://b.com", businessName: "B" });
    expect(a.slug).toMatch(/^[A-Za-z0-9_-]{22}$/); // 16 bytes -> 22 base64url chars
    expect(a.slug).not.toBe(b.slug);
  });
  it("rejects a duplicate slug", async () => {
    await Audit.create({ url: "https://a.com", businessName: "A", slug: "same" });
    await expect(Audit.create({ url: "https://b.com", businessName: "B", slug: "same" })).rejects.toThrow(/duplicate key/);
  });
  it("validates check enums, keeping unknown distinct from fail", async () => {
    const ok = await Audit.create({
      url: "https://a.com",
      businessName: "A",
      checks: [{ id: "speed", status: "unknown", evidence: "PSI timed out" }],
    });
    expect(ok.checks[0].status).toBe("unknown");
    await expect(
      Audit.create({ url: "https://a.com", businessName: "A", checks: [{ id: "speed", status: "maybe" }] }),
    ).rejects.toThrow(/status/);
  });
  it("has the approved indexes", async () => {
    const idx = await Audit.collection.indexes();
    expect(idx.some((i) => i.key.slug === 1 && i.unique)).toBe(true);
    expect(idx.some((i) => i.key.createdAt === -1)).toBe(true);
  });
});

describe("Lead", () => {
  it("defaults to status new and rejects invalid status", async () => {
    const audit = await Audit.create({ url: "https://a.com", businessName: "A" });
    const lead = await Lead.create({ auditId: audit._id, contactName: "Dr X", email: "x@y.com" });
    expect(lead.status).toBe("new");
    await expect(
      Lead.create({ auditId: audit._id, contactName: "Dr X", email: "x@y.com", status: "ghosted" }),
    ).rejects.toThrow(/status/);
  });
  it("has the approved indexes", async () => {
    const idx = await Lead.collection.indexes();
    expect(idx.some((i) => i.key.auditId === 1)).toBe(true);
    expect(idx.some((i) => i.key.status === 1 && i.key.createdAt === -1)).toBe(true);
  });
});

describe("RateLimit", () => {
  it("has a TTL index on expiresAt", async () => {
    const idx = await RateLimit.collection.indexes();
    const ttl = idx.find((i) => i.key.expiresAt === 1);
    expect(ttl?.expireAfterSeconds).toBe(0);
  });
});
