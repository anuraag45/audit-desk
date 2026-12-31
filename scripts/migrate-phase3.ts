// Run: npm run migrate-phase3            (dry run, changes nothing)
//      npm run migrate-phase3 -- --apply (creates the missing indexes)
// Phase 3 is additive. This only creates indexes for the new fields and collections (audit schedule and
// competitor fields, AuditRun, AuditPage, BeforeAfterShare). It never edits or deletes a document and never
// drops an index. Idempotent.
import { connectDb, disconnectDb } from "../src/lib/db";
import { migratePhase3 } from "../src/lib/migrate-phase3";

async function main() {
  const apply = process.argv.includes("--apply");
  await connectDb();
  const r = await migratePhase3({ apply });
  await disconnectDb();
  for (const m of r.models) console.log(`${m.model}: ${m.missing.length === 0 ? "indexes present" : `${apply ? "created" : "missing"} ${m.missing.join(", ")}`}`);
  console.log(apply ? `Applied. ${r.missingTotal} index(es) created.` : `Dry run (nothing written): ${r.missingTotal} index(es) would be created.`);
  if (!apply && r.missingTotal > 0) console.log("Run again with --apply to create them.");
}

main().catch(() => {
  console.error("Migration failed. Check the database connection.");
  process.exit(1);
});
