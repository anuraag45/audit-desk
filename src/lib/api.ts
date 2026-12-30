import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";

// Used at the top of every protected handler (the proxy is not a security boundary).
export async function requireSession() {
  const session = await getSession();
  if (!session) return { session: null, denied: NextResponse.json({ error: "Not signed in" }, { status: 401 }) } as const;
  return { session, denied: null } as const;
}

// The client address is the LAST x-forwarded-for entry: the one our own proxy appended. Earlier
// entries are whatever the client sent, so a rotating fake value would defeat per-IP limits.
// ASSUMPTION (deployment): exactly one trusted proxy/platform sits in front of the app and appends
// the connecting address. With more proxy hops this is the nearest proxy, which only makes the bucket
// broader (safe). Without the header (local dev) all requests share the "unknown" bucket.
export const clientIp = (req: Request) => req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";

export const tooMany = (retryAfterSec: number) =>
  NextResponse.json(
    { error: "Too many requests. Try again later." },
    { status: 429, headers: { "Retry-After": String(retryAfterSec) } },
  );

// CSRF defence for mutating private routes, on top of the SameSite=Lax cookie. Browsers send Origin on
// cross-origin POSTs; we require it to match our own host. Without Origin we accept only a browser's
// own "same-origin" fetch metadata. Anything else is refused. Returns a 403 response or null.
export function requireSameOrigin(req: Request) {
  const forbidden = () => NextResponse.json({ error: "Cross-origin request refused" }, { status: 403 });
  const origin = req.headers.get("origin");
  if (origin) {
    try {
      const host = req.headers.get("host") ?? new URL(req.url).host;
      return new URL(origin).host === host ? null : forbidden();
    } catch {
      return forbidden();
    }
  }
  return req.headers.get("sec-fetch-site") === "same-origin" ? null : forbidden();
}
