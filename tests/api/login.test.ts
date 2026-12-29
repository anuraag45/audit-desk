import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));

import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { upsertAdmin } from "@/lib/admin-seed";
import { verifySession } from "@/lib/auth";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

const req = (body: unknown, ip = "1.1.1.1") =>
  new Request("http://localhost/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });

describe("POST /api/auth/login", () => {
  it("logs in the seeded admin and sets a safe session cookie", async () => {
    const password = await upsertAdmin("Admin@Example.com");
    const res = await login(req({ email: "admin@example.com", password }));
    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toMatch(/^session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    const token = /^session=([^;]+)/.exec(cookie)![1];
    expect((await verifySession(token))?.email).toBe("admin@example.com");
  });

  it("gives the same generic 401 for wrong password and unknown email", async () => {
    await upsertAdmin("admin@example.com");
    const a = await login(req({ email: "admin@example.com", password: "nope" }));
    const b = await login(req({ email: "ghost@example.com", password: "nope" }));
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(await a.json()).toEqual(await b.json());
    expect(a.headers.get("set-cookie")).toBeNull();
  });

  it("rejects invalid input with 400", async () => {
    expect((await login(req({ email: "not-an-email", password: "x" }))).status).toBe(400);
    expect((await login(req({}))).status).toBe(400);
  });

  it("returns 429 with Retry-After after 10 attempts from one IP", async () => {
    for (let i = 0; i < 10; i++) await login(req({ email: `u${i}@x.com`, password: "bad" }, "9.9.9.9"));
    const res = await login(req({ email: "u99@x.com", password: "bad" }, "9.9.9.9"));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("logout clears the cookie", async () => {
    const res = await logout();
    expect(res.headers.get("set-cookie")).toMatch(/session=;/);
  });
});
