import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { authedAs, goodSite, listen, siteHandler, state } from "./harness";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));
vi.mock("@/lib/fetcher", async (orig) => {
  const real = await orig<typeof import("@/lib/fetcher")>();
  const { fetchSafeWith } = await import("@/lib/fetcher/fetch");
  return { ...real, fetchSafe: (url: string) => fetchSafeWith(url, { resolve: async () => [{ address: "93.184.216.34", family: 4 }], connect: () => ({ address: "127.0.0.1", port: state.sitePort }) }) };
});

import { POST as createAudit } from "@/app/api/audits/route";
import { POST as addCompetitor } from "@/app/api/audits/[id]/competitors/route";
import { DELETE as removeCompetitor } from "@/app/api/audits/[id]/competitors/[cid]/route";
import { signSession } from "@/lib/auth";
import { Audit } from "@/models/Audit";

let site: Awaited<ReturnType<typeof listen>>;
beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  site = await listen((q, s) => siteHandler(goodSite())(q, s));
  state.sitePort = site.port;
  authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
});
afterEach(() => site.close());

const post = (b?: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, body: b ? JSON.stringify(b) : undefined });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const add = (id: string, n: number) => addCompetitor(post({ url: `http://race${n}.example.test/`, businessName: `Rival ${n}` }), ctx(id));

describe("competitor cap under concurrency", () => {
  it("six simultaneous adds create exactly three, the rest get 409, and the database holds three distinct slots", async () => {
    const id = (await (await createAudit(post({ url: "http://clinic.example.test/", businessName: "Me Dental" }))).json()).id as string;
    const results = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => add(id, n)));
    const codes = results.map((r) => r.status).sort();
    expect(codes).toEqual([201, 201, 201, 409, 409, 409]);
    const docs = await Audit.find({ competitorOf: id, archivedAt: null }).select("competitorSlot").lean<{ competitorSlot: number }[]>();
    expect(docs.map((d) => d.competitorSlot).sort()).toEqual([1, 2, 3]);
  });

  it("removing a competitor frees its slot for the next add, and the unique index refuses a duplicate slot", async () => {
    const id = (await (await createAudit(post({ url: "http://clinic.example.test/", businessName: "Me Dental" }))).json()).id as string;
    const first = await add(id, 1);
    await add(id, 2);
    await add(id, 3);
    expect((await add(id, 4)).status).toBe(409);
    const cid = (await first.json()).id as string;
    expect((await removeCompetitor(post(), { params: Promise.resolve({ id, cid }) })).status).toBe(200);
    expect((await add(id, 5)).status).toBe(201);
    await expect(Audit.create({ url: "http://dup.example.test/", businessName: "Dup", competitorOf: id, competitorSlot: 2, status: "complete" })).rejects.toMatchObject({ code: 11000 });
  });

  it("a slot held by an audit archived through another route is released", async () => {
    const id = (await (await createAudit(post({ url: "http://clinic.example.test/", businessName: "Me Dental" }))).json()).id as string;
    const ids: string[] = [];
    for (const n of [1, 2, 3]) ids.push((await (await add(id, n)).json()).id);
    await Audit.updateOne({ _id: ids[0] }, { $set: { archivedAt: new Date() } }); // archived but slot still set
    expect((await add(id, 9)).status).toBe(201);
  });
});
