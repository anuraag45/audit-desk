import crypto from "node:crypto";
import fs from "node:fs";
import { hashPassword } from "@/lib/auth";
import { User } from "@/models/User";

// Create or update the single admin. Returns the generated password so the
// caller can store it; this function itself never logs or prints it.
export async function upsertAdmin(email: string): Promise<string> {
  const password = crypto.randomBytes(18).toString("base64url");
  await User.updateOne(
    { email: email.toLowerCase().trim() },
    { $set: { passwordHash: await hashPassword(password) } },
    { upsert: true },
  );
  return password;
}

// Put ADMIN_PASSWORD into a gitignored env file, replacing any old value.
export function writePasswordToEnvFile(file: string, password: string) {
  const lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n") : [];
  const kept = lines.filter((l) => !l.startsWith("ADMIN_PASSWORD=") && l !== "");
  kept.push(`ADMIN_PASSWORD=${password}`);
  fs.writeFileSync(file, kept.join("\n") + "\n", { mode: 0o600 });
}
