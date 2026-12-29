import { describe, expect, it } from "vitest";
import {
  STOPS,
  SPEED_STALL_MS,
  buildStops,
  combine,
  initialOpenStop,
  journeySummary,
  speedPhase,
  type CheckLike,
  type StopState,
} from "@/lib/report/journey";

const IDS = ["meta", "crawl", "schema", "speed", "contact"];
const mk = (id: string, status: CheckLike["status"]): CheckLike => ({ id, status, evidence: `${id} evidence`, recommendation: `${id} fix`, service: "SEO" });
const all = (status: CheckLike["status"]) => IDS.map((id) => mk(id, status));
const state = (checks: CheckLike[], id: string, phase: "pending" | "stalled" | "settled" = "settled") =>
  buildStops(checks, phase).find((s) => s.id === id)!.state;

describe("stop mapping", () => {
  it("maps every check id to exactly one stop", () => {
    for (const id of IDS) expect(STOPS.filter((s) => s.checks.includes(id))).toHaveLength(1);
    expect(STOPS.flatMap((s) => s.checks).sort()).toEqual([...IDS].sort());
    expect(STOPS.map((s) => s.label)).toEqual(["Search", "Land", "Trust", "Book"]);
  });
});

describe("stop state precedence", () => {
  it("combine: fail > pending > unknown > pass", () => {
    const cases: [StopState[], StopState][] = [
      [["pass", "pass"], "pass"],
      [["pass", "unknown"], "unknown"],
      [["unknown", "fail"], "fail"],
      [["pending", "unknown"], "pending"],
      [["fail", "pending"], "fail"],
    ];
    for (const [input, out] of cases) expect(combine(input)).toBe(out);
  });

  it("fail beats unknown inside one stop (Search = meta + crawl)", () => {
    const checks = [mk("meta", "unknown"), mk("crawl", "fail"), mk("schema", "pass"), mk("speed", "pass"), mk("contact", "pass")];
    expect(state(checks, "search")).toBe("fail");
  });

  it("unknown stays unknown and never becomes fail", () => {
    const checks = all("unknown");
    for (const s of buildStops(checks, "settled")) expect(s.state).toBe("unknown");
  });

  it("a stop with a missing check result is unknown, not pass", () => {
    const checks = all("pass").filter((c) => c.id !== "contact");
    expect(state(checks, "book")).toBe("unknown");
    expect(state([], "search")).toBe("unknown");
    // one of two Search checks missing: still not pass
    expect(state(all("pass").filter((c) => c.id !== "meta"), "search")).toBe("unknown");
  });

  it("speed is pending inside the window and unknown (stalled wording) after it", () => {
    const checks = all("unknown");
    expect(state(checks, "land", "pending")).toBe("pending");
    const stalled = buildStops(checks, "stalled").find((s) => s.id === "land")!;
    expect(stalled.state).toBe("unknown");
    expect(stalled.checks[0].evidence).toContain("did not finish");
    const pend = buildStops(checks, "pending").find((s) => s.id === "land")!;
    expect(pend.checks[0].evidence).toContain("running separately");
    expect(pend.checks[0].evidence).not.toBe("speed evidence");
  });

  it("pending speed does not hide a real failure elsewhere", () => {
    const checks = all("pass").map((c) => (c.id === "crawl" ? mk("crawl", "fail") : c.id === "speed" ? mk("speed", "unknown") : c));
    expect(state(checks, "search", "pending")).toBe("fail");
  });

  it("a pass is only shown as pass when the check passed", () => {
    expect(buildStops(all("pass"), "settled").map((s) => s.state)).toEqual(["pass", "pass", "pass", "pass"]);
  });

  it("advice is only attached to verified non-pass checks", () => {
    const stops = buildStops([mk("meta", "pass"), mk("crawl", "fail"), mk("schema", "unknown"), mk("speed", "unknown"), mk("contact", "pass")], "pending");
    const flat = stops.flatMap((s) => s.checks);
    expect(flat.find((c) => c.id === "meta")!.showAdvice).toBe(false);
    expect(flat.find((c) => c.id === "crawl")!.showAdvice).toBe(true);
    expect(flat.find((c) => c.id === "schema")!.showAdvice).toBe(true);
    expect(flat.find((c) => c.id === "speed")!.showAdvice).toBe(false);
  });
});

describe("speedPhase", () => {
  it("keeps the 3 minute stall rule", () => {
    expect(SPEED_STALL_MS).toBe(180_000);
    expect(speedPhase("pending", 10_000)).toBe("pending");
    expect(speedPhase("pending", SPEED_STALL_MS)).toBe("pending");
    expect(speedPhase("pending", SPEED_STALL_MS + 1)).toBe("stalled");
    expect(speedPhase("done", 1e9)).toBe("settled");
    expect(speedPhase("failed", 0)).toBe("settled");
    expect(speedPhase(undefined, 0)).toBe("settled");
  });
});

describe("initialOpenStop", () => {
  it("first failing stop, else first unknown, else none", () => {
    const failLand = buildStops([mk("meta", "unknown"), mk("crawl", "pass"), mk("schema", "pass"), mk("speed", "fail"), mk("contact", "pass")], "settled");
    expect(initialOpenStop(failLand)).toBe("land"); // fail wins over the earlier unknown Search
    const unk = buildStops([mk("meta", "pass"), mk("crawl", "pass"), mk("schema", "unknown"), mk("speed", "pass"), mk("contact", "unknown")], "settled");
    expect(initialOpenStop(unk)).toBe("trust");
    expect(initialOpenStop(buildStops(all("pass"), "settled"))).toBeNull();
  });
});

describe("journeySummary", () => {
  const sum = (checks: CheckLike[], phase: "pending" | "stalled" | "settled" = "settled") => journeySummary(buildStops(checks, phase));
  const with1 = (id: string, status: CheckLike["status"]) => all("pass").map((c) => (c.id === id ? mk(id, status) : c));

  it("names the single failing stop", () => {
    const s = sum(with1("speed", "fail"));
    expect(s.kind).toBe("fail");
    expect(s.headline).toBe("Your website has a break at the Land step.");
  });

  it("names ALL failing stops", () => {
    const checks = all("pass").map((c) => (["crawl", "speed", "contact"].includes(c.id) ? mk(c.id, "fail") : c));
    expect(sum(checks).headline).toBe("Your website has breaks at the Search, Land and Book steps.");
    const two = all("pass").map((c) => (["meta", "schema"].includes(c.id) ? mk(c.id, "fail") : c));
    expect(sum(two).headline).toBe("Your website has breaks at the Search and Trust steps.");
  });

  it("a fail plus an unknown mentions the unknown without calling it a problem", () => {
    const checks = all("pass").map((c) => (c.id === "crawl" ? mk("crawl", "fail") : c.id === "contact" ? mk("contact", "unknown") : c));
    const s = sum(checks);
    expect(s.headline).toBe("Your website has a break at the Search step.");
    expect(s.subtext).toContain("one other step");
    expect(s.subtext).toContain("not the same as a problem");
  });

  it("only unknown: never says break", () => {
    const s = sum(with1("speed", "unknown"));
    expect(s.kind).toBe("unknown");
    expect(s.headline).toBe("We could not confirm the Land step.");
    expect(`${s.headline} ${s.subtext}`).not.toMatch(/\bbreaks?\b.*\bat\b/i);
    expect(s.subtext).toContain("does not mean there is a problem");
  });

  it("pending", () => {
    const s = sum(with1("speed", "unknown"), "pending");
    expect(s.kind).toBe("pending");
    expect(s.headline).toBe("We are still checking your website.");
  });

  it("all pass", () => {
    const s = sum(all("pass"));
    expect(s.kind).toBe("pass");
    expect(s.headline).toBe("We found no breaks in the four steps we checked.");
  });

  it("headline-level text has no jargon and no money, traffic or revenue wording", () => {
    const cases = [all("pass"), all("unknown"), all("fail"), with1("speed", "fail")];
    const texts = cases.flatMap((c) => {
      const stops = buildStops(c, "settled");
      const s = journeySummary(stops);
      return [s.headline, s.subtext, ...stops.map((x) => x.problem)];
    });
    texts.push(sum(all("unknown"), "pending").headline);
    for (const t of texts) {
      expect(t).not.toMatch(/\bseo\b|schema|meta|json-ld|\$|price|revenue|traffic|money|rank/i);
    }
  });

  it("a slow Land stop does not claim measured visitor behaviour", () => {
    const land = buildStops(with1("speed", "fail"), "settled").find((s) => s.id === "land")!;
    expect(land.problem).toContain("may feel slow to open on a phone");
    expect(land.problem).not.toMatch(/visitors|leave|bounce|lose/i);
  });
});
