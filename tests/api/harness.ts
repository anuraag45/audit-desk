// Shared test setup for API tests. Everything here is a REAL local server or a thin wrapper
// that points production code at it. No check results are faked.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import path from "node:path";

const fx = (name: string) => readFileSync(path.join(__dirname, "..", "checks", "fixtures", name), "utf8");
export const fixture = fx;

// Shared mutable state read lazily by the vi.mock wrappers in the test files.
export const state = ({
  sitePort: 0,
  psiEndpoint: "",
  token: undefined as string | undefined,
});

export type Routes = Record<string, { status?: number; type?: string; body: string; headers?: Record<string, string | string[]> }>;

export async function listen(handler: http.RequestListener) {
  const server = http.createServer(handler);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { server, port: (server.address() as AddressInfo).port, close: () => new Promise<void>((r) => server.close(() => r())) };
}

export function siteHandler(routes: Routes): http.RequestListener {
  return (req, res) => {
    const r = routes[req.url ?? "/"];
    if (!r) {
      res.writeHead(404, { "content-type": "text/plain" });
      return res.end("not found");
    }
    res.writeHead(r.status ?? 200, { "content-type": r.type ?? "text/html; charset=utf-8", ...r.headers });
    res.end(r.body);
  };
}

export const goodSite = (): Routes => ({
  "/": { body: fx("good-dental.html") },
  "/robots.txt": { type: "text/plain", body: fx("robots-ok.txt") },
  "/sitemap.xml": { type: "application/xml", body: fx("sitemap.xml") },
});

export const authedAs = (token: string | undefined) => {
  state.token = token;
};
