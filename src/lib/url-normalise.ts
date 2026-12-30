// Canonical form of a website URL for duplicate detection. Pure: no DNS, no fetching.
//   - scheme becomes https (http://x and https://x are the same site for this purpose)
//   - host lowercased, one leading "www." and a trailing dot removed, default ports dropped
//   - fragment dropped, trailing slashes removed from the path (root stays "/")
//   - tracking parameters removed, remaining parameters sorted
// Other subdomains and different paths stay distinct. Returns null for anything that is not http(s).

const TRACKING = new Set(["gclid", "fbclid", "msclkid", "mc_cid", "mc_eid", "_ga", "igshid", "yclid"]);
const isTracking = (name: string) => name.startsWith("utm_") || TRACKING.has(name);

export function normaliseUrl(input: string): string | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;

  let host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("www.")) host = host.slice(4);
  if (!host) return null;
  // URL already drops a default port for its own scheme; the other scheme's default is also dropped
  // because the scheme itself is normalised away.
  const port = u.port && u.port !== "80" && u.port !== "443" ? `:${u.port}` : "";

  const path = u.pathname.replace(/\/+$/, "") || "/";

  const params = [...u.searchParams.entries()].filter(([k]) => !isTracking(k.toLowerCase()));
  params.sort(([a, av], [b, bv]) => (a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0));
  const query = params.length ? `?${new URLSearchParams(params).toString()}` : "";

  return `https://${host}${port}${path}${query}`;
}
