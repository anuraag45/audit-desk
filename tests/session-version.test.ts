import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose";
import { startDb, stopDb, clearAll } from "./db-helper";
import { state } from "./api/harness";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));

import { authenticate, getSession, signSession } from "@/lib/auth";
import { hashPassword } from "@/lib/auth";
import { User } from "@/models/User";

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearAll);

const key = () => new TextEncoder().encode(process.env.AUTH_SECRET);

describe("session version", () => {
  it("accepts a token issued before versioning (no sv claim) for a user at version 0", async () => {
    const u = await User.create({ email: "a@x.com", passwordHash: "h" });
    state.token = await new SignJWT({ email: "a@x.com" }).setProtectedHeader({ alg: "HS256" }).setSubject(String(u._id)).setExpirationTime("1h").sign(key());
    expect(await getSession()).toEqual({ userId: String(u._id), email: "a@x.com" });
  });
  it("rejects every older token after the version is bumped, and accepts a fresh one", async () => {
    const u = await User.create({ email: "a@x.com", passwordHash: "h" });
    const old = await signSession(String(u._id), "a@x.com", 0);
    state.token = old;
    expect(await getSession()).not.toBeNull();
    await User.updateOne({ _id: u._id }, { $inc: { sessionVersion: 1 } });
    expect(await getSession()).toBeNull();
    state.token = await signSession(String(u._id), "a@x.com", 1);
    expect(await getSession()).not.toBeNull();
  });
  it("authenticate() signs the user's current version into the token", async () => {
    await User.create({ email: "a@x.com", passwordHash: await hashPassword("a long enough password"), sessionVersion: 3 });
    state.token = (await authenticate("a@x.com", "a long enough password")) ?? undefined;
    expect(await getSession()).not.toBeNull();
    await User.updateOne({ email: "a@x.com" }, { $inc: { sessionVersion: 1 } });
    expect(await getSession()).toBeNull();
  });
  it("returns null without a token", async () => {
    state.token = undefined;
    expect(await getSession()).toBeNull();
  });
});
