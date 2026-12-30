import { hashPassword } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { passwordProblems } from "@/lib/password-policy";
import { User } from "@/models/User";

export type ResetOutcome = { ok: true } | { ok: false; reason: string };

// Owner-only recovery used by scripts/reset-admin-password.ts. Never creates an account, never returns
// or logs the password. Bumps sessionVersion so every existing session is signed out.
export async function resetAdminPassword(input: { email: string | undefined; password: string | undefined; confirmed: boolean }): Promise<ResetOutcome> {
  if (!input.confirmed) return { ok: false, reason: "Refused: pass --confirm to change the admin password." };
  if (!input.email) return { ok: false, reason: "ADMIN_EMAIL is not set." };
  if (!input.password) return { ok: false, reason: "ADMIN_PASSWORD is not set. Put the new password there for this one run." };
  const problems = passwordProblems(input.password);
  if (problems.length) return { ok: false, reason: problems.join(" ") };
  const res = await User.updateOne(
    { email: input.email.toLowerCase().trim() },
    { $set: { passwordHash: await hashPassword(input.password), passwordChangedAt: new Date() }, $inc: { sessionVersion: 1 } },
  );
  if (res.matchedCount === 0) return { ok: false, reason: "No user with ADMIN_EMAIL exists. Run npm run seed-admin first." };
  await logActivity({ action: "account.password_reset_cli", targetType: "user", summary: "Admin password reset from the command line" });
  return { ok: true };
}
