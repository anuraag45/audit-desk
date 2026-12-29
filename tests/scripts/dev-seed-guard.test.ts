import { describe, expect, it, vi } from "vitest";
import { isLocalMongo } from "../../scripts/dev-seed-xray-demo";

vi.mock("@/lib/env", () => ({ getEnv: vi.fn() }));
vi.mock("@/lib/db", () => ({ connectDb: vi.fn(), disconnectDb: vi.fn() }));

describe("dev seed isLocalMongo guard", () => {
  it.each([
    "mongodb://127.0.0.1:27017/audit-desk",
    "mongodb://localhost/audit-desk",
    "mongodb://user:pw@localhost:27017/db?authSource=admin",
    "mongodb://[::1]:27017/db",
    "mongodb://localhost:27017,127.0.0.1:27018/db",
  ])("allows %s", (uri) => expect(isLocalMongo(uri)).toBe(true));

  it.each([
    "mongodb://localhost@evil.com/db",
    "mongodb://localhost:pw@evil.com/db",
    "mongodb://a:b@c@evil.com/db",
    "mongodb://a,evil.com/db",
    "mongodb://localhost,evil.com/db",
    "mongodb://evil.com/db",
    "mongodb://localhost.evil.com/db",
    "mongodb+srv://localhost/db",
    "mongodb+srv://cluster0.abc.mongodb.net/db",
    "http://localhost/db",
    "localhost",
    "",
  ])("refuses %s", (uri) => expect(isLocalMongo(uri)).toBe(false));

  it("importing the module does not run main() or touch the database", async () => {
    const { getEnv } = await import("@/lib/env");
    const { connectDb } = await import("@/lib/db");
    expect(getEnv).not.toHaveBeenCalled();
    expect(connectDb).not.toHaveBeenCalled();
  });
});
