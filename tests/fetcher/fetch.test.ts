import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import type { TLSSocket } from "node:tls";
import type { AddressInfo } from "node:net";
import { fetchSafeWith, USER_AGENT, type FetchDeps } from "@/lib/fetcher/fetch";
import { FetchError } from "@/lib/fetcher/validate-url";

// Real HTTP server on loopback. The fetcher never connects to loopback on its own
// (validation rejects it); the injected test-only `connect` hook maps a VALIDATED
// public IP to this server's port. Validation code is exercised unmodified.
const PUBLIC_IP = "93.184.216.34";
let server: http.Server;
let port: number;
let tlsServer: https.Server;
let tlsPort: number;
let tlsHandler: http.RequestListener;
let sni: (string | false)[];
const fixtures = path.join(import.meta.dirname, "fixtures");
const CA = fs.readFileSync(path.join(fixtures, "cert.pem"));
let handler: http.RequestListener;
let seen: { host?: string; ua?: string; path?: string }[];
let dialed: string[];
let resolveCalls: string[];

function deps(extra: Partial<FetchDeps> = {}, answers?: () => { address: string; family: number }[]): FetchDeps {
  return {
    resolve: async (h) => {
      resolveCalls.push(h);
      return answers ? answers() : [{ address: PUBLIC_IP, family: 4 }];
    },
    connect: (ip, p) => {
      dialed.push(ip);
      return { address: "127.0.0.1", port: p === 443 ? tlsPort : port };
    },
    ca: CA,
    ...extra,
  };
}
const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof FetchError ? e.code : `other:${String(e)}`;
  }
  return "no error";
};

beforeAll(async () => {
  server = http.createServer((req, res) => {
    seen.push({ host: req.headers.host, ua: req.headers["user-agent"], path: req.url });
    handler(req, res);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
  // Self-signed cert for CN/SAN example.test, made with keytool (fixtures/t.p12).
  tlsServer = https.createServer({ pfx: fs.readFileSync(path.join(fixtures, "t.p12")), passphrase: "testpass" }, (q, r) => tlsHandler(q, r));
  tlsServer.on("secureConnection", (s: TLSSocket) => sni.push(s.servername ?? false));
  tlsServer.on("tlsClientError", () => undefined);
  await new Promise<void>((r) => tlsServer.listen(0, "127.0.0.1", r));
  tlsPort = (tlsServer.address() as AddressInfo).port;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
  tlsServer.closeAllConnections();
  tlsServer.close();
});
beforeEach(() => {
  seen = [];
  dialed = [];
  resolveCalls = [];
  sni = [];
  tlsHandler = (_q, res) => {
    res.setHeader("content-type", "text/html");
    res.end("<p>secure</p>");
  };
  handler = (_q, res) => {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end("<html>hello</html>");
  };
});

describe("fetchSafeWith happy path", () => {
  it("fetches text, sends UA and original Host, connects to the validated IP", async () => {
    const r = await fetchSafeWith("http://example.test/page?x=1", deps());
    expect(r.status).toBe(200);
    expect(r.body).toBe("<html>hello</html>");
    expect(seen[0]).toEqual({ host: "example.test", ua: USER_AGENT, path: "/page?x=1" });
    expect(dialed).toEqual([PUBLIC_IP]);
  });

  it("decodes gzip", async () => {
    handler = (_q, res) => {
      res.setHeader("content-type", "text/html");
      res.setHeader("content-encoding", "gzip");
      res.end(zlib.gzipSync("<p>zipped</p>"));
    };
    expect((await fetchSafeWith("http://example.test/", deps())).body).toBe("<p>zipped</p>");
  });

  it("returns every X-Robots-Tag header of the final response, [] when none was sent", async () => {
    handler = (_q, res) => {
      res.setHeader("content-type", "text/html");
      res.setHeader("x-robots-tag", ["noindex", "googlebot: nofollow"]);
      res.end("<p>x</p>");
    };
    expect((await fetchSafeWith("http://example.test/", deps())).xRobotsTag).toEqual(["noindex", "googlebot: nofollow"]);
    handler = (_q, res) => {
      res.setHeader("content-type", "text/html");
      res.end("<p>x</p>");
    };
    expect((await fetchSafeWith("http://example.test/", deps())).xRobotsTag).toEqual([]);
  });

  it("reports the X-Robots-Tag of the page it ended on, not of a redirect hop", async () => {
    handler = (q, res) => {
      res.setHeader("x-robots-tag", q.url === "/start" ? "noindex" : "all");
      if (q.url === "/start") {
        res.statusCode = 302;
        res.setHeader("location", "/end");
        return res.end();
      }
      res.setHeader("content-type", "text/html");
      res.end("<p>end</p>");
    };
    expect((await fetchSafeWith("http://example.test/start", deps())).xRobotsTag).toEqual(["all"]);
  });

  it("rejects non-text content types", async () => {
    handler = (_q, res) => {
      res.setHeader("content-type", "application/octet-stream");
      res.end("xx");
    };
    expect(await code(fetchSafeWith("http://example.test/", deps()))).toBe("bad_content_type");
  });
});

describe("address validation", () => {
  const privateAnswers = [
    "127.0.0.1", "10.0.0.5", "169.254.169.254", "192.168.0.1", "100.64.1.1", "::1", "fd00:ec2::254",
    "::ffff:127.0.0.1", "::ffff:169.254.169.254", "0.0.0.0", "224.0.0.1",
  ];
  it.each(privateAnswers)("refuses a hostname that resolves to %s and never connects", async (ip) => {
    const c = await code(
      fetchSafeWith("http://evil.test/", deps({}, () => [{ address: ip, family: ip.includes(":") ? 6 : 4 }])),
    );
    expect(c).toBe("blocked_address");
    expect(dialed).toEqual([]);
    expect(seen).toEqual([]);
  });

  it("refuses a mixed public+private answer", async () => {
    const c = await code(
      fetchSafeWith("http://evil.test/", deps({}, () => [
        { address: PUBLIC_IP, family: 4 },
        { address: "127.0.0.1", family: 4 },
      ])),
    );
    expect(c).toBe("blocked_address");
    expect(seen).toEqual([]);
  });

  it("rejects bad URLs before any DNS or network work", async () => {
    for (const u of ["ftp://a.test/", "http://a.test:8080/", "http://u:p@a.test/", "http://0x7f.1/", "http://metadata.google.internal/"]) {
      expect(await code(fetchSafeWith(u, deps()))).toBe("invalid_url");
    }
    expect(resolveCalls).toEqual([]);
    expect(dialed).toEqual([]);
  });
});

describe("DNS rebinding", () => {
  it("resolves once per hop and connects to the validated IP even if DNS later flips to private", async () => {
    let n = 0;
    const answers = () => (n++ === 0 ? [{ address: PUBLIC_IP, family: 4 }] : [{ address: "127.0.0.1", family: 4 }]);
    const r = await fetchSafeWith("http://rebind.test/", deps({}, answers));
    expect(r.status).toBe(200);
    expect(resolveCalls).toEqual(["rebind.test"]); // no second lookup to poison
    expect(dialed).toEqual([PUBLIC_IP]);
  });

  it("the socket's own lookup is pinned: the hostname is never resolved by the OS", async () => {
    // .invalid never resolves in real DNS. Success proves the pinned lookup was used.
    const r = await fetchSafeWith("http://never-resolves.invalid/", deps());
    expect(r.status).toBe(200);
  });

  it("re-resolves and re-validates on a redirect to a host that now resolves privately", async () => {
    handler = (_q, res) => {
      res.statusCode = 302;
      res.setHeader("location", "http://second.test/");
      res.end();
    };
    const c = await code(
      fetchSafeWith("http://first.test/", deps({}, () => (resolveCalls.length === 1 ? [{ address: PUBLIC_IP, family: 4 }] : [{ address: "10.0.0.1", family: 4 }]))),
    );
    expect(c).toBe("blocked_address");
    expect(resolveCalls).toEqual(["first.test", "second.test"]);
    expect(dialed).toEqual([PUBLIC_IP]);
  });
});

describe("redirects", () => {
  const redirectTo = (loc: string) => {
    handler = (_q, res) => {
      res.statusCode = 302;
      res.setHeader("location", loc);
      res.end();
    };
  };
  it.each([
    "http://127.0.0.1/", "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "http://localhost/",
    "http://0x7f.1/", "http://example.test:8080/", "ftp://example.test/", "file:///etc/passwd",
    "http://user:pw@example.test/",
  ])("rejects redirect to %s", async (loc) => {
    redirectTo(loc);
    expect(await code(fetchSafeWith("http://example.test/", deps()))).toBe("bad_redirect");
    expect(seen).toHaveLength(1); // only the first hop was ever requested
  });

  it("follows a valid relative redirect", async () => {
    handler = (q, res) => {
      if (q.url === "/start") {
        res.statusCode = 301;
        res.setHeader("location", "/end");
        res.end();
      } else {
        res.setHeader("content-type", "text/plain");
        res.end("done");
      }
    };
    const r = await fetchSafeWith("http://example.test/start", deps());
    expect(r.body).toBe("done");
    expect(r.finalUrl).toBe("http://example.test/end");
  });

  it("allows exactly 3 redirects and rejects a 4th", async () => {
    let hits = 0;
    const chain = (max: number) => {
      hits = 0;
      handler = (_q, res) => {
        if (hits++ < max) {
          res.statusCode = 302;
          res.setHeader("location", `/r${hits}`);
          res.end();
        } else {
          res.setHeader("content-type", "text/plain");
          res.end("ok");
        }
      };
    };
    chain(3);
    expect((await fetchSafeWith("http://example.test/", deps())).body).toBe("ok");
    chain(4);
    expect(await code(fetchSafeWith("http://example.test/", deps()))).toBe("too_many_redirects");
  });

  it("refuses an https to http downgrade", async () => {
    tlsHandler = (_q, res) => {
      res.statusCode = 302;
      res.setHeader("location", "http://example.test/");
      res.end();
    };
    expect(await code(fetchSafeWith("https://example.test/", deps()))).toBe("redirect_downgrade");
    expect(seen).toEqual([]); // the plain-http hop was never requested
  });

  it("follows an http to https upgrade", async () => {
    redirectTo("https://example.test/secure");
    const r = await fetchSafeWith("http://example.test/", deps());
    expect(r.body).toBe("<p>secure</p>");
    expect(r.finalUrl).toBe("https://example.test/secure");
  });
});

describe("TLS stays on the original hostname", () => {
  it("sends SNI = hostname (not the IP) and verifies the cert for that hostname", async () => {
    const r = await fetchSafeWith("https://example.test/", deps());
    expect(r.body).toBe("<p>secure</p>");
    expect(sni).toEqual(["example.test"]);
    expect(dialed).toEqual([PUBLIC_IP]);
  });

  it("fails certificate verification when the hostname does not match the cert", async () => {
    // Same server, same pinned IP, but the cert is for example.test, not other.test.
    expect(await code(fetchSafeWith("https://other.test/", deps()))).toBe("network");
  });

  it("does not trust the self-signed cert without the injected CA", async () => {
    expect(await code(fetchSafeWith("https://example.test/", deps({ ca: undefined })))).toBe("network");
  });
});

describe("limits", () => {
  it("aborts an oversize body while streaming", async () => {
    let sent = 0;
    handler = (_q, res) => {
      res.setHeader("content-type", "text/html");
      const iv = setInterval(() => {
        if (res.destroyed) return clearInterval(iv);
        sent += 64 * 1024;
        res.write(Buffer.alloc(64 * 1024, "a"));
      }, 1);
      res.on("close", () => clearInterval(iv));
    };
    const c = await code(fetchSafeWith("http://example.test/", deps({ maxBodyBytes: 256 * 1024 })));
    expect(c).toBe("too_large");
    expect(sent).toBeLessThan(2 * 1024 * 1024); // server was cut off, not drained to the end
  });

  it("applies the cap to DECODED bytes (gzip bomb)", async () => {
    const big = zlib.gzipSync(Buffer.alloc(5 * 1024 * 1024, "a"));
    expect(big.length).toBeLessThan(100 * 1024); // small on the wire
    handler = (_q, res) => {
      res.setHeader("content-type", "text/html");
      res.setHeader("content-encoding", "gzip");
      res.end(big);
    };
    expect(await code(fetchSafeWith("http://example.test/", deps()))).toBe("too_large"); // default 2 MB cap
  });

  it("rejects a declared Content-Length over the cap without reading it", async () => {
    handler = (_q, res) => {
      res.setHeader("content-type", "text/html");
      res.setHeader("content-length", String(10 * 1024 * 1024));
      res.flushHeaders();
    };
    expect(await code(fetchSafeWith("http://example.test/", deps()))).toBe("too_large");
  });

  it("times out a server that never answers", async () => {
    handler = () => {
      /* never respond */
    };
    const t0 = Date.now();
    const c = await code(fetchSafeWith("http://example.test/", deps({ totalTimeoutMs: 400 })));
    expect(c).toBe("timeout");
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it("times out a server that drips bytes forever (total timeout)", async () => {
    handler = (_q, res) => {
      res.setHeader("content-type", "text/html");
      const iv = setInterval(() => res.write("a"), 50);
      res.on("close", () => clearInterval(iv));
    };
    expect(await code(fetchSafeWith("http://example.test/", deps({ totalTimeoutMs: 500 })))).toBe("timeout");
  });
});
