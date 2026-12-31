import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { objectIdSchema } from "@/lib/schemas";
import type { Fail } from "@/lib/services/outreach";

/** Session first, then the same-origin check for anything that changes data. Returns a response to send, or the session. */
export async function authorise(req: Request, mutating: boolean) {
  const { session, denied } = await requireSession();
  if (denied) return { denied, session: null } as const;
  if (mutating) {
    const forbidden = requireSameOrigin(req);
    if (forbidden) return { denied: forbidden, session: null } as const;
  }
  return { denied: null, session } as const;
}

export async function idParam(params: Promise<{ id: string }>) {
  const id = objectIdSchema.safeParse((await params).id);
  return id.success ? id.data : null;
}

export const invalidId = () => NextResponse.json({ error: "Invalid id" }, { status: 400 });
export const invalidInput = (issues: { message: string }[]) => NextResponse.json({ error: "Invalid input", issues: issues.map((i) => i.message) }, { status: 400 });

/** JSON error body for a service failure. Provider error text never reaches here. */
export function failResponse(f: Fail) {
  return NextResponse.json(
    { error: f.error, ...(f.code ? { code: f.code } : {}), ...(f.reasons ? { reasons: f.reasons } : {}), ...(f.fallbackAvailable ? { fallbackAvailable: true } : {}), ...(f.lastContactedAt ? { lastContactedAt: f.lastContactedAt } : {}) },
    { status: f.status, headers: f.retryAfterSec ? { "Retry-After": String(f.retryAfterSec) } : undefined },
  );
}

/** Origin of this app for building the report link: the Origin header of a same-origin request, else the request URL. */
export const originOf = (req: Request) => req.headers.get("origin") ?? new URL(req.url).origin;
