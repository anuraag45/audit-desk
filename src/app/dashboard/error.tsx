"use client";

export default function DashboardError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="border-2 border-fail p-4">
      <h1 className="text-xl font-extrabold">This page could not load</h1>
      <p className="mt-2 text-ink-soft">Something went wrong while reading your data. Nothing was changed.</p>
      <button type="button" onClick={reset} className="mt-4 min-h-11 border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper">
        Try again
      </button>
    </div>
  );
}
