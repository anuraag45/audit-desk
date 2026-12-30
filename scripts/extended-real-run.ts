// Run: npx tsx scripts/extended-real-run.ts
// Real-site regression for the phase 3 extended checks. Per site: ONE homepage request plus ONE
// request to its http:// form, both through the protected fetchSafe (3 sites = 6 requests). Reads the
// stored phase 2 audit record in docs/clinic-live/ for the legacy checks. Submits nothing, no PSI call.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { runExtendedChecks, scoreAudit } from "../src/lib/audit-v2/run";
import { toRichChecks } from "../src/lib/audit-v2/adapter";

const SITES = ["delandsmiles.com", "woodlanddentalcarefl.com", "battendental.com"];

async function main() {
  for (const host of SITES) {
    const stored = JSON.parse(readFileSync(path.join("docs/clinic-live", `${host}.json`), "utf8")).audit;
    const url = stored.finalUrl || stored.url;
    const run = await runExtendedChecks({ url });
    const legacy = { checks: stored.checks, createdAt: stored.createdAt, psi: null };
    const score = scoreAudit(legacy, run.checks);
    const out = { host, url, ranAt: new Date().toISOString(), requests: run.requests, fetchedOk: run.fetchedOk, score, legacy: toRichChecks(legacy), extended: run.checks };
    writeFileSync(path.join("docs/clinic-live", `extended-${host}.json`), JSON.stringify(out, null, 2) + "\n");
    console.log(`\n== ${host} (${url}) requests=${run.requests} fetchedOk=${run.fetchedOk} score=${score.value} coverage=${score.coverage} measured=${score.measured} unknown=${score.unknown} n/a=${score.notApplicable}`);
    for (const c of run.checks) console.log(`${c.status.padEnd(14)} ${c.id.padEnd(26)} ${c.severity ?? "-"}  ${c.evidence.slice(0, 150)}`);
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
