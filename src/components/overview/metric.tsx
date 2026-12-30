import type { ReactNode } from "react";

// A list item with a number, its label and an expandable definition. <details> works without JavaScript and by keyboard.
export function Metric({ label, value, note, definition }: { label: string; value: ReactNode; note?: string; definition: string }) {
  return (
    <li className="border-2 border-ink bg-paper p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm text-ink-soft">{label}</p>
        <details className="relative">
          <summary aria-label={`What does "${label}" mean?`} className="flex h-8 w-8 cursor-pointer list-none items-center justify-center border border-ink text-sm font-semibold marker:hidden">
            ?
          </summary>
          <p className="absolute right-0 z-10 mt-1 w-56 border-2 border-ink bg-paper p-2 text-sm text-ink">{definition}</p>
        </details>
      </div>
      <p className="mt-1 font-display text-3xl font-extrabold">{value}</p>
      {note && <p className="text-xs text-ink-soft">{note}</p>}
    </li>
  );
}

export function GroupError({ title, retryHref }: { title: string; retryHref: string }) {
  return (
    <div role="alert" className="border-2 border-fail p-3">
      <p className="font-semibold">{title} could not be loaded.</p>
      {/* A plain link reloads this server-rendered page, so retry works without JavaScript. */}
      <a href={retryHref} className="mt-2 inline-flex min-h-11 items-center border-2 border-ink px-3 font-semibold hover:bg-ink hover:text-paper">
        Retry
      </a>
    </div>
  );
}
