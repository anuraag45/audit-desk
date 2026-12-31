// Run: npm run migrate-lead-statuses            (dry run, changes nothing)
//      npm run migrate-lead-statuses -- --apply (writes)
// Adds source "enquiry" and a first statusHistory entry to leads saved before phase 2, and an "Enquiry received" note for enquiry leads without one. Never rewrites a
// status, never overwrites an existing value, idempotent. Back up the database before --apply.
import { connectDb, disconnectDb } from "../src/lib/db";
import { migrateLeadStatuses } from "../src/lib/migrate-lead-statuses";

async function main() {
  const apply = process.argv.includes("--apply");
  await connectDb();
  const r = await migrateLeadStatuses({ apply });
  await disconnectDb();
  console.log(`${apply ? "Applied" : "Dry run (nothing written)"}: scanned ${r.scanned}, ${apply ? "updated" : "would update"} ${r.changed}.`);
  console.log(`Fields: source ${r.fields.source}, statusHistory ${r.fields.statusHistory}.`);
  console.log(`"Enquiry received" notes: ${apply ? "added" : "would add"} ${r.communications}.`);
  if (r.unknownStatus.length) console.log(`Left untouched (unknown status): ${r.unknownStatus.map((u) => `${u.id}=${u.status}`).join(", ")}`);
  if (!apply) console.log("Run again with --apply to write these changes.");
}

main().catch(() => {
  console.error("Migration failed. Check the database connection.");
  process.exit(1);
});
