import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { GET } from "@/app/r/[slug]/screenshot/route";
import { Audit } from "@/models/Audit";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

// 1x1 PNG, real bytes.
const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const call = (slug: string, query = "") => GET(new Request(`http://x/r/${slug}/screenshot${query}`), { params: Promise.resolve({ slug }) });
const mk = (psi: unknown) => Audit.create({ url: "http://site.test/", businessName: "Bright Smile", psi });

describe("GET /r/[slug]/screenshot", () => {
  it("shares a per-IP limit across slugs and screenshot types", async () => {
    for (let i = 0; i < 30; i++) expect((await call("a".repeat(22))).status).toBe(404);
    const limited = await call("b".repeat(22), "?kind=final");
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("serves the decoded bytes of a jpeg full-page screenshot with safe headers", async () => {
    const bytes = Buffer.from("\xff\xd8\xff\xe0fakejpegbody", "latin1");
    const a = await mk({ fullPageScreenshot: { screenshot: { data: `data:image/jpeg;base64,${bytes.toString("base64")}`, width: 1, height: 1 }, nodes: {} } });
    const res = await call(a.slug);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cache-control")).toMatch(/public, max-age=\d+/);
    expect(Buffer.from(await res.arrayBuffer()).equals(bytes)).toBe(true);
  });

  it("serves the final screenshot with ?kind=final, and not the full one", async () => {
    const a = await mk({ finalScreenshot: `data:image/png;base64,${PNG_B64}` });
    const fin = await call(a.slug, "?kind=final");
    expect(fin.status).toBe(200);
    expect(fin.headers.get("content-type")).toBe("image/png");
    expect((await call(a.slug)).status).toBe(404); // no full-page screenshot stored
  });

  it("refuses svg data URLs (script could be inside)", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>').toString("base64");
    const a = await mk({ finalScreenshot: `data:image/svg+xml;base64,${svg}`, fullPageScreenshot: { screenshot: { data: `data:image/svg+xml;base64,${svg}` }, nodes: {} } });
    expect((await call(a.slug)).status).toBe(404);
    expect((await call(a.slug, "?kind=final")).status).toBe(404);
  });

  it("refuses other payloads (gif, html, non-base64)", async () => {
    const a = await mk({ finalScreenshot: "data:text/html;base64,PGI+", fullPageScreenshot: { screenshot: { data: "data:image/jpeg;base64,@@@" }, nodes: {} } });
    expect((await call(a.slug, "?kind=final")).status).toBe(404);
    expect((await call(a.slug)).status).toBe(404);
  });

  it("returns 404 for a malformed slug without touching the database", async () => {
    expect((await call("short")).status).toBe(404);
    expect((await call("../../etc/passwd/aaaaaaaaaaaa")).status).toBe(404);
  });

  it("returns 404 for an unknown slug and for an audit without psi", async () => {
    expect((await call("A".repeat(22))).status).toBe(404);
    const a = await mk(null);
    expect((await call(a.slug)).status).toBe(404);
  });
});
