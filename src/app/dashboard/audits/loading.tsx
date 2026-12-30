// Skeleton of the audits list while it streams. Static blocks, no animation.
export default function Loading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading audits</span>
      <div className="h-8 w-40 bg-paper-2" />
      <div className="mt-4 h-24 bg-paper-2" />
      <div className="mt-4 space-y-2">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-16 bg-paper-2" />
        ))}
      </div>
    </div>
  );
}
