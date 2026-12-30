// Where to send the owner after sign-in. Only same-site dashboard paths are allowed, so a crafted
// ?next= can never turn the login page into an open redirect. Anything else falls back to /dashboard.
export function safeNextPath(raw: string | null | undefined): string {
  const fallback = "/dashboard";
  if (!raw || raw.length > 300) return fallback;
  // Control characters, backslashes and protocol-relative or absolute URLs are refused.
  if (/[\u0000-\u001f\u007f\\]/.test(raw) || raw.startsWith("//") || !raw.startsWith("/")) return fallback;
  let url: URL;
  try {
    url = new URL(raw, "http://placeholder.invalid");
  } catch {
    return fallback;
  }
  if (url.origin !== "http://placeholder.invalid") return fallback;
  if (url.pathname !== "/dashboard" && !url.pathname.startsWith("/dashboard/")) return fallback;
  return `${url.pathname}${url.search}`;
}
