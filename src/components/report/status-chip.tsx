import { cn } from "@/lib/utils";
import type { StopState } from "@/lib/report/journey";

// Never colour alone: every state has its own icon, its own word and its own border shape.
export const STATE_LABEL: Record<StopState, string> = {
  pass: "Looks fine",
  fail: "Needs attention",
  unknown: "Could not verify",
  pending: "Checking",
};

export function StateIcon({ state, className = "size-[1.2em]" }: { state: StopState; className?: string }) {
  const common = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 3, strokeLinecap: "square" as const, "aria-hidden": true, className: cn("shrink-0", className) };
  if (state === "pass") return <svg {...common}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
  if (state === "fail") return <svg {...common}><path d="M6 6l12 12M18 6L6 18" /></svg>;
  if (state === "pending")
    return (
      <svg {...common} strokeWidth={2.4}>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 7v5l3.5 2" />
      </svg>
    );
  return (
    <svg {...common} strokeWidth={2.6}>
      <path d="M9 9a3 3 0 115 2c-1 1-2 1.5-2 3" />
      <path d="M12.3 18.5v1.5" />
    </svg>
  );
}

const STYLE: Record<StopState, string> = {
  pass: "border-2 border-pass text-pass",
  fail: "border-2 border-fail bg-fail text-white",
  unknown: "border-2 border-dashed border-unknown text-unknown",
  pending: "border-2 border-dotted border-pending text-pending",
};

// Same shapes on the near-black X-ray surface, with the lighter "-d" tones (see globals.css).
const STYLE_DARK: Record<StopState, string> = {
  pass: "border-2 border-pass-d text-pass-d",
  fail: "border-2 border-fail-d bg-fail-d text-dark",
  unknown: "border-2 border-dashed border-unknown-d text-unknown-d",
  pending: "border-2 border-dotted border-pending-d text-pending-d",
};

export function StatusChip({ state, className, onDark = false }: { state: StopState; className?: string; onDark?: boolean }) {
  return (
    <span data-chip={state} className={cn("inline-flex items-center gap-1.5 px-2 py-0.5 text-sm font-semibold leading-snug", (onDark ? STYLE_DARK : STYLE)[state], className)}>
      <StateIcon state={state} />
      {STATE_LABEL[state]}
    </span>
  );
}
