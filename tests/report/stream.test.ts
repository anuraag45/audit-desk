import { describe, expect, it } from "vitest";
import { BROKEN_STREAM_MESSAGE, readAuditStream, SERVER_ERROR_MESSAGE } from "@/lib/report/stream";

const id = "a".repeat(24);
const slug = "b".repeat(22);
const enc = new TextEncoder();
const body = (chunks: string[], failAfter = false) => {
  let i = 0;
  return new ReadableStream<Uint8Array>({
    pull(c) {
      if (i < chunks.length) c.enqueue(enc.encode(chunks[i++]));
      else if (failAfter) c.error(new Error("network drop"));
      else c.close();
    },
  });
};
const line = (o: object) => JSON.stringify(o) + "\n";

describe("readAuditStream", () => {
  it.each([{}, { id, slug: null }, { id: [id], slug }, { id: "bad", slug }, { id, slug: "../" }])("rejects malformed done %j", async (fields) => {
    expect(await readAuditStream(body([line({ type: "done", ...fields })]), () => {})).toEqual({ kind: "broken" });
  });

  it("forwards events and reports done with id and slug", async () => {
    const seen: string[] = [];
    const out = await readAuditStream(body([line({ type: "step", step: "page", state: "start" }), line({ type: "done", id, slug })]), (e) => seen.push(e.type));
    expect(out).toEqual({ kind: "done", id, slug });
    expect(seen).toEqual(["step"]);
  });

  it("handles a line split across chunks and a final line without newline", async () => {
    const l = JSON.stringify({ type: "done", id, slug });
    const out = await readAuditStream(body([l.slice(0, 7), l.slice(7)]), () => {});
    expect(out).toEqual({ kind: "done", id, slug });
  });

  it("ends without a done line: broken, which is not claimed as 'not saved'", async () => {
    const out = await readAuditStream(body([line({ type: "step", step: "page", state: "start" })]), () => {});
    expect(out).toEqual({ kind: "broken" });
    expect(BROKEN_STREAM_MESSAGE).not.toMatch(/nothing was saved/i);
    expect(BROKEN_STREAM_MESSAGE).toMatch(/could not confirm/i);
  });

  it("a connection error mid-stream is broken, and events before it were delivered", async () => {
    const seen: string[] = [];
    const out = await readAuditStream(body([line({ type: "check", id: "meta", state: "start" })], true), (e) => seen.push(e.type));
    expect(out).toEqual({ kind: "broken" });
    expect(seen).toEqual(["check"]);
  });

  it("a server error line is distinct from a broken stream", async () => {
    const out = await readAuditStream(body([line({ type: "error", message: "x" })]), () => {});
    expect(out).toEqual({ kind: "error" });
    expect(SERVER_ERROR_MESSAGE).not.toBe(BROKEN_STREAM_MESSAGE);
  });

  it("skips damaged lines instead of throwing", async () => {
    const out = await readAuditStream(body(["{not json\n", line({ type: "done", id, slug })]), () => {});
    expect(out.kind).toBe("done");
  });
});
