import { StateIcon } from "@/components/report/status-chip";
import type { StopState } from "@/lib/report/journey";

// Status is always icon + word + border shape, never colour alone. "Could not verify" is its own state.
const AUDIT: Record<string, { state: StopState; label: string }> = {
  complete: { state: "pass", label: "Audit complete" },
  failed: { state: "fail", label: "Audit failed" },
  pending: { state: "pending", label: "Audit pending" },
};
const SPEED: Record<string, { state: StopState; label: string }> = {
  done: { state: "pass", label: "Speed measured" },
  failed: { state: "unknown", label: "Speed not measured" },
  pending: { state: "pending", label: "Speed pending" },
};
const TONE: Record<StopState, string> = {
  pass: "border-pass text-pass",
  fail: "border-fail text-fail",
  unknown: "border-dashed border-unknown text-unknown",
  pending: "border-dotted border-pending text-pending",
};

export function StatusPill({ kind, value }: { kind: "audit" | "speed"; value: string }) {
  const m = (kind === "audit" ? AUDIT : SPEED)[value] ?? { state: "unknown" as StopState, label: value };
  return (
    <span className={`inline-flex items-center gap-1.5 border-2 px-2 py-0.5 text-sm font-semibold leading-snug ${TONE[m.state]}`}>
      <StateIcon state={m.state} />
      {m.label}
    </span>
  );
}
