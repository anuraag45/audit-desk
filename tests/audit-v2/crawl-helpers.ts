// Labelled FIXTURE sites for the crawler tests. Pages are served by a fake fetchFn, so the real fetchSafe
// is never involved here (tests/audit-v2/crawl-fetchsafe.test.ts proves the default path is fetchSafe).
import { FetchError, type FetchResult } from "@/lib/fetcher";

export const html = (title: string, links: string[] = [], extra = "") =>
  `<!doctype html><html lang="en"><head><title>${title}</title><meta name="description" content="Description of ${title}"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><h1>${title}</h1>${links.map((l) => `<a href="${l}">link ${l}</a>`).join("")}${extra}</body></html>`;

export type Page = { status?: number; type?: string; body: string; finalUrl?: string };
export type Site = Record<string, Page | FetchError>;

export function fakeSite(site: Site) {
  const calls: string[] = [];
  const fn = async (url: string): Promise<FetchResult> => {
    calls.push(url);
    const p = site[url];
    if (p instanceof Error) throw p;
    if (!p) return { finalUrl: url, status: 404, contentType: "text/html", body: "not found", redirects: [], xRobotsTag: [] };
    return { finalUrl: p.finalUrl ?? url, status: p.status ?? 200, contentType: p.type ?? "text/html; charset=utf-8", body: p.body, redirects: [], xRobotsTag: [] };
  };
  return { fn, calls };
}

export const ORIGIN = "https://clinic.example.test";
