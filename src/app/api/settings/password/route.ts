import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession, tooMany } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { hashPassword, SESSION_COOKIE, sessionCookieOptions, signSession, verifyPassword } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { isFormPost, seeOther } from "@/lib/form-redirect";
import { passwordProblems } from "@/lib/password-policy";
import { rateLimit } from "@/lib/rate-limit";
import { passwordChangeSchema } from "@/lib/schemas";
import { User } from "@/models/User";

const PAGE = "/dashboard/settings/account";

// Password change. Accepts JSON (fetch) and form-encoded input (no JavaScript, or before hydration).
// Form posts always answer 303 to a fixed path with a result code, so no password can reach a URL.
export async function POST(req: Request) {
  const { session, denied } = await requireSession();
  if (denied) return isFormPost(req) ? seeOther("/login") : denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;

  const asForm = isFormPost(req);
  const raw = asForm ? Object.fromEntries((await req.formData().catch(() => new FormData())).entries()) : await req.json().catch(() => null);
  const fail = (code: "input" | "wrong" | "mismatch" | "weak" | "same" | "rate", message: string, status: number, extra?: object) =>
    asForm ? seeOther(`${PAGE}?password=${code}`) : NextResponse.json({ error: message, ...extra }, { status });

  await connectDb();
  // Every attempt counts, including wrong current passwords: 5 per hour per user.
  const limit = await rateLimit(`settings:password:user:${session.userId}`, 5, 3600);
  if (!limit.allowed) return asForm ? seeOther(`${PAGE}?password=rate`) : tooMany(limit.retryAfterSec);

  const body = passwordChangeSchema.safeParse(raw);
  if (!body.success) return fail("input", "Fill in every password field.", 400);
  const { currentPassword, newPassword, confirmPassword } = body.data;

  const user = await User.findById(session.userId);
  if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) return fail("wrong", "Current password is incorrect", 400);
  if (newPassword !== confirmPassword) return fail("mismatch", "The two new passwords do not match.", 400);
  const problems = passwordProblems(newPassword, currentPassword);
  if (problems.length) return fail(newPassword === currentPassword ? "same" : "weak", problems.join(" "), 400, { issues: problems });

  // New hash, new session version: every other session is signed out, this browser gets a fresh cookie.
  const updated = await User.findOneAndUpdate(
    { _id: session.userId },
    { $set: { passwordHash: await hashPassword(newPassword), passwordChangedAt: new Date() }, $inc: { sessionVersion: 1 } },
    { returnDocument: "after" },
  );
  await logActivity({ action: "account.password_changed", targetType: "user", targetId: session.userId, summary: "Password changed and other sessions signed out" });
  const token = await signSession(session.userId, session.email, updated?.sessionVersion ?? 0);
  const res = asForm ? seeOther(`${PAGE}?password=ok`) : NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return res;
}
