// HTML helpers built on parse5 (MIT licence, the WHATWG-spec HTML parser that jsdom also uses).
// WHY a real parser: regexes break on attribute order, quotes, comments and CDATA-like tricks.
// parse5 only builds a tree from the text. It never runs scripts or loads anything, which is
// what we need when reading untrusted pages.
import { parse } from "parse5";
import type { DefaultTreeAdapterMap } from "parse5";
import type { Fetched } from "./types";

type Node = DefaultTreeAdapterMap["node"];
export type El = DefaultTreeAdapterMap["element"];

export type Doc = { root: Node };

export function parseHtml(html: string): Doc {
  return { root: parse(html) };
}

function isElement(n: Node): n is El {
  return "tagName" in n;
}

function children(n: Node): Node[] {
  if ("content" in n && n.nodeName === "template") return []; // template contents are inert
  return "childNodes" in n ? n.childNodes : [];
}

/** All elements under a document or element, in document order, optionally filtered by tag name. */
export function findAll(scope: Doc | El, tag?: string): El[] {
  const out: El[] = [];
  const walk = (n: Node) => {
    if (isElement(n) && (!tag || n.tagName === tag)) out.push(n);
    for (const c of children(n)) walk(c);
  };
  walk("root" in scope ? scope.root : scope);
  return out;
}

export function attr(el: El, name: string): string | undefined {
  return el.attrs.find((a) => a.name === name)?.value;
}

export function textOf(el: El): string {
  let s = "";
  const walk = (n: Node) => {
    if (n.nodeName === "#text" && "value" in n) s += n.value;
    for (const c of children(n)) walk(c);
  };
  walk(el);
  return s;
}

const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

/** Visible text length: body text without script/style/noscript/template. */
function visibleTextLength(doc: Doc): number {
  const body = findAll(doc, "body")[0];
  if (!body) return 0;
  let len = 0;
  const skip = new Set(["script", "style", "noscript", "template"]);
  const walk = (n: Node) => {
    if (isElement(n) && skip.has(n.tagName)) return;
    if (n.nodeName === "#text" && "value" in n) len += collapse(n.value).length;
    for (const c of children(n)) walk(c);
  };
  walk(body);
  return len;
}

/**
 * Heuristic: is this probably an empty shell that scripts fill in later (React/Vue/Wix style)?
 * True when the server sent almost no visible text but did send scripts. In that case a "missing"
 * tag may only be missing from the raw HTML, so callers return unknown instead of fail.
 * 200 characters is our own cut-off: a real page has far more, a shell has a loading message.
 */
export function looksJsRendered(doc: Doc): boolean {
  const hasScripts = findAll(doc, "script").some((s) => attr(s, "src") || textOf(s).trim());
  return hasScripts && visibleTextLength(doc) < 200;
}

export function metaContent(doc: Doc, name: string): string | undefined {
  const m = findAll(doc, "meta").find((e) => (attr(e, "name") ?? "").toLowerCase() === name);
  const c = m && attr(m, "content");
  return c === undefined ? undefined : collapse(c);
}

export function titleText(doc: Doc): string | undefined {
  const t = findAll(doc, "title")[0];
  return t ? collapse(textOf(t)) : undefined;
}

/**
 * If the page cannot be audited from its HTML, say why (caller returns unknown).
 * Only 2xx counts. 403/429/5xx can be our crawler being blocked or a bad moment, and a 404 on the
 * address we were given means there is no page to judge, so none of these may become fail.
 */
export function pageProblem(page: Fetched): string | null {
  if (!page.ok) return `the page could not be fetched (${page.reason})`;
  if (page.status < 200 || page.status >= 300) return `the page answered with HTTP ${page.status}`;
  return null;
}
