import { NextResponse, type NextRequest } from "next/server";

// Convenience only: bounce visitors with no cookie to /login early. It does NOT
// verify the token; pages and route handlers call getSession() for the real check.
// (Next.js 16 renamed "middleware" to "proxy".)
export function proxy(req: NextRequest) {
  if (!req.cookies.has("session")) {
    return NextResponse.redirect(new URL("/login", req.url));
  }
}

export const config = { matcher: ["/dashboard/:path*"] };
