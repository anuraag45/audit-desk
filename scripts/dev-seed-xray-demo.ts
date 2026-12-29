// Run: npm run dev-seed-xray-demo   (loads .env.local via tsx --env-file)
//
// LOCAL VISUAL QA ONLY. Inserts one audit so the X-ray viewer can be looked at while no real clinic
// screenshot exists (PageSpeed Insights returns HTTP 429 without an API key).
//  - psi = extractStoredPsi() of a REAL Lighthouse 13.9.1 run of this app (docs/lighthouse/report-mobile.json):
//    real screenshot, real element rectangles. Nothing is drawn or invented.
//  - checks = the real check functions. The speed check reads that same Lighthouse run. The other
//    checks read the test fixtures in tests/checks/fixtures (a deliberately bad page and a robots.txt that
//    blocks all), so the demo has a real "fail" without a position to show the Not found tray.
//  - The real speed check passes for this Lighthouse run, so no pin would be drawn. To look at pins,
//    pass --pretend-speed-fails: it overwrites ONLY the speed status with "fail" and starts the evidence with
//    "DEV DEMO OVERRIDE". That is a deliberate fake for visual QA, visible in the report, never the default.
//  - The business name starts with "DEV DEMO"; the report labels it as a local demo.
//  - Refuses to run unless MONGODB_URI points at 127.0.0.1 or localhost. Not imported by the app.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { connectDb, disconnectDb } from "../src/lib/db";
import { getEnv } from "../src/lib/env";
import { runChecks } from "../src/lib/checks";
import { extractStoredPsi } from "../src/lib/psi";
import { Audit } from "../src/models/Audit";

const DEMO_SLUG = "DEVDEMOxray_localonly1"; // 22 characters, valid for slugSchema
const DEMO_NAME = "DEV DEMO (local Lighthouse run of this app, not a clinic)";

export function isLocalMongo(uri: string): boolean {
  try {
    const m = /^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/.exec(uri);
    if (!m || uri.startsWith("mongodb+srv")) return false;
    const hosts = m[1].split(",").map((h) => h.replace(/:\d+$/, "").replace(/^\[|\]$/g, ""));
    return hosts.length > 0 && hosts.every((h) => h === "127.0.0.1" || h === "localhost" || h === "::1");
  } catch {
    return false;
  }
}

async function main() {
  const uri = getEnv().MONGODB_URI;
  if (!isLocalMongo(uri)) throw new Error("Refusing to run: MONGODB_URI is not a local (127.0.0.1 / localhost) database.");
  const root = process.cwd();
  const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
  const lhr = JSON.parse(read("docs/lighthouse/report-mobile.json"));
  const psiResponse = { lighthouseResult: lhr };
  const psi = extractStoredPsi(psiResponse);
  if (!psi?.fullPageScreenshot) throw new Error("docs/lighthouse/report-mobile.json has no full-page screenshot");

  const checks = runChecks({
    page: { ok: true, status: 200, body: read("tests/checks/fixtures/bad-page.html"), xRobotsTag: [] },
    robots: { ok: true, status: 200, body: read("tests/checks/fixtures/robots-block-all.txt") },
    sitemap: { ok: false, reason: "not fetched in the demo" },
    sitemapDeclared: false,
    psi: { ok: true, json: psiResponse },
  });

  if (process.argv.includes("--pretend-speed-fails")) {
    const speed = checks.find((c) => c.id === "speed")!;
    speed.status = "fail";
    speed.evidence = `DEV DEMO OVERRIDE (the real result was pass): ${speed.evidence}`;
  }

  await connectDb();
  await Audit.deleteOne({ slug: DEMO_SLUG });
  await Audit.create({
    slug: DEMO_SLUG,
    url: "http://localhost:3100/",
    finalUrl: "http://localhost:3100/",
    businessName: DEMO_NAME,
    checks,
    status: "complete",
    speedState: "done",
    aiCrawlers: null,
    psi,
  });
  console.log(`Seeded ${checks.map((c) => `${c.id}=${c.status}`).join(" ")}`);
  console.log(`Open /r/${DEMO_SLUG}`);
  await disconnectDb();
}

// Only run when executed directly (tsx scripts/dev-seed-xray-demo.ts), never when imported by a test.
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
