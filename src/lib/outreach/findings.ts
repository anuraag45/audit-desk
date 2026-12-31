import type { CheckId } from "@/lib/checks/types";
import { LABELS, oneLine } from "@/lib/gemini";
import type { ServiceFocus } from "./constants";

// The ONLY place that decides which audit results may be written about. Rules:
//  - status "fail" is a verified issue. "pass" is nothing to mention. "unknown" means we could not verify, so it is
//    never an issue and never mentioned (unknown is not failure).
//  - Only app-owned strings are used: the fixed label and the check's recommendation. The `evidence` text can hold
//    text copied from the audited website (untrusted), so it is never used.

export type Finding = { id: CheckId; label: string; recommendation: string; service: string };
export type StoredCheck = { id: string; status: string; recommendation?: string; service?: string };

const FALLBACK_SERVICE: Record<CheckId, string> = { meta: "SEO", crawl: "SEO", schema: "SEO", speed: "Web development", contact: "AI chatbot or voice agent" };
const isCheckId = (id: string): id is CheckId => id in LABELS;

export function verifiedFindings(checks: StoredCheck[], focus: ServiceFocus = "any") {
  const findings: Finding[] = [];
  let unknown = 0;
  let passed = 0;
  for (const c of checks) {
    if (!isCheckId(c.id)) continue;
    if (c.status === "unknown") unknown++;
    else if (c.status === "pass") passed++;
    else if (c.status === "fail") {
      const service = c.service || FALLBACK_SERVICE[c.id];
      if (focus !== "any" && service !== focus) continue;
      findings.push({ id: c.id, label: LABELS[c.id], recommendation: oneLine(c.recommendation ?? "", 300), service });
    }
  }
  return { findings, unknownCount: unknown, passCount: passed };
}
