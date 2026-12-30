import { ApiEvent } from "@/models/ApiEvent";

// Remove known secrets and anything that looks like an API key or key= query value, then cap the length.
export function redactSecrets(text: string, secrets: (string | undefined)[] = []): string {
  let out = text;
  for (const s of secrets) if (s && s.length >= 4) out = out.split(s).join("[redacted]");
  return out
    .replace(/(^|[?&\s])(key|password|passwd|token|secret)=[^&\s]+/gi, "$1$2=[redacted]")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[redacted]");
}

export const redact = (text: string, secrets: (string | undefined)[] = []): string => redactSecrets(text, secrets).slice(0, 120);

// Best-effort: recording a provider call must never fail the request that made it.
export async function recordApiEvent(e: { provider: "pagespeed" | "gemini" | "mongodb"; ok: boolean; httpStatus?: number; reason?: string; secrets?: (string | undefined)[] }) {
  try {
    await ApiEvent.create({ provider: e.provider, ok: e.ok, httpStatus: e.httpStatus, reason: redact(e.reason ?? "", e.secrets) });
  } catch (err) {
    console.error("recordApiEvent failed", err);
  }
}
