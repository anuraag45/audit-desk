// Skeleton while a dashboard page streams. Static blocks, no animation, so reduced motion needs no special case.
export default function Loading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading</span>
      <div className="h-8 w-48 bg-paper-2" />
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="h-24 bg-paper-2" />
        ))}
      </div>
      <div className="mt-6 h-48 bg-paper-2" />
    </div>
  );
}
