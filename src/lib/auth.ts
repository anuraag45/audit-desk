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

export async function signSession(userId: string, email: string): Promise<string> {
  return new SignJWT({ email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_SECONDS}s`)
    .sign(key());
}

export type Session = { userId: string; email: string };

// Returns null for anything wrong (bad signature, expired, wrong algorithm).
export async function verifySession(token: string | undefined): Promise<Session | null> {
  if (!token) return null;
  try {
    // Pin the algorithm so a token cannot pick a weaker one (e.g. "none").
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (!payload.sub || typeof payload.email !== "string") return null;
    return { userId: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}

// Call this inside every protected page / route handler. The proxy is only a convenience.
export async function getSession(): Promise<Session | null> {
  const store = await cookies(); // async in current Next.js
  return verifySession(store.get(SESSION_COOKIE)?.value);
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
  return signSession(String(user._id), user.email);
}
