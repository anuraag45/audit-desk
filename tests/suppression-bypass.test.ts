import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "./db-helper";
import { addSuppression, hashEmail, outreachBlock, stripPlusTag } from "@/lib/services/suppression";
import { Audit } from "@/models/Audit";
import { Lead } from "@/models/Lead";
import { Prospect } from "@/models/Prospect";
import { Suppression } from "@/models/Suppression";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

// Phase 2 review: attempts to get around the do-not-contact list. FIXTURE addresses only (example.test).
describe("suppression bypass attempts", () => {
  it("strips a +tag only for checking", () => {
    expect(stripPlusTag("Dana+Offer@Clinic.example.test")).toBe("dana@clinic.example.test");
    expect(stripPlusTag("+x@clinic.example.test")).toBe("+x@clinic.example.test");
    expect(stripPlusTag("no-at-sign")).toBe("no-at-sign");
  });
  it("blocks a listed address in another case, with spaces, or with a +tag", async () => {
    await addSuppression({ type: "email", value: "dana@clinic.example.test" });
    for (const email of ["DANA@Clinic.Example.Test", "  dana@clinic.example.test  ", "dana+promo@clinic.example.test", "Dana+a+b@CLINIC.example.test"]) {
      expect(await outreachBlock({ email }), email).toMatchObject({ code: "suppressed" });
    }
    expect(await outreachBlock({ email: "other@clinic.example.test" })).toBeNull();
  });
  it("blocks a listed domain for subdomain addresses and for an audit of the subdomain", async () => {
    await addSuppression({ type: "domain", value: "clinic.example.test" });
    expect(await outreachBlock({ email: "x@mail.clinic.example.test" })).toMatchObject({ code: "suppressed" });
    const a = await Audit.create({ url: "https://www.clinic.example.test/about", businessName: "FIXTURE A", status: "complete", speedState: "done", checks: [] });
    expect(await outreachBlock({ auditId: String(a._id) })).toMatchObject({ code: "suppressed" });
  });
  it("a look-alike domain is not blocked (no substring matching)", async () => {
    await addSuppression({ type: "domain", value: "clinic.example.test" });
    expect(await outreachBlock({ email: "x@notclinic.example.test" })).toBeNull();
  });
  it("blocks through the lead's own email and the prospect behind it", async () => {
    const p = await Prospect.create({ businessName: "FIXTURE P", email: "p@pros.example.test", status: "do_not_contact" });
    const lead = await Lead.create({ source: "manual", businessName: "FIXTURE L", email: "l@else.example.test", prospectId: p._id });
    expect(await outreachBlock({ leadId: String(lead._id) })).toMatchObject({ code: "suppressed" });
    await addSuppression({ type: "email", value: "l@else.example.test" });
    await Prospect.deleteMany({});
    expect(await outreachBlock({ leadId: String(lead._id) })).toMatchObject({ code: "suppressed" });
  });
  it("an erased (hashed) address still blocks, in any case", async () => {
    await Suppression.create({ type: "email", value: hashEmail("gone@clinic.example.test"), reason: "requested_deletion", createdAt: new Date() });
    expect(await outreachBlock({ email: "GONE@clinic.example.test" })).toMatchObject({ code: "suppressed" });
    expect(await outreachBlock({ email: "gone+x@clinic.example.test" })).toMatchObject({ code: "suppressed" });
  });
});
