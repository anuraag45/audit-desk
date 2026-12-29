import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { POST as enquiry } from "@/app/api/r/[slug]/enquiry/route";
import { Audit } from "@/models/Audit";
import { Lead } from "@/models/Lead";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

const call = (slug: string, body: unknown, ip = "2.2.2.2") =>
  enquiry(
    new Request("http://x", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ slug }) },
  );
const mkAudit = () => Audit.create({ url: "http://site.test/", businessName: "Bright Smile" });
const valid = { contactName: "Dr. Lee", email: "Lee@Example.com", checkIds: ["meta", "speed"] };

describe("POST /api/r/[slug]/enquiry (public)", () => {
  it("creates a lead without any session", async () => {
    const a = await mkAudit();
    const res = await call(a.slug, valid);
    expect(res.status).toBe(201);
    const lead = await Lead.findOne().lean();
    expect(String(lead!.auditId)).toBe(String(a._id));
    expect(lead).toMatchObject({ contactName: "Dr. Lee", email: "lee@example.com", status: "new", checkIds: ["meta", "speed"] });
  });

  it("400 on invalid input or malformed slug", async () => {
    const a = await mkAudit();
    for (const bad of [{}, { ...valid, email: "nope" }, { ...valid, contactName: "" }, { ...valid, checkIds: ["bogus"] }, { ...valid, contactName: "x".repeat(121) }]) {
      expect((await call(a.slug, bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await call("short", valid)).status).toBe(400);
    expect(await Lead.countDocuments()).toBe(0);
  });

  it("404 for a well-formed slug that does not exist", async () => {
    expect((await call("A".repeat(22), valid)).status).toBe(404);
  });

  it("429 after 5 enquiries per hour from one IP", async () => {
    const a = await mkAudit();
    for (let i = 0; i < 5; i++) expect((await call(a.slug, valid, "7.7.7.7")).status).toBe(201);
    const res = await call(a.slug, valid, "7.7.7.7");
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await Lead.countDocuments()).toBe(5);
  });

  it("the per-IP limit keys on the last x-forwarded-for entry, so a client-chosen first entry does not help", async () => {
    const a = await mkAudit();
    for (let i = 0; i < 5; i++) expect((await call(a.slug, valid, `fake-${i}, 8.8.8.8`)).status).toBe(201);
    expect((await call(a.slug, valid, "fake-99, 8.8.8.8")).status).toBe(429);
  });

  it("429 after 20 enquiries per day for one report, even from different IPs", async () => {
    const a = await mkAudit();
    for (let i = 0; i < 20; i++) expect((await call(a.slug, valid, `10.0.0.${i}`)).status).toBe(201);
    expect((await call(a.slug, valid, "10.0.1.1")).status).toBe(429);
  });
});
