import { describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose";

// getSession uses next/headers, which only works inside a request; we test the pure parts.
vi.mock("next/headers", () => ({ cookies: vi.fn() }));

import { hashPassword, verifyPassword, signSession, verifySession, sessionCookieOptions } from "@/lib/auth";

describe("passwords", () => {
  it("verifies the right password and rejects the wrong one", async () => {
    const hash = await hashPassword("correct horse");
    expect(hash).not.toContain("correct horse");
    expect(await verifyPassword("correct horse", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });
});

describe("session JWT", () => {
  it("round-trips", async () => {
    const t = await signSession("123", "a@x.com");
    expect(await verifySession(t)).toEqual({ userId: "123", email: "a@x.com" });
  });
  it("rejects missing token", async () => {
    expect(await verifySession(undefined)).toBeNull();
  });
  it("rejects a tampered payload", async () => {
    const [h, p, s] = (await signSession("123", "a@x.com")).split(".");
    const evil = Buffer.from(JSON.stringify({ sub: "999", email: "evil@x.com", exp: 9999999999 })).toString("base64url");
    expect(await verifySession(`${h}.${evil}.${s}`)).toBeNull();
    expect(p).toBeTruthy();
  });
  it("rejects a token signed with another secret", async () => {
    const t = await new SignJWT({ email: "a@x.com" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("123")
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("a-different-secret-a-different-secret!!"));
    expect(await verifySession(t)).toBeNull();
  });
  it("rejects an expired token", async () => {
    const t = await new SignJWT({ email: "a@x.com" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("123")
      .setExpirationTime(Math.floor(Date.now() / 1000) - 10)
      .sign(new TextEncoder().encode(process.env.AUTH_SECRET!));
    expect(await verifySession(t)).toBeNull();
  });
  it("rejects alg none", async () => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const t = `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: "1", email: "a@x.com" })}.`;
    expect(await verifySession(t)).toBeNull();
  });
});

describe("cookie options", () => {
  it("is httpOnly + SameSite=Lax, Secure only in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(sessionCookieOptions()).toMatchObject({ httpOnly: true, sameSite: "lax", secure: true });
    vi.stubEnv("NODE_ENV", "development");
    expect(sessionCookieOptions()).toMatchObject({ httpOnly: true, sameSite: "lax", secure: false });
    vi.unstubAllEnvs();
  });
});
