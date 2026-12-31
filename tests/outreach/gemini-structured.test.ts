import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeAll, afterAll, describe, expect, it } from "vitest";
import { generateStructured, GEMINI_MODEL, resolveBaseUrl, resolveModel } from "@/lib/gemini";

// HTTP-boundary tests against a LOCAL FAKE Gemini server (this file's `fake`). It is a test double, labelled as
// such: it returns canned bodies so the client's parsing, retry and error mapping can be checked without a key.
// The real endpoint is covered by tests/gemini-live.test.ts, which skips when no key is set.

type Hit = { url: string; key: string | undefined; body: { systemInstruction?: unknown; contents?: { parts: { text: string }[] }[]; generationConfig?: Record<string, unknown> } };
let hits: Hit[] = [];
let script: ((n: number) => { status: number; body?: unknown; raw?: string; headers?: Record<string, string>; delayMs?: number })[] = [];
let server: http.Server;
let base = "";

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      hits.push({ url: req.url ?? "", key: req.headers["x-goog-api-key"] as string | undefined, body: JSON.parse(data || "{}") });
      const step = script[Math.min(hits.length - 1, script.length - 1)](hits.length);
      const send = () => {
        res.writeHead(step.status, { "content-type": "application/json", ...step.headers });
        res.end(step.raw ?? JSON.stringify(step.body ?? {}));
      };
      if (step.delayMs) setTimeout(send, step.delayMs);
      else send();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));
afterEach(() => {
  hits = [];
  script = [];
});

const ok = (obj: unknown) => ({ status: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] } });
const call = (extra: Partial<Parameters<typeof generateStructured>[0]> = {}) =>
  generateStructured({ apiKey: "FIXTURE-KEY", baseUrl: base, system: "SYS", user: "<data>{}</data>", backoffMs: 1, sleep: async () => {}, ...extra });

describe("generateStructured against a local fake server", () => {
  it("makes no request without a key", async () => {
    expect(await call({ apiKey: undefined })).toEqual({ state: "not_configured" });
    expect(hits).toHaveLength(0);
  });
  it("200: parses JSON, sends the key in a header (never the URL), the model in the path and asks for JSON", async () => {
    script = [() => ok({ subject: "hi" })];
    const r = await call({ model: "gemini-test-model" });
    expect(r).toMatchObject({ state: "ok", json: { subject: "hi" }, model: "gemini-test-model", attempts: 1 });
    expect(hits[0].url).toBe("/v1beta/models/gemini-test-model:generateContent");
    expect(hits[0].url).not.toContain("FIXTURE-KEY");
    expect(hits[0].key).toBe("FIXTURE-KEY");
    expect(hits[0].body.generationConfig?.responseMimeType).toBe("application/json");
    expect(hits[0].body.contents?.[0].parts[0].text).toBe("<data>{}</data>");
  });
  it("accepts JSON wrapped in a code fence", async () => {
    script = [() => ({ status: 200, body: { candidates: [{ content: { parts: [{ text: '```json\n{"a":1}\n```' }] } }] } })];
    expect(await call()).toMatchObject({ state: "ok", json: { a: 1 } });
  });
  it("bad JSON and empty text are errors, not drafts", async () => {
    script = [() => ({ status: 200, body: { candidates: [{ content: { parts: [{ text: "not json at all" }] } }] } })];
    expect(await call()).toMatchObject({ state: "error", reason: "Gemini did not return valid JSON" });
    script = [() => ({ status: 200, body: { candidates: [] } })];
    expect(await call()).toMatchObject({ state: "error", reason: "Gemini returned no text" });
  });
  it("retries 500 then succeeds, with bounded backoff", async () => {
    const waits: number[] = [];
    script = [() => ({ status: 500 }), () => ({ status: 503 }), () => ok({ x: 1 })];
    const r = await call({ sleep: async (ms) => void waits.push(ms), backoffMs: 100 });
    expect(r).toMatchObject({ state: "ok", attempts: 3 });
    expect(waits).toEqual([100, 200]);
  });
  it("retries 429 and maps a persistent 429 to quota", async () => {
    script = [() => ({ status: 429, raw: "FIXTURE provider text that must not be shown" })];
    const r = await call({ maxRetries: 2 });
    expect(r).toEqual({ state: "quota", attempts: 3 });
    expect(JSON.stringify(r)).not.toContain("provider text");
  });
  it("honours a short Retry-After but caps the wait", async () => {
    const waits: number[] = [];
    script = [() => ({ status: 429, headers: { "retry-after": "120" } }), () => ok({})];
    await call({ sleep: async (ms) => void waits.push(ms) });
    expect(waits).toEqual([4000]);
  });
  it("gives up after the retry limit on 500 and reports the status only", async () => {
    script = [() => ({ status: 500, raw: "secret provider text" })];
    const r = await call({ maxRetries: 1 });
    expect(r).toEqual({ state: "error", reason: "Gemini returned HTTP 500", httpStatus: 500, attempts: 2 });
  });
  it("does not retry other 4xx", async () => {
    script = [() => ({ status: 400 })];
    expect(await call()).toMatchObject({ state: "error", httpStatus: 400, attempts: 1 });
    expect(hits).toHaveLength(1);
    script = [() => ({ status: 403 })];
    hits = [];
    expect(await call()).toMatchObject({ state: "error", httpStatus: 403, attempts: 1 });
  });
  it("maps a slow reply to timeout and does not retry it", async () => {
    script = [() => ({ status: 200, body: {}, delayMs: 400 })];
    expect(await call({ timeoutMs: 50 })).toEqual({ state: "timeout", attempts: 1 });
    expect(hits).toHaveLength(1);
  });
  it("stops retrying when the whole-call budget is spent", async () => {
    script = [() => ({ status: 500 })];
    const r = await call({ deadlineMs: 2000, backoffMs: 5000 });
    expect(r).toMatchObject({ state: "error", attempts: 1 });
  });
  it("a network failure is an error with a safe message", async () => {
    const r = await call({ baseUrl: "http://127.0.0.1:9" });
    expect(r).toMatchObject({ state: "error", reason: "Could not reach Gemini" });
  });
});

describe("model and base URL configuration", () => {
  it("GEMINI_MODEL overrides the default only when well formed", () => {
    expect(resolveModel(undefined)).toBe(GEMINI_MODEL);
    expect(resolveModel("")).toBe(GEMINI_MODEL);
    expect(resolveModel("gemini-x.1")).toBe("gemini-x.1");
    expect(resolveModel("../../evil?x=1")).toBe(GEMINI_MODEL);
  });
  it("the base URL override is ignored in production", () => {
    const env = process.env as Record<string, string | undefined>;
    const saved = { o: env.GEMINI_BASE_URL_OVERRIDE, n: env.NODE_ENV };
    try {
      env.GEMINI_BASE_URL_OVERRIDE = "http://127.0.0.1:1234/";
      env.NODE_ENV = "test";
      expect(resolveBaseUrl()).toBe("http://127.0.0.1:1234");
      env.NODE_ENV = "production";
      expect(resolveBaseUrl()).toBe("https://generativelanguage.googleapis.com");
    } finally {
      env.GEMINI_BASE_URL_OVERRIDE = saved.o;
      env.NODE_ENV = saved.n;
      if (saved.o === undefined) delete env.GEMINI_BASE_URL_OVERRIDE;
    }
  });
});
