// Reads the NDJSON audit stream from POST /api/audits. Pure of React so it can be tested.
// Outcomes:
//  - "done":   the server sent the final line, the audit is saved.
//  - "error":  the server said it failed; nothing was confirmed saved.
//  - "broken": the stream ended or dropped without a final line. The server may still have saved
//              the audit, so the caller must not claim either way.
export type StreamOutcome = { kind: "done"; id: string; slug: string } | { kind: "error" } | { kind: "broken" };

export const BROKEN_STREAM_MESSAGE = "We could not confirm the audit was saved. Check the audit list before trying again, to avoid a duplicate.";
export const SERVER_ERROR_MESSAGE = "The audit failed on the server. Try again.";

export async function readAuditStream(body: ReadableStream<Uint8Array>, onEvent: (event: { type: string; [k: string]: unknown }) => void): Promise<StreamOutcome> {
  let outcome: StreamOutcome = { kind: "broken" };
  const handle = (line: string) => {
    let ev: { type?: unknown; [k: string]: unknown };
    try {
      ev = JSON.parse(line);
    } catch {
      return; // a damaged line is skipped, never guessed at
    }
    if (!ev || typeof ev.type !== "string") return;
    if (ev.type === "done") outcome = { kind: "done", id: String(ev.id), slug: String(ev.slug) };
    else if (ev.type === "error") outcome = { kind: "error" };
    else onEvent(ev as { type: string });
  };
  try {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (value) buf += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) handle(line);
      }
      if (done) break;
    }
    const rest = buf.trim();
    if (rest) handle(rest);
  } catch {
    // keep whatever outcome was reached before the drop
  }
  return outcome;
}
