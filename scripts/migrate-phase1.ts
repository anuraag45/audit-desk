// Run: npm run migrate-phase1            (dry run, changes nothing)
//      npm run migrate-phase1 -- --apply (writes)
// Backfills failCount/passCount/unknownCount, normalizedUrl/host and speedScore on audits saved before
// phase 1. Idempotent and never overwrites an existing value. Back up the database before --apply.
import { connectDb, disconnectDb } from "../src/lib/db";
import { migratePhase1 } from "../src/lib/migrate-phase1";

async function main() {
  const apply = process.argv.includes("--apply");
  await connectDb();
  const r = await migratePhase1({ apply });
  await disconnectDb();
  console.log(`${apply ? "Applied" : "Dry run (nothing written)"}: scanned ${r.scanned}, ${apply ? "updated" : "would update"} ${r.changed}.`);
  console.log(`Fields: counts ${r.fields.counts}, normalizedUrl ${r.fields.normalizedUrl}, speedScore ${r.fields.speedScore}.`);
  if (!apply) console.log("Run again with --apply to write these changes.");
}

main().catch(() => {
  console.error("Migration failed. Check the database connection.");
  process.exit(1);
});
