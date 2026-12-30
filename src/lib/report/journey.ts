// Pure logic for the four-stop "journey" shown on the report (Search, Land, Trust, Book).
// No React, no clock, no network: the caller passes the age of the audit in.
// RULE (same as the checks): "unknown" never becomes "fail".

// The speed request starts right after the audit is saved and ends within 60 s (PSI times out at 45 s).
// Still pending after this long means it was never finished (tab closed, function killed...).
export const SPEED_STALL_MS = 3 * 60 * 1000;

export type CheckLike = {
  id: string;
  status: "pass" | "fail" | "unknown";
  evidence: string;
  recommendation: string;
  service: string;
};

export type StopId = "search" | "land" | "trust" | "book";
export type StopState = "pass" | "fail" | "unknown" | "pending";
export type SpeedPhase = "pending" | "stalled" | "settled";

export const STOPS: readonly { id: StopId; label: string; checks: readonly string[] }[] = [
  { id: "search", label: "Search", checks: ["meta", "crawl"] },
  { id: "land", label: "Land", checks: ["speed"] },
  { id: "trust", label: "Trust", checks: ["schema"] },
  { id: "book", label: "Book", checks: ["contact"] },
];

export const CHECK_TITLES: Record<string, string> = {
  meta: "Page title and description",
  crawl: "Crawling and indexing",
  schema: "Business structured data",
  speed: "Mobile speed",
  contact: "Ways to contact the clinic",
};

export const SPEED_PENDING_TEXT = "The speed test is running separately and can take up to a minute. This page updates by itself.";
export const SPEED_STALLED_TEXT = "The speed test did not finish, so there is no speed result in this report. Ask us to run it again.";

/** pending = still inside the window, stalled = pending for longer than SPEED_STALL_MS, settled = done or failed. */
export function speedPhase(speedState: string | undefined, ageMs: number): SpeedPhase {
  if (speedState !== "pending") return "settled";
  return ageMs > SPEED_STALL_MS ? "stalled" : "pending";
}

export type CheckView = {
  id: string;
  title: string;
  state: StopState;
  evidence: string;
  recommendation: string;
  service: string;
  /** Advice is only shown for checks with a verified result that is not a pass. */
  showAdvice: boolean;
};

/** One check as it should be displayed. A missing check (undefined) is unknown, never pass. */
export function checkView(id: string, check: CheckLike | undefined, phase: SpeedPhase): CheckView {
  const title = CHECK_TITLES[id] ?? id;
  if (id === "speed" && phase === "pending") {
    return { id, title, state: "pending", evidence: SPEED_PENDING_TEXT, recommendation: "", service: "", showAdvice: false };
  }
  if (id === "speed" && phase === "stalled") {
    return { id, title, state: "unknown", evidence: SPEED_STALLED_TEXT, recommendation: "", service: "", showAdvice: false };
  }
  if (!check) {
    return { id, title, state: "unknown", evidence: "No result was saved for this check.", recommendation: "", service: "", showAdvice: false };
  }
  return {
    id,
    title,
    state: check.status,
    evidence: check.evidence,
    recommendation: check.recommendation,
    service: check.service,
    showAdvice: check.status !== "pass",
  };
}

/** fail beats pending beats unknown beats pass. */
export function combine(states: StopState[]): StopState {
  if (states.includes("fail")) return "fail";
  if (states.includes("pending")) return "pending";
  if (states.includes("unknown") || states.length === 0) return "unknown";
  return "pass";
}

export type StopView = {
  id: StopId;
  label: string;
  state: StopState;
  problem: string;
  checks: CheckView[];
};

// Plain words for a visitor of the report: no "SEO", "schema" or "meta".
const PROBLEM: Record<StopId, Record<StopState, string>> = {
  search: {
    pass: "Search engines can read your page and your listing text.",
    fail: "Search engines may show a missing or unclear listing for your clinic, or may be told to stay away.",
    unknown: "We could not confirm how your clinic appears when people search for it.",
    pending: "We are still checking how your clinic appears when people search for it.",
  },
  land: {
    pass: "Your page loads quickly enough on a phone.",
    fail: "In our phone speed test your page loaded slowly, so it may feel slow to open on a phone.",
    unknown: "We could not measure how fast your page loads on a phone.",
    pending: "The phone speed test is still running.",
  },
  trust: {
    pass: "Basic facts about your clinic can be read by search engines.",
    fail: "Search engines cannot read basic facts about your clinic, such as its name and address, in a form they can use.",
    unknown: "We could not confirm that search engines can read basic facts about your clinic.",
    pending: "We are still checking the basic facts about your clinic.",
  },
  book: {
    pass: "A visitor can find a way to phone or contact you.",
    fail: "A visitor may not find an easy way to phone or contact you.",
    unknown: "We could not confirm that a visitor can find a way to phone or contact you.",
    pending: "We are still checking how a visitor can contact you.",
  },
};

export function buildStops(checks: CheckLike[], phase: SpeedPhase): StopView[] {
  return STOPS.map((s) => {
    const views = s.checks.map((id) => checkView(id, checks.find((c) => c.id === id), phase));
    const state = combine(views.map((v) => v.state));
    return { id: s.id, label: s.label, state, problem: PROBLEM[s.id][state], checks: views };
  });
}

/** The stop to open first: the first failing stop, else the first unknown, else none. */
export function initialOpenStop(stops: StopView[]): StopId | null {
  return (stops.find((s) => s.state === "fail") ?? stops.find((s) => s.state === "unknown"))?.id ?? null;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export type Summary = { kind: StopState; headline: string; subtext: string };

/** Headline and one plain sentence for the 10-second test. */
export function journeySummary(stops: StopView[]): Summary {
  const failing = stops.filter((s) => s.state === "fail").map((s) => s.label);
  const unknown = stops.filter((s) => s.state === "unknown").map((s) => s.label);
  const pending = stops.filter((s) => s.state === "pending").map((s) => s.label);
  if (failing.length > 0) {
    const headline =
      failing.length === 1
        ? `Your website has a break at the ${failing[0]} step.`
        : `Your website has breaks at the ${joinNames(failing)} steps.`;
    const rest = unknown.length + pending.length;
    const issues = stops.flatMap((stop) => stop.checks.filter((c) => c.state === "fail").map((c) => c.title.toLowerCase()));
    const subtext =
      `Start by reviewing ${joinNames(issues)}.` +
      (rest > 0 ? ` We could not yet confirm ${rest === 1 ? "one other step" : `${rest} other steps`}, which is not the same as a problem.` : "");
    return { kind: "fail", headline, subtext };
  }
  if (pending.length > 0) {
    return {
      kind: "pending",
      headline: "We are still checking your website.",
      subtext: `The ${joinNames(pending)} step is still being measured. This page updates by itself.`,
    };
  }
  if (unknown.length > 0) {
    return {
      kind: "unknown",
      headline: `We could not confirm the ${joinNames(unknown)} ${unknown.length === 1 ? "step" : "steps"}.`,
      subtext: "Could not verify does not mean there is a problem. We found no breaks in the steps we could check.",
    };
  }
  return {
    kind: "pass",
    headline: "We found no breaks in the four steps we checked.",
    subtext: "Search, Land, Trust and Book all looked fine to our automated check.",
  };
}
