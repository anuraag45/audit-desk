import { readFileSync } from "node:fs";
import path from "node:path";
import { parseHtml } from "@/lib/checks/html";
import { runHtmlChecks, toHtmlPage, type Ctx, type HtmlCheckDef, type PageResult } from "@/lib/audit-v2/define";
import type { RichCheck } from "@/lib/audit-v2/types";

export const NOW = new Date("2026-12-30T12:00:00.000Z");
export const ctx: Ctx = { now: NOW };
export const fx = (name: string) => readFileSync(path.join(__dirname, "fixtures", name), "utf8");
export const pageOf = (name: string, finalUrl = "https://www.brightsmile.example/"): PageResult => ({ ok: true, ...toHtmlPage(parseHtml(fx(name)), finalUrl) });
export const runDefs = (defs: HtmlCheckDef[], name: string, finalUrl?: string) => runHtmlChecks(defs, pageOf(name, finalUrl), ctx);
export const byId = (list: RichCheck[], id: string): RichCheck => {
  const c = list.find((x) => x.id === id);
  if (!c) throw new Error(`no check ${id}`);
  return c;
};
export const statuses = (list: RichCheck[]) => Object.fromEntries(list.map((c) => [c.id, c.status]));
