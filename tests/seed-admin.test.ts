import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes } from "./db-helper";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));

import { upsertAdmin, writePasswordToEnvFile } from "@/lib/admin-seed";
import { verifyPassword } from "@/lib/auth";
import { User } from "@/models/User";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);

describe("seed admin", () => {
  it("upserts one user with a hashed random password; re-running rotates it", async () => {
    const p1 = await upsertAdmin("boss@x.com");
    const p2 = await upsertAdmin("boss@x.com");
    expect(p1).not.toBe(p2);
    expect(await User.countDocuments({ email: "boss@x.com" })).toBe(1);
    const u = await User.findOne({ email: "boss@x.com" });
    expect(u!.passwordHash).not.toContain(p2);
    expect(await verifyPassword(p2, u!.passwordHash)).toBe(true);
    expect(await verifyPassword(p1, u!.passwordHash)).toBe(false);
  });

  it("uses the configured password and rejects unsafe lengths", async () => {
    const password = "a".repeat(24);
    await upsertAdmin("admin@example.com", password);
    const user = await User.findOne({ email: "admin@example.com" });
    expect(await verifyPassword(password, user!.passwordHash)).toBe(true);
    await expect(upsertAdmin("admin@example.com", "short")).rejects.toThrow();
    await expect(upsertAdmin("admin@example.com", "é".repeat(37))).rejects.toThrow();
  });

  it("writes ADMIN_PASSWORD to the env file, replacing old value and keeping others", () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "seed-")), ".env.local");
    fs.writeFileSync(f, "MONGODB_URI=x\nADMIN_PASSWORD=old\n");
    writePasswordToEnvFile(f, "newpw");
    expect(fs.readFileSync(f, "utf8")).toBe("MONGODB_URI=x\nADMIN_PASSWORD=newpw\n");
  });
});
