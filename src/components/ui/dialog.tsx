"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

// Modal dialog on the native <dialog> element: showModal() gives the focus trap, Escape to close, an inert
// page behind it and focus returned to the opener. Labelled by its title. Closing always calls onClose.
export function Dialog({ open, onClose, title, children, describedBy }: { open: boolean; onClose: () => void; title: string; children: ReactNode; describedBy?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      className="m-auto w-[min(32rem,calc(100vw-1.5rem))] max-w-full border-2 border-ink bg-paper p-0 text-ink backdrop:bg-black/50"
    >
      {open && (
        <div className="p-4 sm:p-6">
          <h2 id={titleId} className="text-xl font-extrabold">
            {title}
          </h2>
          {children}
        </div>
      )}
    </dialog>
  );
}

export function DialogActions({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-wrap justify-end gap-2">{children}</div>;
}
