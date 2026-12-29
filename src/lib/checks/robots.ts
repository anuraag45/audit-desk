// robots.txt parsing and matching, written from RFC 9309 (Robots Exclusion Protocol,
// https://www.rfc-editor.org/rfc/rfc9309.txt, read 2026-12-29). Section numbers below are from it.
// Pure functions: text in, answers out.

export type Rule = { allow: boolean; pattern: string };
export type Group = { agents: string[]; rules: Rule[] };
export type ParsedRobots = { groups: Group[]; sitemaps: string[] };

// RFC 9309 2.5: a parser must handle at least 500 KiB. We cut at exactly that.
const MAX_BYTES = 500 * 1024;

export function parseRobots(text: string): ParsedRobots {
  const clipped = Buffer.byteLength(text) > MAX_BYTES ? Buffer.from(text).subarray(0, MAX_BYTES).toString() : text;
  const groups: Group[] = [];
  const sitemaps: string[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;

  for (const raw of clipped.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*$/, "").trim(); // 2.2.3: '#' starts a comment
    const colon = line.indexOf(":");
    if (colon < 0) continue; // blank or unparseable line: skip it (2.3.1.5: use the parseable rules)
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (key === "user-agent") {
      // 2.1: a group is one or more user-agent lines followed by rules. A user-agent line that
      // follows a rule starts a NEW group; consecutive user-agent lines share one group.
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if (key === "allow" || key === "disallow") {
      lastWasAgent = false;
      // 2.2.2: rules before the first user-agent line are ignored.
      // An empty value ("Disallow:") matches nothing, i.e. it allows everything.
      if (current && value !== "") current.rules.push({ allow: key === "allow", pattern: value });
    } else if (key === "sitemap") {
      // 2.2.4: other records (like Sitemap) must NOT end a group, so lastWasAgent is untouched.
      if (value) sitemaps.push(value);
    }
    // Any other key (Crawl-delay, Host...) is ignored and does not end the group either.
  }
  return { groups, sitemaps };
}

// 2.2.2: octets outside ASCII must be percent-encoded, and %XX of unreserved characters are
// decoded, before comparing. Other escapes are kept but upper-cased so %2f equals %2F.
function normalize(s: string): string {
  const enc = s.replace(/[^\x00-\x7F]/g, (ch) => encodeURIComponent(ch));
  return enc.replace(/%([0-9a-fA-F]{2})/g, (m, hex: string) => {
    const ch = String.fromCharCode(parseInt(hex, 16));
    return /[A-Za-z0-9\-._~]/.test(ch) ? ch : `%${hex.toUpperCase()}`;
  });
}

// 2.2.3: '*' = zero or more of any character, '$' at the end = end of path. Matching starts at the
// first octet of the path and is case sensitive.
function matches(pattern: string, path: string): boolean {
  const p = normalize(pattern);
  const anchored = p.endsWith("$");
  const body = anchored ? p.slice(0, -1) : p;
  const re = body
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${re}${anchored ? "$" : ""}`).test(normalize(path));
}

/**
 * Is `path` allowed for the crawler whose product token is `token`?
 * 2.2.1: match groups by token, case-insensitively; if several groups match they are merged;
 * if none matches use the "*" groups; if there is no "*" group either, nothing is restricted.
 */
export function isAllowed(robots: ParsedRobots, token: string, path: string): boolean {
  const t = token.toLowerCase();
  let groups = robots.groups.filter((g) => g.agents.includes(t));
  if (groups.length === 0) groups = robots.groups.filter((g) => g.agents.includes("*"));
  const rules = groups.flatMap((g) => g.rules);

  // 2.2.2: the most specific (longest) matching rule wins; on a tie, allow wins; no match = allowed.
  let best: { len: number; allow: boolean } | null = null;
  for (const r of rules) {
    if (!matches(r.pattern, path)) continue;
    const len = normalize(r.pattern).length;
    if (!best || len > best.len || (len === best.len && r.allow && !best.allow)) {
      best = { len, allow: r.allow };
    }
  }
  return best ? best.allow : true;
}
