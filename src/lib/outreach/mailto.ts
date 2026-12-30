// Builds a mailto: URL for the owner's own mail app. The app never sends mail: opening this link is a browser
// action the owner takes after approving. Header injection is blocked by removing CR and LF from the subject
// and rejecting anything but one plain address as recipient.

const ADDRESS = /^[^\s@<>,;?&"'()[\]\\]+@[^\s@<>,;?&"'()[\]\\]+\.[^\s@<>,;?&"'()[\]\\]+$/;
export const MAILTO_LIMIT = 1800;

export type MailtoResult = { ok: true; url: string } | { ok: false; reason: "no_recipient" | "bad_recipient" | "too_long" };

export function buildMailto(input: { to: string; subject: string; body: string }): MailtoResult {
  const to = input.to.trim();
  if (!to) return { ok: false, reason: "no_recipient" };
  if (!ADDRESS.test(to) || to.length > 254) return { ok: false, reason: "bad_recipient" };
  const subject = input.subject.replace(/[\r\n\u2028\u2029]+/g, " ").trim();
  // Line breaks in the body are fine (encoded as %0D%0A); other control characters are dropped.
  const body = input.body.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").replace(/\n/g, "\r\n");
  const url = `mailto:${encodeURIComponent(to).replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return url.length > MAILTO_LIMIT ? { ok: false, reason: "too_long" } : { ok: true, url };
}
