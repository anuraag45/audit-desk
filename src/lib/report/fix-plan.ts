// Pure logic for the fix plan: which results can be ticked, and the body sent to the enquiry endpoint.
// No React, no network. Pending results are never offered; "unknown" is offered but never called a problem.
import { CHECK_IDS } from "@/lib/report/check-ids";
import type { CheckView, StopState } from "@/lib/report/journey";

export const UNKNOWN_NOTE = "We could not verify this; ask us to look by hand.";

export type FixOption = {
  id: string;
  title: string;
  state: Exclude<StopState, "pass" | "pending">;
  /** Plain sentence of what to do. Empty text is replaced by UNKNOWN_NOTE for unknown results. */
  fix: string;
  /** Matching service name, "" when there is none. */
  service: string;
  unknown: boolean;
};

/** Options for every result that is not a verified pass and not still pending, in the order given. */
export function buildFixOptions(views: readonly CheckView[]): FixOption[] {
  const seen = new Set<string>();
  const out: FixOption[] = [];
  for (const v of views) {
    if (v.state === "pass" || v.state === "pending" || seen.has(v.id)) continue;
    seen.add(v.id);
    const unknown = v.state === "unknown";
    out.push({
      id: v.id,
      title: v.title,
      state: v.state,
      fix: unknown ? UNKNOWN_NOTE : v.recommendation,
      service: unknown ? "" : v.service,
      unknown,
    });
  }
  return out;
}

export function toggleSelected(selected: readonly string[], id: string, on: boolean): string[] {
  const without = selected.filter((s) => s !== id);
  return on ? [...without, id] : without;
}

export function selectedSummary(n: number): string {
  return n === 0 ? "Nothing selected" : `${n} selected`;
}

/** Body for POST /api/r/[slug]/enquiry: only ids that were offered and are valid check ids, each once. */
export function toEnquiryPayload(contactName: string, email: string, selectedIds: readonly string[], offered: readonly FixOption[]) {
  const allowed = new Set<string>(offered.map((o) => o.id));
  const valid = new Set<string>(CHECK_IDS);
  const checkIds = [...new Set(selectedIds)].filter((id) => allowed.has(id) && valid.has(id));
  return { contactName: contactName.trim(), email: email.trim(), checkIds };
}
