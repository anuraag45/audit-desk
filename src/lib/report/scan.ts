// Pure reducer: real audit events in, per-check rows out. No clock, no timers, no percentages.
// A row only becomes "done" when an end event for it arrives. Nothing here estimates progress.
import type { AuditEvent, ScanStep } from "@/lib/audit-runner";

export type ScanCheckId = "meta" | "crawl" | "schema" | "speed" | "contact";
export type RowState = "waiting" | "running" | "done" | "failed-to-run";
export type RowStatus = "pass" | "fail" | "unknown";
export type StepState = "waiting" | "running" | "done" | "unreachable";

export type ScanRow = { id: ScanCheckId; label: string; waitsFor: string; state: RowState; status?: RowStatus };
export type ScanState = { rows: ScanRow[]; steps: Record<ScanStep, StepState> };

// Honest wording: meta, crawl, schema and contact are pure functions that finish instantly once their
// pages are fetched. What takes time is the fetch named in waitsFor.
export const SCAN_ROWS: readonly { id: ScanCheckId; label: string; waitsFor: string }[] = [
  { id: "meta", label: "Page title and description", waitsFor: "Reading your page" },
  { id: "crawl", label: "Crawling and indexing", waitsFor: "Reading your page, robots.txt and sitemap" },
  { id: "schema", label: "Business structured data", waitsFor: "Reading your page" },
  { id: "speed", label: "Mobile speed", waitsFor: "Running the PageSpeed test (slow)" },
  { id: "contact", label: "Ways to contact the clinic", waitsFor: "Reading your page" },
];

export const STEP_LABEL: Record<ScanStep, string> = {
  page: "Reading your page",
  robots: "Reading robots.txt",
  sitemap: "Looking for a sitemap",
};

export type ScanAction =
  | AuditEvent
  | { type: "speed"; state: "start" }
  | { type: "speed"; state: "end"; status: RowStatus | null } // null = the request failed or returned no check
  | { type: "abort" }
  | { type: "reset" }; // a new audit is starting // the stream ended or broke before every check finished

export const initialScan = (): ScanState => ({
  rows: SCAN_ROWS.map((r) => ({ ...r, state: "waiting" })),
  steps: { page: "waiting", robots: "waiting", sitemap: "waiting" },
});

const setRow = (s: ScanState, id: ScanCheckId, patch: Partial<ScanRow>): ScanState => ({
  ...s,
  rows: s.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)),
});

export function scanReducer(s: ScanState, a: ScanAction): ScanState {
  switch (a.type) {
    case "step": {
      const next: StepState = a.state === "start" ? "running" : a.ok ? "done" : "unreachable";
      return { ...s, steps: { ...s.steps, [a.step]: next } };
    }
    case "check":
      return a.state === "start" ? setRow(s, a.id, { state: "running" }) : setRow(s, a.id, { state: "done", status: a.status });
    case "speed":
      if (a.state === "start") return setRow(s, "speed", { state: "running" });
      return a.status ? setRow(s, "speed", { state: "done", status: a.status }) : setRow(s, "speed", { state: "failed-to-run" });
    case "reset":
      return initialScan();
    case "abort":
      return { ...s, rows: s.rows.map((r) => (r.state === "running" && r.id !== "speed" ? { ...r, state: "failed-to-run" } : r)) };
    default:
      return s; // done / error events carry no row change
  }
}
