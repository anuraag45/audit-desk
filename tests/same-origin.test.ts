import { describe, expect, it } from "vitest";
import { requireSameOrigin } from "@/lib/api";

const req = (headers: Record<string, string>) => new Request("https://desk.example/api/x", { method: "POST", headers });

describe("requireSameOrigin", () => {
  it("accepts a matching Origin", () => {
    expect(requireSameOrigin(req({ origin: "https://desk.example", host: "desk.example" }))).toBeNull();
  });
  it("refuses another origin with 403", async () => {
    const res = requireSameOrigin(req({ origin: "https://evil.example", host: "desk.example" }));
    expect(res?.status).toBe(403);
  });
  it("refuses a malformed Origin", () => {
    expect(requireSameOrigin(req({ origin: "null", host: "desk.example" }))?.status).toBe(403);
  });
  it("accepts fetch metadata same-origin when Origin is absent", () => {
    expect(requireSameOrigin(req({ "sec-fetch-site": "same-origin" }))).toBeNull();
  });
  it("refuses when neither header proves same origin", () => {
    expect(requireSameOrigin(req({}))?.status).toBe(403);
    expect(requireSameOrigin(req({ "sec-fetch-site": "cross-site" }))?.status).toBe(403);
  });
});
