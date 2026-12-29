// SSRF-safe fetcher. We fetch arbitrary user-supplied websites, so every hop is:
//   1. syntactically validated (scheme, port, no credentials, no internal names)
//   2. resolved by us, and EVERY returned address must be public
//   3. connected to using exactly the address we validated (DNS pinning)
//
// Why pinning matters (DNS rebinding): if we validated one lookup and then let
// the socket do its own lookup, an attacker's DNS could answer "public" the first
// time and "127.0.0.1" the second. Here the socket's `lookup` hook returns only
// the already-validated IP, so there is no second lookup to poison.
//
// Choice: node:http / node:https with the `lookup` option (documented on
// net.Socket.connect, passed through by http.request) instead of undici's
// Agent connect.lookup. Same mechanism, no extra dependency, and it is Node's
// own TLS: `servername` (SNI) and certificate checks default to the URL's
// hostname, not the IP, so TLS verification stays on the original hostname.
import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import zlib from "node:zlib";
import type { Readable } from "node:stream";
import { isBlockedIp, isIpLiteral } from "./ip";
import { FetchError, validateUrl } from "./validate-url";

export const USER_AGENT = "AuditDeskBot/1.0 (+https://audit-desk.example/bot)";
export const MAX_BODY_BYTES = 2 * 1024 * 1024;
export const MAX_REDIRECTS = 3;
const CONNECT_TIMEOUT_MS = 5_000;
const TOTAL_TIMEOUT_MS = 15_000;

export type ResolvedAddress = { address: string; family: number };

/**
 * Dependency injection points. Production code calls fetchSafe(url) and gets the
 * defaults. These exist so tests can use real local servers without a bypass flag:
 *  - resolve: tests supply fake DNS answers (e.g. a rebinding sequence).
 *  - connect: tests redirect the TCP connection (validated public IP + port 80/443)
 *    to a local test server. It runs AFTER validation, and only changes where the
 *    socket goes, so private-address checks are never skipped or weakened.
 * There is no environment variable or option on fetchSafe that turns validation off.
 */
export type FetchDeps = {
  resolve: (hostname: string) => Promise<ResolvedAddress[]>;
  connect?: (ip: string, port: number) => { address: string; port: number };
  /** Extra trusted CA for https (tests use a self-signed cert). Verification stays ON. */
  ca?: string | Buffer;
  connectTimeoutMs?: number;
  totalTimeoutMs?: number;
  maxBodyBytes?: number;
};

const defaultResolve: FetchDeps["resolve"] = async (hostname) =>
  dns.promises.lookup(hostname, { all: true, verbatim: true });

export type FetchResult = {
  finalUrl: string;
  status: number;
  contentType: string;
  body: string;
  redirects: string[];
  /** Every X-Robots-Tag header value of the FINAL response ([] = read, none sent). */
  xRobotsTag: string[];
};

export function fetchSafe(url: string): Promise<FetchResult> {
  return fetchSafeWith(url, { resolve: defaultResolve });
}

/** Exported for tests only (they pass deps). Application code uses fetchSafe. */
export async function fetchSafeWith(rawUrl: string, deps: FetchDeps): Promise<FetchResult> {
  const total = deps.totalTimeoutMs ?? TOTAL_TIMEOUT_MS;
  const deadline = Date.now() + total;
  const redirects: string[] = [];
  let current = validateUrl(rawUrl);

  for (let hop = 0; ; hop++) {
    const pinned = await resolveAndValidate(current, deps);
    const res = await requestOnce(current, pinned, deps, deadline - Date.now());

    if (res.redirectTo === undefined) {
      return { finalUrl: current.href, status: res.status, contentType: res.contentType, body: res.body, redirects, xRobotsTag: res.xRobotsTag };
    }
    if (hop >= MAX_REDIRECTS) {
      throw new FetchError("too_many_redirects", `more than ${MAX_REDIRECTS} redirects`);
    }
    let next: URL;
    try {
      // Re-run full URL validation on the redirect target (scheme, port, host...).
      next = validateUrl(new URL(res.redirectTo, current).href);
    } catch (e) {
      if (e instanceof FetchError) throw new FetchError("bad_redirect", `redirect rejected: ${e.message}`);
      throw new FetchError("bad_redirect", "redirect target is not a valid URL");
    }
    if (current.protocol === "https:" && next.protocol === "http:") {
      throw new FetchError("redirect_downgrade", "redirect from https to http refused");
    }
    redirects.push(next.href);
    current = next;
  }
}

async function resolveAndValidate(url: URL, deps: FetchDeps): Promise<ResolvedAddress> {
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  let addrs: ResolvedAddress[];
  if (isIpLiteral(host)) {
    addrs = [{ address: host, family: host.includes(":") ? 6 : 4 }];
  } else {
    try {
      addrs = await deps.resolve(host);
    } catch {
      throw new FetchError("dns_failure", `could not resolve ${host}`);
    }
  }
  if (addrs.length === 0) throw new FetchError("dns_failure", `no addresses for ${host}`);
  // Reject if ANY answer is non-public: a mixed answer is a rebinding/SSRF signal,
  // and refusing it means we never depend on which address the OS would pick.
  for (const a of addrs) {
    if (isBlockedIp(a.address)) {
      throw new FetchError("blocked_address", `${host} resolves to a non-public address`);
    }
  }
  return addrs[0];
}

type OnceResult = { status: number; contentType: string; body: string; xRobotsTag: string[]; redirectTo?: string };

function requestOnce(url: URL, pinned: ResolvedAddress, deps: FetchDeps, msLeft: number): Promise<OnceResult> {
  const maxBytes = deps.maxBodyBytes ?? MAX_BODY_BYTES;
  const isHttps = url.protocol === "https:";
  const urlPort = url.port ? Number(url.port) : isHttps ? 443 : 80;
  const target = deps.connect ? deps.connect(pinned.address, urlPort) : { address: pinned.address, port: urlPort };
  const hostname = url.hostname.replace(/^\[|\]$/g, "");

  return new Promise<OnceResult>((resolve, reject) => {
    if (msLeft <= 0) return reject(new FetchError("timeout", "total timeout exceeded"));
    let settled = false;
    const timers: NodeJS.Timeout[] = [];
    const finish = (err: Error | null, value?: OnceResult) => {
      if (settled) return;
      settled = true;
      timers.forEach(clearTimeout);
      if (err) {
        req.destroy();
        reject(err);
      } else resolve(value!);
    };

    timers.push(setTimeout(() => finish(new FetchError("timeout", "total timeout exceeded")), msLeft));

    const lib = isHttps ? https : http;
    const req = lib.request(
      {
        // `host`/`hostname` stay as the ORIGINAL name: Host header, TLS SNI and
        // certificate verification all use it. Only the TCP destination is pinned.
        hostname,
        port: target.port,
        path: url.pathname + url.search,
        method: "GET",
        ca: deps.ca,
        agent: false, // no connection reuse across hops: each hop is validated separately
        headers: {
          // Always the original authority, even if a test connector changed the TCP port.
          Host: url.host,
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml,text/plain,application/xml;q=0.9,*/*;q=0.1",
          "Accept-Encoding": "gzip, deflate, br",
        },
        lookup: (_h, options, cb) => {
          // Socket asks us to resolve; answer with the validated IP only.
          const family = pinned.family === 6 ? 6 : 4;
          if (options && (options as { all?: boolean }).all) {
            (cb as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, [{ address: target.address, family }]);
          } else {
            cb(null, target.address, family);
          }
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const location = res.headers.location;
        if ([301, 302, 303, 307, 308].includes(status) && location) {
          res.resume();
          return finish(null, { status, contentType: "", body: "", xRobotsTag: [], redirectTo: location });
        }
        // headersDistinct keeps repeated headers as separate entries (no ", " joining).
        const xRobotsTag = res.headersDistinct["x-robots-tag"] ?? [];
        const contentType = String(res.headers["content-type"] ?? "").toLowerCase();
        const mime = contentType.split(";")[0].trim();
        if (!(mime.startsWith("text/") || mime === "application/xhtml+xml" || mime === "application/xml")) {
          res.resume();
          return finish(new FetchError("bad_content_type", `content type "${mime || "none"}" not accepted`));
        }
        const declared = Number(res.headers["content-length"]);
        let stream: Readable = res;
        const enc = String(res.headers["content-encoding"] ?? "").toLowerCase();
        if (enc === "gzip" || enc === "x-gzip") stream = res.pipe(zlib.createGunzip());
        else if (enc === "deflate") stream = res.pipe(zlib.createInflate());
        else if (enc === "br") stream = res.pipe(zlib.createBrotliDecompress());
        else if (enc && enc !== "identity") {
          res.resume();
          return finish(new FetchError("bad_content_type", `content-encoding "${enc}" not supported`));
        }
        if (enc === "" && Number.isFinite(declared) && declared > maxBytes) {
          res.resume();
          return finish(new FetchError("too_large", "declared body exceeds limit"));
        }

        // The cap counts DECODED bytes, so a small gzip "bomb" is still stopped.
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on("data", (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) {
            res.destroy();
            stream.destroy();
            finish(new FetchError("too_large", `body exceeds ${maxBytes} bytes`));
            return;
          }
          chunks.push(c);
        });
        stream.on("end", () => {
          const charset = /charset=([\w-]+)/.exec(contentType)?.[1] ?? "utf-8";
          let text: string;
          try {
            text = new TextDecoder(charset).decode(Buffer.concat(chunks));
          } catch {
            text = new TextDecoder("utf-8").decode(Buffer.concat(chunks));
          }
          finish(null, { status, contentType, body: text, xRobotsTag });
        });
        stream.on("error", () => finish(new FetchError("network", "response stream error")));
        res.on("error", () => finish(new FetchError("network", "response error")));
      },
    );
    req.on("socket", (socket) => {
      if (socket.connecting) {
        const t = setTimeout(
          () => finish(new FetchError("timeout", "connect timeout")),
          deps.connectTimeoutMs ?? CONNECT_TIMEOUT_MS,
        );
        timers.push(t);
        socket.once("connect", () => clearTimeout(t));
      }
    });
    req.on("error", (e) => finish(e instanceof FetchError ? e : new FetchError("network", e.message)));
    req.end();
  });
}
