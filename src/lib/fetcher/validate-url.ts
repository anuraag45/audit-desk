import { z } from "zod";
import { isBlockedIp, isIpLiteral } from "./ip";

export class FetchError extends Error {
  constructor(
    public code:
      | "invalid_url"
      | "blocked_address"
      | "dns_failure"
      | "too_many_redirects"
      | "redirect_downgrade"
      | "bad_redirect"
      | "timeout"
      | "too_large"
      | "bad_content_type"
      | "network",
    message: string,
  ) {
    super(message);
    this.name = "FetchError";
  }
}

const ALLOWED_PORTS = new Set([80, 443]);

// Names that mean "internal" regardless of what DNS says.
function isBlockedHostname(host: string): boolean {
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "metadata.google.internal" ||
    host.endsWith(".internal")
  );
}

export const urlSchema = z
  .string()
  .max(2048)
  .transform((raw, ctx) => {
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      ctx.addIssue({ code: "custom", message: "not a valid URL" });
      return z.NEVER;
    }
    // The WHATWG parser has already turned 0x7f.1, 2130706433, 0177.0.0.1 into
    // 127.0.0.1, so the IP check below sees the real address.
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      ctx.addIssue({ code: "custom", message: "only http and https are allowed" });
    }
    if (u.username || u.password) {
      ctx.addIssue({ code: "custom", message: "credentials in URL are not allowed" });
    }
    const port = u.port === "" ? (u.protocol === "https:" ? 443 : 80) : Number(u.port);
    if (!ALLOWED_PORTS.has(port)) {
      ctx.addIssue({ code: "custom", message: "only ports 80 and 443 are allowed" });
    }
    const host = u.hostname.replace(/\.$/, "").toLowerCase();
    if (host === "" || isBlockedHostname(host)) {
      ctx.addIssue({ code: "custom", message: "host is not allowed" });
    }
    if (isIpLiteral(host) && isBlockedIp(host)) {
      ctx.addIssue({ code: "custom", message: "address is not allowed" });
    }
    return u;
  });

/** Syntactic validation only. DNS results are validated separately in the fetcher. */
export function validateUrl(raw: string): URL {
  const r = urlSchema.safeParse(raw);
  if (!r.success) {
    throw new FetchError("invalid_url", r.error.issues.map((i) => i.message).join("; "));
  }
  return r.data;
}
