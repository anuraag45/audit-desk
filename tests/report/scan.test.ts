import { describe, expect, it } from "vitest";
import { initialScan, scanReducer, type ScanAction } from "@/lib/report/scan";

const run = (actions: ScanAction[]) => actions.reduce(scanReducer, initialScan());
const row = (s: ReturnType<typeof initialScan>, id: string) => s.rows.find((r) => r.id === id)!;

describe("scan reducer", () => {
  it("starts with five waiting rows and no status", () => {
    const s = initialScan();
    expect(s.rows.map((r) => r.id)).toEqual(["meta", "crawl", "schema", "speed", "contact"]);
    expect(s.rows.every((r) => r.state === "waiting" && r.status === undefined)).toBe(true);
  });

  it("follows events in the order they arrive", () => {
    let s = initialScan();
    s = scanReducer(s, { type: "check", id: "meta", state: "start" });
    expect(row(s, "meta").state).toBe("running");
    expect(row(s, "schema").state).toBe("waiting");
    s = scanReducer(s, { type: "step", step: "page", state: "start" });
    expect(s.steps.page).toBe("running");
    s = scanReducer(s, { type: "step", step: "page", state: "end", ok: true });
    expect(s.steps.page).toBe("done");
    expect(row(s, "meta").state).toBe("running"); // fetch end alone does not finish a check
    s = scanReducer(s, { type: "check", id: "meta", state: "end", status: "pass" });
    expect(row(s, "meta")).toMatchObject({ state: "done", status: "pass" });
  });

  it("no row is done without its end event", () => {
    const s = run([
      { type: "check", id: "meta", state: "start" },
      { type: "check", id: "crawl", state: "start" },
      { type: "step", step: "page", state: "start" },
      { type: "step", step: "page", state: "end", ok: true },
      { type: "step", step: "robots", state: "start" },
      { type: "step", step: "robots", state: "end", ok: true },
      { type: "check", id: "meta", state: "end", status: "fail" },
    ]);
    expect(row(s, "meta").state).toBe("done");
    expect(row(s, "crawl").state).toBe("running");
    expect(row(s, "speed").state).toBe("waiting");
  });

  it("unknown stays unknown and an unreachable fetch is not a failure", () => {
    const s = run([
      { type: "step", step: "page", state: "start" },
      { type: "step", step: "page", state: "end", ok: false },
      { type: "check", id: "meta", state: "end", status: "unknown" },
    ]);
    expect(s.steps.page).toBe("unreachable");
    expect(row(s, "meta")).toMatchObject({ state: "done", status: "unknown" });
  });

  it("speed is independent of the audit events and driven by the speed request", () => {
    let s = run([{ type: "check", id: "meta", state: "end", status: "pass" }]);
    expect(row(s, "speed").state).toBe("waiting");
    s = scanReducer(s, { type: "speed", state: "start" });
    expect(row(s, "speed").state).toBe("running");
    s = scanReducer(s, { type: "speed", state: "end", status: "unknown" });
    expect(row(s, "speed")).toMatchObject({ state: "done", status: "unknown" });
  });

  it("a failed speed request is failed-to-run with no status", () => {
    const s = run([{ type: "speed", state: "start" }, { type: "speed", state: "end", status: null }]);
    expect(row(s, "speed")).toMatchObject({ state: "failed-to-run" });
    expect(row(s, "speed").status).toBeUndefined();
  });

  it("abort marks unfinished audit rows failed-to-run, keeps finished ones and leaves speed alone", () => {
    const s = run([
      { type: "check", id: "meta", state: "start" },
      { type: "check", id: "crawl", state: "start" },
      { type: "check", id: "meta", state: "end", status: "pass" },
      { type: "abort" },
    ]);
    expect(row(s, "meta").state).toBe("done");
    expect(row(s, "crawl").state).toBe("failed-to-run");
    expect(row(s, "schema").state).toBe("waiting");
  });

  it("reset clears every row for the next audit", () => {
    const s = run([{ type: "check", id: "meta", state: "end", status: "fail" }, { type: "reset" }]);
    expect(s).toEqual(initialScan());
  });
});
