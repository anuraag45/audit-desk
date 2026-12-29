import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";

// Used at the top of every protected handler (the proxy is not a security boundary).
export async function requireSession() {
  const session = await getSession();
  if (!session) return { session: null, denied: NextResponse.json({ error: "Not signed in" }, { status: 401 }) } as const;
  return { session, denied: null } as const;
}

// Behind a proxy the client address is the first x-forwarded-for entry.
export const clientIp = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";

export const tooMany = (retryAfterSec: number) =>
  NextResponse.json(
    { error: "Too many requests. Try again later." },
    { status: 429, headers: { "Retry-After": String(retryAfterSec) } },
  );
