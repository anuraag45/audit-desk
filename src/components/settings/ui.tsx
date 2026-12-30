import type { ReactNode } from "react";

export const FIELD = "mt-1 block min-h-11 w-full border-2 border-ink bg-paper px-2";
export const BTN_PRIMARY = "inline-flex min-h-11 items-center justify-center bg-accent px-4 font-semibold text-white hover:bg-accent-strong disabled:opacity-60";
export const BTN = "inline-flex min-h-11 items-center justify-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper disabled:opacity-60";

export function Field({ id, label, help, error, children }: { id: string; label: string; help?: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      {help && (
        <p id={`${id}-help`} className="text-sm text-ink-soft">
          {help}
        </p>
      )}
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-sm font-semibold text-fail">
          {error}
        </p>
      )}
    </div>
  );
}

export const describedBy = (id: string, help?: boolean, error?: string) => [help ? `${id}-help` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;

export function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mb-10 max-w-2xl">
      <h2 id={id} className="text-lg font-extrabold">
        {title}
      </h2>
      {children}
    </section>
  );
}
