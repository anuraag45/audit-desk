// Run: npm run seed-admin   (loads .env.local via tsx --env-file)
// The ONLY way an admin account is created. There is no signup route.
import path from "node:path";
import { connectDb, disconnectDb } from "../src/lib/db";
import { getEnv } from "../src/lib/env";
import { upsertAdmin, writePasswordToEnvFile } from "../src/lib/admin-seed";

async function main() {
  const email = getEnv().ADMIN_EMAIL;
  if (!email) throw new Error("ADMIN_EMAIL is not set in .env.local");
  const envFile = path.resolve(process.cwd(), ".env.local");
  await connectDb();
  const password = await upsertAdmin(email);
  // Password goes to the gitignored .env.local only, never to the console.
  writePasswordToEnvFile(envFile, password);
  console.log(`Admin ${email} seeded. Password written to .env.local (ADMIN_PASSWORD).`);
  await disconnectDb();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
