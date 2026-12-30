import { clientIp } from "@/lib/api";
import { authenticate, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { seeOther } from "@/lib/form-redirect";
import { rateLimit } from "@/lib/rate-limit";
import { safeNextPath } from "@/lib/safe-redirect";
import { loginSchema } from "@/lib/schemas";

// Login for browsers without JavaScript (and before the page has hydrated). Same limits and same
// authenticate() as /api/auth/login. Credentials arrive in the POST body only; every redirect target is
// fixed text, so no credential ever appears in a URL.
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const next = safeNextPath(typeof form?.get("next") === "string" ? (form?.get("next") as string) : null);
  const back = (code: "invalid" | "rate" | "input") => seeOther(`/login?error=${code}${next !== "/dashboard" ? `&next=${encodeURIComponent(next)}` : ""}`);

  const body = loginSchema.safeParse({ email: form?.get("email"), password: form?.get("password") });
  if (!body.success) return back("input");

  await connectDb();
  const [byIp, byEmail] = await Promise.all([
    rateLimit(`login:ip:${clientIp(req)}`, 10, 900),
    rateLimit(`login:email:${body.data.email.toLowerCase()}`, 10, 900),
  ]);
  if (!byIp.allowed || !byEmail.allowed) return back("rate");

  const token = await authenticate(body.data.email, body.data.password);
  if (!token) return back("invalid");

  const res = seeOther(next);
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return res;
}
