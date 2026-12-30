"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { StatusChip } from "@/components/report/status-chip";
import { selectedSummary, toEnquiryPayload, toggleSelected, type FixOption } from "@/lib/report/fix-plan";

const INPUT = "mt-1 block min-h-11 w-full border-2 border-ink bg-paper px-3 py-2 text-base outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent";

/** Fix plan: tick the fixes you want, send ONE enquiry. With no fixes it is a plain contact form. */
export default function FixPlan({ slug, options }: { slug: string; options: FixOption[] }) {
  const uid = useId();
  const [selected, setSelected] = useState<string[]>([]);
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");
  const hasFixes = options.length > 0;

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (state === "sending") return;
    const form = new FormData(e.currentTarget);
    setState("sending");
    const res = await fetch(`/api/r/${slug}/enquiry`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(toEnquiryPayload(String(form.get("contactName") ?? ""), String(form.get("email") ?? ""), selected, options)),
    }).catch(() => null);
    if (res?.ok) return setState("sent");
    setMessage(res?.status === 429 ? "Too many requests. Please try again later." : "Could not send. Please check the fields and try again.");
    setState("error");
  }

  return (
    <section aria-labelledby={`${uid}-h`} className="mt-10 max-w-3xl border-t-2 border-ink pt-4">
      <h2 id={`${uid}-h`} className="font-display text-2xl font-extrabold tracking-tight">
        {hasFixes ? "Your fix plan" : "Questions about this report?"}
      </h2>

      {hasFixes && (
        <>
          {/* On paper: a plain list of the same fixes. The form below is hidden in print. */}
          <ol className="print-fixes mt-3 hidden list-decimal pl-6 print:block">
            {options.map((o) => (
              <li key={o.id} className="avoid-break mb-2">
                <strong>{o.title}.</strong> {o.fix}
                {o.service && <> Related service: {o.service}.</>}
              </li>
            ))}
          </ol>
        </>
      )}

      {state === "sent" ? (
        <p role="status" className="no-print mt-3 border-2 border-pass p-3 font-semibold text-pass">
          Thank you. We will reply by email.
        </p>
      ) : (
        <form onSubmit={submit} className="no-print mt-3">
          {hasFixes && (
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="max-w-prose text-base">Tick the fixes you would like help with, then send one enquiry. Ticking is optional.</legend>
              <ul className="mt-3 list-none border-t-2 border-ink p-0">
                {options.map((o) => {
                  const id = `${uid}-${o.id}`;
                  return (
                    <li key={o.id} className="border-b-2 border-ink">
                      <label htmlFor={id} className="flex min-h-11 cursor-pointer items-start gap-3 py-3">
                        <Checkbox id={id} checked={selected.includes(o.id)} onCheckedChange={(v) => setSelected((s) => toggleSelected(s, o.id, v === true))} className="mt-0.5" />
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-lg font-extrabold leading-snug">
                            {o.title}
                            <StatusChip state={o.state} />
                          </span>
                          <span className="mt-1 block">{o.fix}</span>
                          {o.service && <span className="mt-1 block text-sm text-ink-soft">Related service: {o.service}</span>}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              <p aria-live="polite" className="mt-3 text-base font-semibold">
                {selectedSummary(selected.length)}
              </p>
            </fieldset>
          )}
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block font-medium">
              Your name
              <input name="contactName" required maxLength={120} autoComplete="name" className={INPUT} />
            </label>
            <label className="block font-medium">
              Email
              <input name="email" type="email" required maxLength={254} autoComplete="email" className={INPUT} />
            </label>
          </div>
          <Button type="submit" disabled={state === "sending"} className="mt-4 w-full sm:w-auto">
            {state === "sending" ? "Sending..." : "Send my enquiry"}
          </Button>
          {state === "error" && (
            <p role="alert" className="mt-3 border-2 border-fail p-3 font-semibold text-fail">
              {message}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
