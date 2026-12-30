import { NextResponse } from "next/server";

// Answer a no-JavaScript form post with 303 See Other. The Location is a same-site relative path
// built by the caller from fixed strings: it never contains a submitted value, so credentials cannot
// reach a URL, a log line or the browser history.
export function seeOther(path: string): NextResponse {
  return new NextResponse(null, { status: 303, headers: { Location: path } });
}

export const isFormPost = (req: Request) => (req.headers.get("content-type") ?? "").includes("application/x-www-form-urlencoded");
