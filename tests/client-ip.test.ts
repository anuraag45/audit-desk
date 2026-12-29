import { describe, expect, it } from "vitest";
import { clientIp } from "@/lib/api";

const req = (xff?: string) => new Request("http://x", { headers: xff === undefined ? {} : { "x-forwarded-for": xff } });

describe("clientIp", () => {
  it("uses the last entry (appended by our proxy), not the client-controlled first one", () => {
    expect(clientIp(req("6.6.6.6, 203.0.113.9"))).toBe("203.0.113.9");
    expect(clientIp(req("203.0.113.9"))).toBe("203.0.113.9");
  });
  it("falls back to one shared bucket when the header is missing or empty", () => {
    expect(clientIp(req())).toBe("unknown");
    expect(clientIp(req(""))).toBe("unknown");
  });
});
