"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { StateIcon, StatusChip } from "@/components/report/status-chip";
import type { StopId, StopState, StopView } from "@/lib/report/journey";

const MARKER: Record<StopState, string> = {
  pass: "border-pass bg-paper text-pass",
  fail: "border-fail bg-fail text-white",
  unknown: "border-dashed border-unknown bg-paper text-unknown",
  pending: "border-dotted border-pending bg-paper text-pending",
};

// The line that joins a stop to the next one. Its SHAPE tells the state: solid = fine,
// dashed = could not verify, dotted = still checking. After a failed stop the line ends
// with the stop's content and the "Break" row sits in the gap before the next stop.
function Connector({ state }: { state: StopState }) {
  const base = "absolute left-[21px] top-11 bottom-0 flex w-1 flex-col print:hidden";
  if (state === "fail") {
    return (
      <div aria-hidden="true" className={base}>
        <div className="flex-1 border-l-4 border-fail" />
      </div>
    );
  }
  const line = state === "unknown" ? "border-dashed border-unknown" : state === "pending" ? "border-dotted border-pending" : "border-ink";
  return (
    <div aria-hidden="true" className={base}>
      <div className={cn("flex-1 border-l-4", line)} />
    </div>
  );
}

export default function JourneyPath({ stops, initialOpen }: { stops: StopView[]; initialOpen: StopId | null }) {
  const [open, setOpen] = useState<StopId | null>(initialOpen);
  return (
    <section aria-labelledby="path-heading" className="mt-10">
      <h2 id="path-heading" className="font-display text-2xl font-extrabold tracking-tight">
        From search to booking, in four steps
      </h2>
      <ol className="mt-5 list-none p-0">
        {stops.map((s, i) => {
          const isOpen = open === s.id;
          const last = i === stops.length - 1;
          const btnId = `stop-${s.id}`;
          const panelId = `stop-${s.id}-panel`;
          return (
            <li key={s.id} className="avoid-break relative pb-4">
              {!last && s.state !== "fail" && <Connector state={s.state} />}
              <div className="relative">
                {!last && s.state === "fail" && <Connector state={s.state} />}
                <h3 className="m-0 text-base">
                  <button
                    type="button"
                    id={btnId}
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpen(isOpen ? null : s.id)}
                    className="grid min-h-11 w-full cursor-pointer grid-cols-[44px_1fr] gap-x-3.5 text-left outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent print:cursor-default"
                  >
                    <span className={cn("relative z-10 grid size-11 place-items-center border-[3px]", MARKER[s.state])}>
                      <StateIcon state={s.state} className="size-6" />
                    </span>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-display text-2xl font-extrabold leading-none">
                          <span className="sr-only">Step {i + 1}: </span>
                          {s.label}
                        </span>
                        <StatusChip state={s.state} />
                      </span>
                      <span className="mt-1 block font-normal text-ink-soft">{s.problem}</span>
                      {/* aria-hidden: aria-expanded already says open or closed, so screen readers skip this visual hint. */}
                      <span aria-hidden="true" className="no-print mt-1 block text-sm font-semibold text-ink underline decoration-2 underline-offset-4">
                        {isOpen ? "Hide details" : "Show details"}
                      </span>
                    </span>
                  </button>
                </h3>
                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={btnId}
                  className={cn("ml-[58px] mt-3 border-l-2 border-ink pl-4", isOpen ? "block" : "hidden", "print:block")}
                >
                  <ul className="m-0 list-none space-y-4 p-0">
                    {s.checks.map((c) => (
                      <li key={c.id}>
                        <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
                          {c.title}
                          <StatusChip state={c.state} className="text-xs" />
                        </p>
                        <p className="mt-1">{c.evidence}</p>
                        {c.showAdvice && c.recommendation && <p className="mt-1">Suggestion: {c.recommendation}</p>}
                        {c.showAdvice && c.service && <p className="mt-1 text-sm text-ink-soft">Related service: {c.service}</p>}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              {s.state === "fail" && (
                <p data-break className="mt-3 grid grid-cols-[44px_1fr] items-center gap-x-3.5 text-sm font-semibold text-fail">
                  <svg viewBox="0 0 24 24" aria-hidden="true" className="mx-auto size-6" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="square">
                    <path d="M13 3l-3 8h5l-4 10" />
                  </svg>
                  <span>
                    Break<span className="font-normal text-ink-soft">: the path stops here until this is fixed.</span>
                  </span>
                </p>
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-2 max-w-prose border-2 border-ink p-3 text-sm">
        This path is an illustration of the checks we ran, not measured visitor behaviour.
      </p>
    </section>
  );
}
