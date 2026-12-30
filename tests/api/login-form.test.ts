import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { POST as formLogin } from "@/app/api/auth/login-form/route";
import { POST as jsonLogin } from "@/app/api/auth/login/route";
import { hashPassword, verifySession } from "@/lib/auth";
import { User } from "@/models/User";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  await User.create({ email: "admin@example.com", passwordHash: await hashPassword("correct horse battery") });
});

const form = (fields: Record<string, string>, ip = "1.1.1.1") =>
  formLogin(new Request("http://x/api/auth/login-form", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": ip }, body: new URLSearchParams(fields) }));

describe("POST /api/auth/login-form (no JavaScript)", () => {
  it("signs in with a 303 to /dashboard, sets the session cookie, and the URL stays clean", async () => {
    const res = await form({ email: "admin@example.com", password: "correct horse battery" });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/dashboard");
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/^session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(await verifySession(cookie.split(";")[0].slice("session=".length))).toMatchObject({ email: "admin@example.com" });
  });
  it("a wrong password goes back to /login with a fixed error code and never echoes the credentials", async () => {
    const res = await form({ email: "admin@example.com", password: "wrong-password-123" });
    expect(res.status).toBe(303);
    const loc = res.headers.get("location") ?? "";
    expect(loc).toBe("/login?error=invalid");
    expect(loc).not.toMatch(/password|wrong-password|admin@example/i);
    expect(res.headers.get("set-cookie")).toBeNull();
  });
  it("an unknown email gives the same answer as a wrong password", async () => {
    const res = await form({ email: "nobody@example.com", password: "whatever-123456" });
    expect(res.headers.get("location")).toBe("/login?error=invalid");
  });
  it("missing fields go back with error=input", async () => {
    expect((await form({ email: "admin@example.com" })).headers.get("location")).toBe("/login?error=input");
  });
  it("keeps a safe next path and drops an unsafe one", async () => {
    const ok = await form({ email: "admin@example.com", password: "correct horse battery", next: "/dashboard/audits?page=2" });
    expect(ok.headers.get("location")).toBe("/dashboard/audits?page=2");
    const evil = await form({ email: "admin@example.com", password: "correct horse battery", next: "https://evil.example/" });
    expect(evil.headers.get("location")).toBe("/dashboard");
    const failWithNext = await form({ email: "admin@example.com", password: "nope-nope-nope", next: "/dashboard/audits" });
    expect(failWithNext.headers.get("location")).toBe("/login?error=invalid&next=%2Fdashboard%2Faudits");
  });
  it("shares the rate limit with the JSON login: 10 failures lock out both", async () => {
    for (let i = 0; i < 10; i++) await form({ email: "admin@example.com", password: `bad-password-${i}` }, `2.2.2.${i}`);
    const res = await form({ email: "admin@example.com", password: "correct horse battery" }, "3.3.3.3");
    expect(res.headers.get("location")).toBe("/login?error=rate");
    const json = await jsonLogin(new Request("http://x", { method: "POST", headers: { "x-forwarded-for": "4.4.4.4" }, body: JSON.stringify({ email: "admin@example.com", password: "correct horse battery" }) }));
    expect(json.status).toBe(429);
  });
});
