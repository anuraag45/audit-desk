import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { authedAs, state } from "./harness";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));

import { GET } from "@/app/api/notifications/route";
import { signSession } from "@/lib/auth";
import { Notification } from "@/models/Notification";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
});

describe("GET /api/notifications", () => {
  it("401 without a session and with a tampered token", async () => {
    authedAs(undefined);
    expect((await GET()).status).toBe(401);
    authedAs("not.a.jwt");
    expect((await GET()).status).toBe(401);
  });
  it("returns the unread count only, and read items do not count", async () => {
    await Notification.create({ type: "new_lead", title: "FIXTURE a" });
    await Notification.create({ type: "new_lead", title: "FIXTURE b" });
    await Notification.create({ type: "new_lead", title: "FIXTURE c", readAt: new Date() });
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ unreadCount: 2 });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
