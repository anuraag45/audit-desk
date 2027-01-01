"use client";

export default function ReportError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-2xl p-6">
      <h1 className="text-xl font-semibold">This report could not be loaded</h1>
      <p className="mt-2">Something went wrong on our side. Please try again in a moment.</p>
      <button type="button" onClick={reset} className="mt-4 min-h-11 border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper">
        Try again
      </button>
    </main>
  );
}
