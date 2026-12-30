"use client";

import { useId, useState, type ReactNode } from "react";

// Short help text for a control. The trigger is a real button, so keyboard and touch users can open it;
// the text is linked with aria-describedby, shown on hover and focus, and closed with Escape (WCAG 1.4.13).
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-label={label}
        aria-describedby={id}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => e.key === "Escape" && open && (e.stopPropagation(), setOpen(false))}
        className="flex min-h-11 min-w-11 items-center justify-center text-ink-soft hover:text-ink"
      >
        <span aria-hidden className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-current text-sm font-bold leading-none">
          i
        </span>
      </button>
      <span id={id} role="tooltip" hidden={!open} className="absolute left-1/2 top-full z-30 w-64 max-w-[80vw] -translate-x-1/2 border-2 border-ink bg-paper p-2 text-sm font-normal text-ink">
        {children}
      </span>
    </span>
  );
}
