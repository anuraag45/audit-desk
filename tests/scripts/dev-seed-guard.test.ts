import { describe, expect, it } from "vitest";
import { isLocalMongo } from "../../scripts/dev-seed-xray-demo";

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
    // The import at the top of this file already ran with MONGODB_URI=placeholder; if main() had run it would have thrown.
    expect(typeof isLocalMongo).toBe("function");
  });
});
