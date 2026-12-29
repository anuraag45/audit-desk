"use client";

export default function ReportError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-2xl p-6">
      <h1 className="text-xl font-semibold">This report could not be loaded</h1>
      <p className="mt-2">Something went wrong on our side. Please try again in a moment.</p>
      <button onClick={reset} className="mt-4 rounded border px-3 py-1">
        Try again
      </button>
    </main>
  );
}
