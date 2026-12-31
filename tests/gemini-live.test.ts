import { describe, expect, it } from "vitest";
import { generateStructured } from "@/lib/gemini";

// LIVE smoke test against the real Gemini API. It uses ONE tiny request with no personal data and skips with a
// stated reason when GEMINI_API_KEY is not set in the environment (it never reads .env.local or prints the key).
// Run it with: GEMINI_API_KEY=... npx vitest run tests/gemini-live.test.ts
const key = process.env.GEMINI_API_KEY;

describe("Gemini live smoke test", () => {
  it("returns parseable JSON from the configured model", async (t) => {
    if (!key) t.skip("GEMINI_API_KEY is not set in the environment, so the live endpoint was not called. The HTTP boundary is covered by gemini-structured.test.ts against a local fake server.");
    const r = await generateStructured({ apiKey: key, model: process.env.GEMINI_MODEL, system: 'Reply with one JSON object only: {"ok": true}.', user: "<data>{}</data>", timeoutMs: 25_000 });
    expect(r.state, JSON.stringify(r)).toBe("ok");
  }, 60_000);
});
