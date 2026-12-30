// Run: npm run reset-admin-password -- --confirm
// Owner-only recovery. There is no email service on the free tier and, on purpose, no HTTP recovery endpoint.
// Needs shell access to the machine that holds .env.local. The new password is read from ADMIN_PASSWORD
// (set it for this run only), is never accepted as an argument and is never printed.
import { connectDb, disconnectDb } from "../src/lib/db";
import { getEnv } from "../src/lib/env";
import { resetAdminPassword } from "../src/lib/admin-reset";

async function main() {
  const confirmed = process.argv.includes("--confirm");
  // Refuse before touching the database.
  if (!confirmed) {
    console.error("Refused: pass --confirm to change the admin password.");
    process.exit(2);
  }
  await connectDb();
  const result = await resetAdminPassword({ email: getEnv().ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD, confirmed });
  await disconnectDb();
  if (!result.ok) {
    console.error(result.reason);
    process.exit(1);
  }
  console.log("Admin password changed. Every existing session was signed out.");
}

main().catch(() => {
  console.error("Reset failed. Check the database connection and .env.local.");
  process.exit(1);
});
