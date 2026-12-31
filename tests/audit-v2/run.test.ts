import { describe, expect, it } from "vitest";
import { FetchError, type FetchResult } from "@/lib/fetcher";
import { runExtendedChecks, type FetchFn } from "@/lib/audit-v2/run";
import { richCheckSchema, MAX_EXTENDED, MAX_EVIDENCE } from "@/lib/audit-v2/types";
import { byId, fx, NOW, statuses } from "./helpers";

const res = (body: string, finalUrl: string, status = 200): FetchResult => ({ finalUrl, status, contentType: "text/html", body, redirects: [], xRobotsTag: [] });
const urls: string[] = [];
const site = (page: string, over: Record<string, FetchResult | FetchError> = {}): FetchFn => async (u) => {
  urls.push(u);
  const o = over[u];
  if (o instanceof Error) throw o;
  if (o) return o;
  if (u.startsWith("http://")) return res(page, u.replace("http://", "https://"));
  return res(page, u);
};

describe("runExtendedChecks", () => {
  it("good page over https: two requests only, every result valid, config checks pass", async () => {
    urls.length = 0;
    const r = await runExtendedChecks({ url: "https://www.brightsmile.example/", fetchFn: site(fx("good-page.html")), now: NOW });
    expect(urls).toEqual(["https://www.brightsmile.example/", "http://www.brightsmile.example/"]);
    expect(r.requests).toBe(2);
    for (const c of r.checks) expect(richCheckSchema.safeParse(c).success, c.id).toBe(true);
    const s = statuses(r.checks);
    expect(s).toMatchObject({ "config.https": "pass", "config.http_redirect": "pass", "config.tls": "pass", "config.mixed_content": "pass", "seo.h1": "pass" });
    // TLS honesty: expiry is never claimed.
    expect(s["config.tls_expiry"]).toBe("unknown");
    expect(byId(r.checks, "config.tls").evidence).toMatch(/Expiry date: unknown/);
    // Performance block without stored PSI is unknown, never pass or fail.
    for (const id of ["perf.cls", "perf.fcp", "perf.tbt", "perf.speed_index", "perf.field", "a11y.lighthouse", "a11y.contrast", "mobile.tap_targets"]) expect(s[id], id).toBe("unknown");
    expect(r.checks.length).toBeLessThanOrEqual(MAX_EXTENDED);
    expect(r.checks.every((c) => c.evidence.length <= MAX_EVIDENCE && c.measuredAt === NOW.toISOString())).toBe(true);
  });

  it("http that does not redirect fails the redirect check; http-only page fails https", async () => {
    const plain = (u: string): FetchResult => res(fx("good-page.html"), u);
    const r = await runExtendedChecks({ url: "https://a.example/", fetchFn: async (u) => plain(u), now: NOW });
    expect(byId(r.checks, "config.http_redirect")).toMatchObject({ status: "fail", severity: "medium" });
    const r2 = await runExtendedChecks({ url: "http://a.example/", fetchFn: async (u) => plain(u), now: NOW });
    expect(r2.requests).toBe(1);
    expect(byId(r2.checks, "config.https")).toMatchObject({ status: "fail", severity: "high" });
    expect(byId(r2.checks, "config.http_redirect").status).toBe("not_applicable");
    expect(byId(r2.checks, "config.tls").status).toBe("unknown");
  });

  it("TLS failure is a fail only for a certificate-like error; timeouts and DNS stay unknown", async () => {
    const f = (e: FetchError) => runExtendedChecks({ url: "https://a.example/", fetchFn: async () => { throw e; }, now: NOW });
    const bad = await f(new FetchError("network", "certificate has expired"));
    expect(byId(bad.checks, "config.tls")).toMatchObject({ status: "fail", severity: "critical" });
    expect(bad.fetchedOk).toBe(false);
    for (const e of [new FetchError("timeout", "total timeout exceeded"), new FetchError("dns_failure", "could not resolve a.example"), new FetchError("network", "socket hang up")]) {
      const r = await f(e);
      expect(byId(r.checks, "config.tls").status, e.message).toBe("unknown");
      expect(byId(r.checks, "config.https").status).toBe("unknown");
    }
  });

  it("homepage fetch failure: all HTML checks unknown with the reason, nothing fails except none", async () => {
    const r = await runExtendedChecks({ url: "https://a.example/", fetchFn: async () => { throw new FetchError("timeout", "total timeout exceeded"); }, now: NOW });
    expect(r.fetchedOk).toBe(false);
    for (const c of r.checks) expect(["unknown", "not_applicable"], c.id).toContain(c.status);
    expect(byId(r.checks, "seo.h1").evidence).toMatch(/timeout/);
  });

  it("HTTP 503 and 404 home pages are unknown, not fail", async () => {
    for (const status of [503, 404, 403]) {
      const r = await runExtendedChecks({ url: "https://a.example/", fetchFn: async (u) => res("down", u, status), now: NOW });
      expect(byId(r.checks, "seo.h1").status).toBe("unknown");
      expect(byId(r.checks, "a11y.lang").status).toBe("unknown");
    }
  });

  it("script shell: no failures from missing content", async () => {
    const r = await runExtendedChecks({ url: "https://a.example/", fetchFn: site(fx("js-shell.html")), now: NOW });
    const htmlBased = r.checks.filter((c) => c.source === "html");
    expect(htmlBased.filter((c) => c.status === "fail")).toEqual([]);
  });

  it("an unreachable http:// form is unknown (does not prove a missing redirect)", async () => {
    const fetchFn: FetchFn = async (u) => {
      if (u.startsWith("http://")) throw new FetchError("network", "connect ECONNREFUSED");
      return res(fx("good-page.html"), u);
    };
    const r = await runExtendedChecks({ url: "https://a.example/", fetchFn, now: NOW });
    expect(byId(r.checks, "config.http_redirect").status).toBe("unknown");
  });

  it("no critical severity and no severity on unknown, across all fixtures", async () => {
    for (const f of ["good-page.html", "bad-page.html", "js-shell.html", "static-minimal.html", "mixed-images-only.html", "no-h1.html"]) {
      const r = await runExtendedChecks({ url: "https://a.example/", fetchFn: site(fx(f)), now: NOW });
      for (const c of r.checks) {
        expect(richCheckSchema.safeParse(c).success, `${f} ${c.id}`).toBe(true);
        if (c.status === "unknown" || c.status === "not_applicable") expect(c.severity).toBeUndefined();
        if (c.severity === "critical") expect(c.id).toBe("config.tls");
      }
    }
  });

  it("ids are unique and none duplicates a legacy check id", async () => {
    const r = await runExtendedChecks({ url: "https://a.example/", fetchFn: site(fx("good-page.html")), now: NOW });
    const ids = r.checks.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const legacy of ["meta", "crawl", "schema", "speed", "contact"]) expect(ids).not.toContain(legacy);
  });
});
