import { NextResponse } from "next/server";
import { authenticate, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { loginSchema } from "@/lib/schemas";

const GENERIC = { error: "Invalid email or password" }; // same text for every failure

export async function POST(req: Request) {
  const body = loginSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json(GENERIC, { status: 400 });

  await connectDb();
  // Two buckets: per IP (stops one machine guessing many accounts) and per email
  // (stops many IPs guessing one account). 10 tries / 15 min each.
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const [byIp, byEmail] = await Promise.all([
    rateLimit(`login:ip:${ip}`, 10, 900),
    rateLimit(`login:email:${body.data.email.toLowerCase()}`, 10, 900),
  ]);
  if (!byIp.allowed || !byEmail.allowed) {
    const retry = Math.max(byIp.retryAfterSec, byEmail.retryAfterSec);
    return NextResponse.json(
      { error: "Too many attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(retry) } },
    );
  }

  const token = await authenticate(body.data.email, body.data.password);
  if (!token) return NextResponse.json(GENERIC, { status: 401 });

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return res;
}
