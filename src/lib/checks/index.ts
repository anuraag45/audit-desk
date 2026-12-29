// Runs the five checks on already-fetched data. Pure: no network here, the caller fetches.
import { analyseAiCrawlers } from "../ai-crawlers";
import { checkContact } from "./contact";
import { checkCrawl } from "./crawl";
import { checkMeta } from "./meta";
import { checkSchema } from "./schema";
import { checkSpeed } from "./speed";
import type { AuditInput, CheckResult } from "./types";

export function runChecks(input: AuditInput): CheckResult[] {
  return [
    checkMeta(input.page),
    checkCrawl(input),
    checkSchema(input.page),
    checkSpeed(input.psi),
    checkContact(input.page),
  ];
}

export { analyseAiCrawlers };
export { parseRobots } from "./robots";
export type { AuditInput, CheckId, CheckResult, CheckStatus, Fetched, PsiData, Service } from "./types";
