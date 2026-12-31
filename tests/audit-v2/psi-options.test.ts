import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listen } from "../api/harness";
import { fetchPsi } from "@/lib/psi";

let srv: Awaited<ReturnType<typeof listen>>;
const urls: URL[] = [];
beforeAll(async () => {
  srv = await listen((q, s) => {
    urls.push(new URL(q.url ?? "/", "http://x"));
    s.writeHead(200, { "content-type": "application/json" });
    s.end("{}");
  });
});
afterAll(() => srv.close());
const ep = () => `http://127.0.0.1:${srv.port}/run`;

describe("fetchPsi options (additive)", () => {
  it("default request is unchanged: mobile, no category parameter", async () => {
    urls.length = 0;
    await fetchPsi("https://a.example/", { endpoint: ep() });
    expect([...urls[0].searchParams.entries()]).toEqual([["url", "https://a.example/"], ["strategy", "mobile"]]);
  });
  it("strategy and repeated category parameters when asked", async () => {
    urls.length = 0;
    await fetchPsi("https://a.example/", { endpoint: ep(), strategy: "desktop", categories: ["performance", "accessibility"] });
    expect(urls[0].searchParams.get("strategy")).toBe("desktop");
    expect(urls[0].searchParams.getAll("category")).toEqual(["performance", "accessibility"]);
  });
});
