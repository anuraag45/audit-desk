"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { animate } from "motion/mini";
import { StatusChip } from "@/components/report/status-chip";
import type { Frac } from "@/lib/report/xray";
import type { StopId, StopState } from "@/lib/report/journey";

// Resting position of the divider (percent from the left). Left of it: the page as the test saw it.
// Right of it: the X-ray layer (dimmed page + the outlines of elements the test pointed at + pins).
const REST = 55;

export type LegendItem = Frac & { n: number; label: string; title: string; state: StopState; stopId: StopId | null };
export type ListItem = { title: string; state: StopState; stopId: StopId | null };

type Props = {
  src: string;
  kind: "full" | "final";
  width: number | null;
  height: number | null;
  outlines: (Frac & { label: string })[];
  pins: LegendItem[];
  notFound: ListItem[];
  unverified: ListItem[];
  note: string | null;
  isDemo?: boolean;
};

const clamp = (v: number) => Math.min(100, Math.max(0, Math.round(v)));

function valueText(v: number) {
  if (v >= 100) return "Plain screenshot only, X-ray hidden";
  if (v <= 0) return "X-ray covers the whole screenshot";
  return `Plain screenshot on the left ${v} percent, X-ray on the right ${100 - v} percent`;
}

function goToStop(id: StopId | null) {
  if (!id) return;
  const btn = document.getElementById(`stop-${id}`);
  if (!btn) return;
  if (btn.getAttribute("aria-expanded") === "false") btn.click();
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  btn.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  btn.focus({ preventScroll: true });
}

function StepButton({ stopId, children }: { stopId: StopId | null; children: React.ReactNode }) {
  if (!stopId) return <div className="flex min-h-11 w-full items-start gap-3 py-2 text-left">{children}</div>;
  return (
    <button
      type="button"
      onClick={() => goToStop(stopId)}
      className="flex min-h-11 w-full cursor-pointer items-start gap-3 py-2 text-left outline-offset-2 focus-visible:outline-accent-d"
    >
      {children}
    </button>
  );
}

export default function XrayViewer({ src, kind, width, height, outlines, pins, notFound, unverified, note, isDemo }: Props) {
  const [value, setValue] = useState(REST);
  const stageRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const intro = useRef<{ cancel: () => void }[]>([]);
  const dragging = useRef(false);
  // Set by the first key press or drag. The intro sweep never starts after that, so it cannot undo the user's choice.
  const touched = useRef(false);

  const apply = useCallback((v: number) => {
    if (layerRef.current) layerRef.current.style.clipPath = `inset(0 0 0 ${v}%)`;
    if (handleRef.current) handleRef.current.style.left = `${v}%`;
  }, []);

  // Stops the intro sweep (if one is running) and keeps the divider where it is right now.
  const interrupt = useCallback((): number | null => {
    touched.current = true;
    if (intro.current.length === 0) return null;
    let v = REST;
    const stage = stageRef.current;
    const handle = handleRef.current;
    if (stage && handle) {
      const w = stage.getBoundingClientRect().width;
      if (w > 0) v = clamp(((handle.getBoundingClientRect().left + handle.getBoundingClientRect().width / 2 - stage.getBoundingClientRect().left) / w) * 100);
    }
    const running = intro.current;
    intro.current = [];
    running.forEach((a) => a.cancel());
    apply(v);
    setValue(v);
    return v;
  }, [apply]);

  // The one moment of motion: the X-ray sweeps in from the right edge to its resting place the
  // first time the viewer is on screen. Not with prefers-reduced-motion: it is at rest at once.
  useEffect(() => {
    if (kind !== "full") return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let started = false;
    const start = () => {
      if (started || touched.current || reduce.matches || !layerRef.current || !handleRef.current) return;
      started = true;
      const opts = { duration: 1.2, ease: [0.22, 1, 0.36, 1] as [number, number, number, number] };
      const a = animate(layerRef.current, { clipPath: ["inset(0 0 0 100%)", `inset(0 0 0 ${REST}%)`] }, opts);
      const b = animate(handleRef.current, { left: ["100%", `${REST}%`] }, opts);
      const mine = [a, b];
      intro.current = mine;
      a.then(() => {
        if (intro.current === mine) {
          intro.current = [];
          apply(REST);
          setValue(REST);
        }
      });
    };
    const onChange = () => {
      if (reduce.matches) {
        const running = intro.current;
        intro.current = [];
        running.forEach((x) => x.cancel());
        apply(REST);
        setValue(REST);
      }
    };
    reduce.addEventListener("change", onChange);
    let io: IntersectionObserver | undefined;
    const frame = stageRef.current?.parentElement;
    if (typeof IntersectionObserver === "undefined" || !frame) start();
    else {
      io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            start();
            io?.disconnect();
          }
        },
        { threshold: 0.35 },
      );
      io.observe(frame);
    }
    return () => {
      reduce.removeEventListener("change", onChange);
      io?.disconnect();
      intro.current.forEach((x) => x.cancel());
      intro.current = [];
    };
  }, [kind, apply]);

  const set = (v: number) => setValue(clamp(v));

  const onKeyDown = (e: React.KeyboardEvent) => {
    const base = interrupt() ?? value;
    const small = e.shiftKey ? 20 : 5;
    let next: number | null = null;
    switch (e.key) {
      case "ArrowRight":
      case "ArrowUp":
        next = base + small;
        break;
      case "ArrowLeft":
      case "ArrowDown":
        next = base - small;
        break;
      case "PageUp":
        next = base + 20;
        break;
      case "PageDown":
        next = base - 20;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = 100;
        break;
    }
    if (next === null) return;
    e.preventDefault();
    set(next);
  };

  const fromPointer = (clientX: number) => {
    const r = stageRef.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return;
    set(((clientX - r.left) / r.width) * 100);
  };

  const hasPins = pins.length > 0;
  const alt = "Mobile screenshot of your website as loaded by PageSpeed Insights";

  return (
    <section
      aria-labelledby="xray-heading"
      data-xray={kind}
      className="xray-rack bg-dark p-4 text-dark-ink sm:p-5 print:border-2 print:border-ink print:bg-white print:text-black"
    >
      <h2 id="xray-heading" className="font-display text-2xl font-extrabold leading-tight tracking-tight text-white print:text-black">
        X-ray of your phone page
      </h2>
      {isDemo && (
        <p className="mt-2 border-2 border-dashed border-pending-d p-2 text-sm font-semibold text-pending-d">
          Local development demo: a Lighthouse run of this app itself, not a clinic.
        </p>
      )}
      <p className="xray-instructions mt-2 max-w-prose text-sm print:hidden">
        {kind === "full"
          ? "Drag the divider or use the arrow keys to compare the original page with the highlighted elements. Scroll inside the image to explore."
          : "This is the page as the test loaded it."}
      </p>

      <div className={hasPins ? "mt-3 border-2 border-dark-line print:hidden" : "mt-3 border-2 border-dark-line"}>
        {kind === "full" && width && height ? (
          <div className="xray-window max-h-[75vh] overflow-y-auto overscroll-contain bg-dark-2" style={{ touchAction: "pan-y" }}>
            <div ref={stageRef} className="relative select-none" style={{ aspectRatio: `${width} / ${height}` }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route as stored; next/image would re-encode it */}
              <img src={src} width={width} height={height} alt={alt} draggable={false} loading="eager" decoding="async" className="absolute inset-0 size-full" />
              <div
                ref={layerRef}
                aria-hidden="true"
                data-testid="xray-layer"
                className="xray-layer absolute inset-0 bg-dark-2"
                style={{ clipPath: `inset(0 0 0 ${value}%)` }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt="" draggable={false} className="xray-dim absolute inset-0 size-full opacity-60 grayscale invert" />
                {outlines.map((o, i) => (
                  <div
                    key={`o${i}`}
                    data-outline=""
                    className="absolute border-2 border-accent-d"
                    style={{ left: `${o.x * 100}%`, top: `${o.y * 100}%`, width: `${o.w * 100}%`, height: `${o.h * 100}%` }}
                  />
                ))}
              </div>
              {/* Pins sit outside the clipped layer so they stay visible wherever the divider is. */}
                {pins.map((p) => (
                  <div
                    key={p.n}
                    data-pin={p.n}
                    aria-hidden="true"
                    className="pointer-events-none absolute grid size-6 place-items-center rounded-full border-2 border-dark bg-accent-d text-xs font-extrabold text-dark print:text-white"
                    style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                  >
                    {p.n}
                  </div>
                ))}
              <div
                ref={handleRef}
                role="slider"
                tabIndex={0}
                aria-label="X-ray divider"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={value}
                aria-valuetext={valueText(value)}
                data-testid="xray-divider"
                className="xray-handle group absolute inset-y-0 -ml-[22px] w-11 cursor-ew-resize outline-none print:hidden"
                style={{ left: `${value}%`, touchAction: "none" }}
                onKeyDown={onKeyDown}
                onPointerDown={(e) => {
                  interrupt();
                  dragging.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  fromPointer(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (dragging.current) fromPointer(e.clientX);
                }}
                onPointerUp={(e) => {
                  dragging.current = false;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
                }}
                onPointerCancel={() => {
                  dragging.current = false;
                }}
              >
                <span aria-hidden="true" className="absolute inset-y-0 left-[21px] w-0.5 bg-accent-d" />
                <span aria-hidden="true" className="sticky top-[24vh] mx-auto grid size-11 place-items-center rounded-full border-2 border-dark bg-accent-d text-dark group-focus-visible:shadow-[0_0_0_3px_#fff,0_0_0_6px_#0a0c0d] group-focus-visible:outline-2 group-focus-visible:outline-offset-4 group-focus-visible:outline-transparent">
                  <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square">
                    <path d="M9 7l-5 5 5 5M15 7l5 5-5 5" />
                  </svg>
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="xray-window max-h-[75vh] overflow-y-auto bg-dark-2" style={{ touchAction: "pan-y" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={alt} loading="eager" decoding="async" className="block h-auto w-full" />
          </div>
        )}
      </div>

      <p className="mt-2 max-w-prose text-sm text-unknown-d print:text-black">
        Screenshot and outlines come from the Google PageSpeed Insights (Lighthouse) lab test of the mobile page. The outlines mark elements the test pointed at, not everything on the page.
        {note ? ` ${note}` : ""}
      </p>

      {hasPins && (
        <div className="mt-5">
          <h3 className="font-display text-lg font-extrabold text-white print:text-black">Pinned on the page</h3>
          <ul className="m-0 mt-1 list-none divide-y divide-dark-line p-0">
            {pins.map((p) => (
              <li key={p.n} className="avoid-break">
                {width && height && (
                  <div className="relative hidden h-28 w-72 overflow-hidden print:block" aria-hidden="true">
                    {/* Print a strip at the measured location instead of splitting a tall image across pages. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt="" className="absolute w-full" style={{ top: 32 - p.y * 288 * height / width }} />
                    <span className="absolute top-8 border-2 border-accent-d" style={{
                      left: `${p.x * 100}%`, width: `${p.w * 100}%`, height: Math.min(78, p.h * 288 * height / width),
                    }} />
                  </div>
                )}
                <StepButton stopId={p.stopId}>
                  <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-d text-xs font-extrabold text-dark print:text-white">
                    {p.n}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold text-white print:text-black">
                      <span className="sr-only">Pin {p.n}: </span>
                      {p.label}
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                      {p.title}
                      <StatusChip state={p.state} onDark className="text-xs" />
                    </span>
                  </span>
                </StepButton>
              </li>
            ))}
          </ul>
        </div>
      )}

      {notFound.length > 0 && (
        <div className="xray-tray mt-5 border-2 border-dashed border-dark-line p-3" data-testid="notfound-tray">
          <h3 className="font-display text-lg font-extrabold text-white print:text-black">Not found on the page</h3>
          <p className="mt-1 max-w-prose text-sm">
            Our check found a problem here, but it has no place on the screenshot (for example, something missing from the page code). These are listed, not pinned.
          </p>
          <ul className="m-0 mt-1 list-none divide-y divide-dark-line p-0">
            {notFound.map((n) => (
              <li key={n.title}>
                <StepButton stopId={n.stopId}>
                  <span className="min-w-0 font-semibold text-white print:text-black">
                    {n.title}
                    <span className="ml-2 inline-block align-middle">
                      <StatusChip state={n.state} onDark className="text-xs" />
                    </span>
                  </span>
                </StepButton>
              </li>
            ))}
          </ul>
        </div>
      )}

      {unverified.length > 0 && (
        <div className="xray-tray mt-4 border-2 border-dashed border-dark-line p-3" data-testid="unverified-group">
          <h3 className="font-display text-lg font-extrabold text-white print:text-black">Could not verify</h3>
          <p className="mt-1 max-w-prose text-sm">We could not confirm these. That is not the same as a problem or as something missing.</p>
          <ul className="m-0 mt-1 list-none divide-y divide-dark-line p-0">
            {unverified.map((n) => (
              <li key={n.title}>
                <StepButton stopId={n.stopId}>
                  <span className="min-w-0 font-semibold text-white print:text-black">
                    {n.title}
                    <span className="ml-2 inline-block align-middle">
                      <StatusChip state={n.state} onDark className="text-xs" />
                    </span>
                  </span>
                </StepButton>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
