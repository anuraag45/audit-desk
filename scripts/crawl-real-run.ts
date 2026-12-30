// Run: npx tsx scripts/crawl-real-run.ts <host>   (default woodlanddentalcarefl.com)
// Real-site regression for the phase 3 crawler: ONE site, limited crawl of at most 3 pages. Requests go
// through the protected fetchSafe (robots.txt, at most one sitemap, at most 3 pages = at most 5 requests).
// Nothing is submitted, no form is touched, no PageSpeed call. The database is an in-memory MongoDB.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { MongoMemoryServer } from "mongodb-memory-server";
import { connectDb, disconnectDb } from "../src/lib/db";
import { createRun, processRun, readRun } from "../src/lib/audit-v2/crawl";
import { fetchSafe } from "../src/lib/fetcher";
import { pagesView } from "../src/lib/audit-v2/pages-view";
import { Audit } from "../src/models/Audit";
import { AuditPage } from "../src/models/AuditPage";
import { AuditRun } from "../src/models/AuditRun";

async function main() {
  const host = process.argv[2] ?? "woodlanddentalcarefl.com";
  const mongo = await MongoMemoryServer.create();
  await connectDb(mongo.getUri());
  await Promise.all([Audit.init(), AuditRun.init(), AuditPage.init()]);
  const root = `https://${host}/`;
  const audit = await Audit.create({ url: root, finalUrl: root, businessName: `Regression ${host}`, status: "complete" });
  const requests: string[] = [];
  const fetchFn = (u: string) => {
    requests.push(u);
    return fetchSafe(u);
  };
  const started = Date.now();
  const made = await createRun({ auditId: audit._id, rootUrl: root, mode: "crawl", maxPages: 3 });
  if (!made.ok) throw new Error(made.error);
  let calls = 0;
  for (;;) {
    calls++;
    const r = await processRun(audit._id, { fetchFn });
    if (r.done || r.locked || calls > 5) break;
  }
  const view = pagesView(await readRun(audit._id));
  const out = { host, ranAt: new Date().toISOString(), ms: Date.now() - started, requests, calls, view };
  writeFileSync(path.join("docs/clinic-live", `crawl-${host}.json`), JSON.stringify(out, null, 2) + "\n");
  console.log(`requests (${requests.length}):`, requests.join(", "));
  console.log("run:", JSON.stringify(view.run));
  for (const p of view.pages) console.log(p.state.padEnd(8), p.url, "|", p.title, "| issues:", p.issues.map((i) => `${i.id}:${i.status}`).join(","), p.reason);
  console.log("duplicates:", JSON.stringify(view.duplicates));
  await disconnectDb();
  await mongo.stop();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
