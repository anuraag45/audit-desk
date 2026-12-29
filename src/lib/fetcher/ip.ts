// IP classification. Hand-written (not BlockList) so IPv4-mapped IPv6 and the
// other "IPv6 that really means IPv4" forms are explicit and unit-testable.
// Rule: anything that is not clearly a public, globally routable address is blocked.

type V4Range = [base: string, prefix: number];

const V4_BLOCKED: V4Range[] = [
  ["0.0.0.0", 8], // "this network", includes unspecified 0.0.0.0
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // CGNAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, includes cloud metadata 169.254.169.254
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24], // old 6to4 relay
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, includes broadcast 255.255.255.255
];

export function parseIPv4(s: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((p) => p > 255)) return null;
  // Reject leading zeros ("010.0.0.1" is octal in some parsers): ambiguous, so not accepted.
  if (m.slice(1).some((p) => p.length > 1 && p.startsWith("0"))) return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function inV4Range(n: number, [base, prefix]: V4Range): boolean {
  const b = parseIPv4(base)!;
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return ((n & mask) >>> 0) === ((b & mask) >>> 0);
}

export function isBlockedIPv4(ip: string): boolean {
  const n = parseIPv4(ip);
  if (n === null) return true; // unparseable: fail closed
  return V4_BLOCKED.some((r) => inV4Range(n, r));
}

/** Parse IPv6 text into 8 16-bit groups, or null. Handles "::" and a trailing dotted IPv4. */
export function parseIPv6(input: string): number[] | null {
  let s = input;
  const zone = s.indexOf("%");
  if (zone !== -1) s = s.slice(0, zone);
  if (!/^[0-9a-fA-F:.]+$/.test(s)) return null;

  // Convert trailing dotted IPv4 into two hex groups.
  const lastColon = s.lastIndexOf(":");
  if (s.includes(".")) {
    const v4 = parseIPv4(s.slice(lastColon + 1));
    if (v4 === null) return null;
    s = `${s.slice(0, lastColon + 1)}${(v4 >>> 16).toString(16)}:${(v4 & 0xffff).toString(16)}`;
  }

  const halves = s.split("::");
  if (halves.length > 2) return null;
  const toGroups = (h: string) => (h === "" ? [] : h.split(":"));
  const head = toGroups(halves[0]);
  const tail = halves.length === 2 ? toGroups(halves[1]) : [];
  let groups: string[];
  if (halves.length === 2) {
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null;
    groups = [...head, ...Array<string>(missing).fill("0"), ...tail];
  } else {
    groups = head;
  }
  if (groups.length !== 8) return null;
  const out: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
    out.push(parseInt(g, 16));
  }
  return out;
}

function embeddedV4(g: number[]): string {
  return `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
}

export function isBlockedIPv6(ip: string): boolean {
  const g = parseIPv6(ip);
  if (!g) return true; // fail closed

  const firstFiveZero = g.slice(0, 5).every((x) => x === 0);
  // ::ffff:a.b.c.d (IPv4-mapped): judge by the IPv4 address inside.
  if (firstFiveZero && g[5] === 0xffff) return isBlockedIPv4(embeddedV4(g));
  // 64:ff9b::/96 (NAT64): judge by the embedded IPv4 address.
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
    return isBlockedIPv4(embeddedV4(g));
  }
  // Only global unicast 2000::/3 can be public. This one rule blocks ::, ::1,
  // ::/96 IPv4-compatible, fc00::/7 (incl. fd00:ec2::254), fe80::/10, fec0::/10, ff00::/8.
  if ((g[0] & 0xe000) !== 0x2000) return true;
  // Carve-outs inside 2000::/3.
  if (g[0] === 0x2001 && g[1] < 0x200) return true; // 2001::/23 protocol assignments, Teredo
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  if (g[0] === 0x2002) return true; // 6to4 (embeds an IPv4 we would not control)
  return false;
}

export function isBlockedIp(ip: string): boolean {
  const bare = ip.startsWith("[") && ip.endsWith("]") ? ip.slice(1, -1) : ip;
  if (bare.includes(":")) return isBlockedIPv6(bare);
  return isBlockedIPv4(bare);
}

export function isIpLiteral(host: string): boolean {
  const bare = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  return bare.includes(":") ? parseIPv6(bare) !== null : parseIPv4(bare) !== null;
}
