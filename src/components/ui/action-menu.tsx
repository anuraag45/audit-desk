"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

// Below 768 px the open list sits in the flow under the button (it pushes the next card down), so it never covers
// another control. From 768 px it is an overlay anchored to the button.
// Disclosure menu for row actions: a button that shows a list of links and buttons. Escape closes it and returns
// focus to the button, so does moving focus outside. Items are ordinary focusable controls (Tab order).
export function ActionMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  // Keep focus on the button so a dialog opened by an item returns focus here when it closes.
  const close = useCallback(() => {
    setOpen(false);
    button.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  return (
    <div
      ref={wrap}
      className="relative max-md:contents"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          setOpen(false);
          button.current?.focus();
        }
      }}
      onBlur={(e) => open && !e.currentTarget.contains(e.relatedTarget as Node | null) && setOpen(false)}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={label}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 min-w-11 scroll-mt-28 items-center justify-center border-2 border-ink text-ink hover:bg-ink hover:text-paper"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
      </button>
      {open && (
        <ul id={id} onClick={close} className="z-30 mt-1 border-2 border-ink bg-paper py-1 max-md:order-last max-md:basis-full md:absolute md:right-0 md:w-56 md:max-w-[calc(100vw-1.5rem)]">
          {children}
        </ul>
      )}
    </div>
  );
}

const ITEM = "flex min-h-11 w-full items-center px-3 text-left text-sm font-semibold text-ink hover:bg-paper-2";
export function MenuLink({ href, newTab, onClick, children }: { href: string; newTab?: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <li>
      <a href={href} className={ITEM} onClick={onClick} {...(newTab ? { target: "_blank", rel: "noreferrer" } : {})}>
        {children}
        {newTab && <span className="sr-only"> (opens in a new tab)</span>}
      </a>
    </li>
  );
}
export function MenuButton({ onClick, danger, children }: { onClick: () => void; danger?: boolean; children: ReactNode }) {
  return (
    <li>
      <button type="button" onClick={onClick} className={`${ITEM} ${danger ? "text-fail" : ""}`}>
        {children}
      </button>
    </li>
  );
}
