// Check: meta (page title and meta description). Service: SEO.
//
// THRESHOLDS ARE A CONVENTION, NOT A GOOGLE RULE. Google's docs (read 2026-12-29) say:
//   https://developers.google.com/search/docs/appearance/title-link
//     "there's no limit on how long a <title> element can be", the title link "is truncated ... as
//     needed, typically to fit the device width". Avoid vague or overly long titles.
//   https://developers.google.com/search/docs/appearance/snippet
//     "There's no limit on how long a meta description can be, but the snippet is truncated ...
//     typically to fit the device width", and Google may ignore the description anyway.
// Because truncation depends on pixel width, the usual SEO rule of thumb is used here:
//   title 10 to 60 characters, description 70 to 160 characters.
// Under 10 / 70 is too short to say anything; over 60 / 160 is likely to be cut off in results.
// The wording in the report says "may be cut off", never that a length changes any ranking.
import { looksJsRendered, metaContent, pageProblem, parseHtml, titleText } from "./html";
import type { CheckResult, Fetched } from "./types";
import { JS_CAVEAT } from "./types";

export const TITLE_MIN = 10;
export const TITLE_MAX = 60;
export const DESC_MIN = 70;
export const DESC_MAX = 160;

export function checkMeta(page: Fetched): CheckResult {
  const base = { id: "meta", service: "SEO" } as const;
  const problem = pageProblem(page);
  if (problem || !page.ok) {
    return { ...base, status: "unknown", evidence: `We could not check the title and description because ${problem}.`, recommendation: "Re-run the audit later, or check the page by hand." };
  }
  const doc = parseHtml(page.body);
  const title = titleText(doc) ?? "";
  const desc = metaContent(doc, "description") ?? "";

  const problems: string[] = [];
  const range = (what: string, s: string, min: number, max: number) => {
    if (s.length === 0) problems.push(`${what} not found by our crawler`);
    else if (s.length < min) problems.push(`${what} is short (${s.length} characters, suggested ${min} to ${max})`);
    else if (s.length > max) problems.push(`${what} is long (${s.length} characters, suggested ${min} to ${max}) and may be cut off in search results`);
  };
  range("Title", title, TITLE_MIN, TITLE_MAX);
  range("Meta description", desc, DESC_MIN, DESC_MAX);

  if (problems.length === 0) {
    return { ...base, status: "pass", evidence: `Title is ${title.length} characters and meta description is ${desc.length} characters, both within the suggested ranges.`, recommendation: "Keep titles and descriptions specific to each page." };
  }

  // A tag that is MISSING from raw HTML of a script-built shell may exist after JavaScript runs.
  // Present-but-badly-sized tags are real, so they stay a fail even on a shell.
  const onlyMissing = problems.every((p) => p.endsWith("not found by our crawler"));
  if (onlyMissing && looksJsRendered(doc)) {
    return { ...base, status: "unknown", evidence: `${problems.join("; ")}. The page sends almost no content without JavaScript. ${JS_CAVEAT}`, recommendation: "Check the rendered page by hand, and consider server-rendering the title and description." };
  }
  return {
    ...base,
    status: "fail",
    evidence: `${problems.join("; ")}. ${JS_CAVEAT}`,
    recommendation: `Write a specific title (${TITLE_MIN} to ${TITLE_MAX} characters) naming the practice and town, and a description (${DESC_MIN} to ${DESC_MAX} characters) that says what a patient can do on the page.`,
  };
}
