"use client";

// Opens the browser's own print dialog. It is "print or save as PDF", not a download.
export default function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="no-print inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper">
      Print or save as PDF
    </button>
  );
}
