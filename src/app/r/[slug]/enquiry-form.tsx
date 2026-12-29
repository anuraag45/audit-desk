"use client";

import { useState } from "react";

type Option = { id: string; label: string };

export default function EnquiryForm({ slug, options }: { slug: string; options: Option[] }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setState("sending");
    const res = await fetch(`/api/r/${slug}/enquiry`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contactName: form.get("contactName"),
        email: form.get("email"),
        checkIds: form.getAll("checkIds"),
      }),
    }).catch(() => null);
    if (res?.ok) return setState("sent");
    setMessage(res?.status === 429 ? "Too many requests. Please try again later." : "Could not send. Please check the fields and try again.");
    setState("error");
  }

  if (state === "sent") return <p role="status">Thank you. We will reply by email.</p>;

  return (
    <form onSubmit={submit} className="mt-3 space-y-3">
      {options.length > 0 && (
        <fieldset>
          <legend className="text-sm">Which results would you like to talk about? (optional)</legend>
          {options.map((o) => (
            <label key={o.id} className="mt-1 flex items-center gap-2">
              <input type="checkbox" name="checkIds" value={o.id} /> {o.label}
            </label>
          ))}
        </fieldset>
      )}
      <label className="block">
        Your name
        <input name="contactName" required maxLength={120} className="mt-1 block w-full rounded border p-2" />
      </label>
      <label className="block">
        Email
        <input name="email" type="email" required maxLength={254} className="mt-1 block w-full rounded border p-2" />
      </label>
      <button disabled={state === "sending"} className="rounded px-4 py-2 text-white" style={{ background: "var(--accent)" }}>
        {state === "sending" ? "Sending..." : "Send"}
      </button>
      {state === "error" && <p role="alert">{message}</p>}
    </form>
  );
}
