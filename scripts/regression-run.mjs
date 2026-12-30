// Run: start the fixture server (npx tsx scripts/e2e-server.ts 3150 27600), then node scripts/regression-run.mjs http://127.0.0.1:3150
// Real-site regression through the real app pipeline against an isolated in-memory database (never production).
// Per site: one POST /api/audits (home page, robots.txt, sitemap) and one POST /api/audits/:id/extended (home page and
// its http:// form). No PageSpeed call. Nothing is submitted to the sites. Output: docs/clinic-live/phase3-<host>.json
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:3150");
assert(["127.0.0.1", "localhost"].includes(base.hostname), "local server only");
const h = { "Content-Type": "application/json", Origin: base.origin, "x-forwarded-for": "10.7.7.7" };
const call = async (p, body, extra = {}) => {
  const r = await fetch(new URL(p, base), { method: body ? "POST" : "GET", body: body && JSON.stringify(body), headers: { ...h, ...extra }, redirect: "error" });
  if (!r.ok) throw new Error(`${p} HTTP ${r.status}`);
  return r;
};
const login = await call("/api/auth/login", { email: "e2e@example.test", password: "e2e-fixture-password-123456" });
h.cookie = login.headers.get("set-cookie").split(";")[0];
for (const [site, name] of [["delandsmiles.com", "DeLand Smiles"], ["woodlanddentalcarefl.com", "Woodland Dental Care"], ["battendental.com", "Batten Dental"]]) {
  const t0 = performance.now();
  const r = await call("/api/audits", { url: "https://" + site, businessName: name, allowDuplicate: true }, { accept: "application/x-ndjson" });
  const events = (await r.text()).trim().split("\n").map((l) => JSON.parse(l));
  const auditMs = Math.round(performance.now() - t0);
  const done = events.at(-1);
  assert.equal(done.type, "done");
  const t1 = performance.now();
  const ext = await (await call(`/api/audits/${done.id}/extended`, {})).json();
  const extMs = Math.round(performance.now() - t1);
  const audit = await (await call(`/api/audits/${done.id}`)).json();
  const out = { site, ranAt: new Date().toISOString(), auditMs, extMs, events: events.length, speedState: audit.speedState, finalUrl: audit.finalUrl, checks: audit.checks, score: ext.score, requests: ext.requests, extended: ext.extended };
  writeFileSync(`docs/clinic-live/phase3-${site}.json`, JSON.stringify(out, null, 2) + "\n");
  console.log(site, "audit", auditMs, "ms; extended", extMs, "ms; requests", ext.requests, "score", ext.score?.value, "coverage", ext.score?.coverage, "speedState", audit.speedState);
  console.log(audit.checks.map((c) => c.id + "=" + c.status).join(" "));
  for (const c of ext.extended) console.log("  ", c.status.padEnd(14), c.id.padEnd(26), c.severity ?? "-", c.evidence.slice(0, 110));
  await new Promise((r) => setTimeout(r, 3000));
}
