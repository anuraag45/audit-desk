import { OPT_OUT_LINE } from "./constants";

export type AgencyIdentity = { name: string; contactPerson: string; email: string; phone: string; website: string; address: string; signature: string };

/** What is missing for a compliant message. Empty list means the footer can be built. */
export function missingIdentity(senderName: string, agencyName: string, address: string): string[] {
  const out: string[] = [];
  if (!senderName.trim()) out.push("sender name");
  if (!agencyName.trim()) out.push("agency name");
  if (!address.trim()) out.push("postal address");
  return out;
}

export const identityMessage = (missing: string[]) =>
  `Add your ${missing.join(", ")} in Settings, Agency before drafting. Every message must show who is writing, a postal address and how to opt out.`;

/** Sender identity, postal address and the opt-out line. Plain text, appended to every draft. */
export function buildFooter(senderName: string, agencyName: string, address: string, optOutLine: string = OPT_OUT_LINE): string {
  return [`${senderName.trim()}, ${agencyName.trim()}`, address.trim().replace(/\s*\r?\n\s*/g, ", "), optOutLine.trim() || OPT_OUT_LINE].join("\n");
}

export const defaultSignature = (agency: AgencyIdentity, senderName: string, agencyName: string) => agency.signature.trim() || `${senderName.trim()}\n${agencyName.trim()}`;
