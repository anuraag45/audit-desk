import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { getEnv } from "@/lib/env";
import { connectDb } from "@/lib/db";
import { User } from "@/models/User";

export const SESSION_COOKIE = "session";
const SESSION_SECONDS = 60 * 60 * 24 * 7; // 7 days

// A real bcrypt hash of a random string. When the email is unknown we still run
// a compare against it, so response time does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

export const hashPassword = (plain: string) => bcrypt.hash(plain, 12);
export const verifyPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

const key = () => new TextEncoder().encode(getEnv().AUTH_SECRET);

// `sv` is the user's sessionVersion at sign-in. Bumping User.sessionVersion invalidates older tokens.
export async function signSession(userId: string, email: string, sv = 0): Promise<string> {
  return new SignJWT({ email, sv })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_SECONDS}s`)
    .sign(key());
}

export type Session = { userId: string; email: string };

async function verifyClaims(token: string | undefined): Promise<(Session & { sv: number }) | null> {
  if (!token) return null;
  try {
    // Pin the algorithm so a token cannot pick a weaker one (e.g. "none").
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (!payload.sub || typeof payload.email !== "string") return null;
    // Tokens issued before session versioning have no "sv": they read as 0.
    return { userId: payload.sub, email: payload.email, sv: typeof payload.sv === "number" ? payload.sv : 0 };
  } catch {
    return null;
  }
}

// Returns null for anything wrong (bad signature, expired, wrong algorithm).
// Signature and expiry only. getSession() additionally compares the session version.
export async function verifySession(token: string | undefined): Promise<Session | null> {
  const claims = await verifyClaims(token);
  return claims && { userId: claims.userId, email: claims.email };
}

// Call this inside every protected page / route handler. The proxy is only a convenience.
export async function getSession(): Promise<Session | null> {
  const store = await cookies(); // async in current Next.js
  const claims = await verifyClaims(store.get(SESSION_COOKIE)?.value);
  if (!claims) return null;
  // One indexed _id lookup per private request. A user that no longer matches the token's version
  // (password changed, "log out other sessions") is signed out. If the lookup itself fails we fail
  // closed rather than trust a token we could not check.
  try {
    await connectDb();
    const user = await User.findById(claims.userId).select("sessionVersion").lean();
    if (user && (user.sessionVersion ?? 0) !== claims.sv) return null;
  } catch {
    return null;
  }
  return { userId: claims.userId, email: claims.email };
}

// Cookie flags: httpOnly (JS cannot read it, limits XSS theft), Secure in prod
// (HTTPS only), SameSite=Lax (not sent on cross-site POSTs, limits CSRF).
export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_SECONDS,
  };
}

// Returns a token on success, null on ANY failure (caller shows one generic message).
export async function authenticate(email: string, password: string): Promise<string | null> {
  await connectDb();
  const user = await User.findOne({ email: email.toLowerCase().trim() });
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) return null;
  return signSession(String(user._id), user.email, user.sessionVersion ?? 0);
}
