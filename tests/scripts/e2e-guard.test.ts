import { afterEach, describe, expect, it } from "vitest";
import { assertSafeToSeed, isLocalMongo } from "../../scripts/e2e-seed";
import { getEnv } from "@/lib/env";

describe("e2e database guard", () => {
  const saved = process.env.MONGODB_URI;
  afterEach(() => {
    process.env.MONGODB_URI = saved;
  });

  it("accepts only local hosts", () => {
    expect(isLocalMongo("mongodb://127.0.0.1:27555/e2e")).toBe(true);
    expect(isLocalMongo("mongodb://localhost/e2e")).toBe(true);
    expect(isLocalMongo("mongodb+srv://user:pw@cluster0.abcde.mongodb.net/audit-desk")).toBe(false);
    expect(isLocalMongo("mongodb://user:pw@db.example.com:27017/x")).toBe(false);
    expect(isLocalMongo("mongodb://127.0.0.1,db.example.com/x")).toBe(false);
  });

  it("refuses to run when the environment points at a remote database", () => {
    process.env.MONGODB_URI = "mongodb+srv://user:pw@cluster0.abcde.mongodb.net/audit-desk";
    expect(() => assertSafeToSeed("mongodb://127.0.0.1:27555/e2e")).toThrow(/Refusing/);
    process.env.MONGODB_URI = "mongodb://placeholder";
    expect(() => assertSafeToSeed("mongodb://127.0.0.1:27555/e2e")).toThrow(/Refusing/);
  });

  it("refuses a non-local target even with a clean environment", () => {
    delete process.env.MONGODB_URI;
    expect(() => assertSafeToSeed("mongodb://db.example.com/e2e")).toThrow(/Refusing/);
    expect(() => assertSafeToSeed("mongodb://127.0.0.1:27555/e2e")).not.toThrow();
  });
});

describe("getEnv", () => {
  it("treats an empty optional variable as not set", () => {
    process.env.ADMIN_PASSWORD = "";
    process.env.PAGESPEED_API_KEY = "";
    expect(getEnv().PAGESPEED_API_KEY).toBeUndefined();
    delete process.env.ADMIN_PASSWORD;
    delete process.env.PAGESPEED_API_KEY;
  });
});
