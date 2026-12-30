// One password rule for the settings form and the owner CLI: 12 to 72 UTF-8 bytes (bcrypt reads only 72).
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX_BYTES = 72;

export function passwordProblems(next: string, current?: string): string[] {
  const out: string[] = [];
  const bytes = new TextEncoder().encode(next).length;
  if (next.length < PASSWORD_MIN) out.push(`Use at least ${PASSWORD_MIN} characters.`);
  if (bytes > PASSWORD_MAX_BYTES) out.push(`Use at most ${PASSWORD_MAX_BYTES} bytes (long non-Latin passwords count more than one byte per character).`);
  if (current !== undefined && next === current) out.push("The new password must be different from the current one.");
  return out;
}

// Text hint for the form: length and variety only. Not a guarantee, and never colour alone.
export function passwordStrength(pw: string): { label: "Too short" | "Fair" | "Good" | "Strong"; detail: string } {
  if (pw.length < PASSWORD_MIN) return { label: "Too short", detail: `${pw.length} of ${PASSWORD_MIN} characters` };
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (pw.length >= 16 && kinds >= 3) return { label: "Strong", detail: "Long and varied" };
  if (kinds >= 3 || pw.length >= 20) return { label: "Good", detail: "Long enough, mixed characters" };
  return { label: "Fair", detail: "Add numbers, capitals or symbols, or make it longer" };
}
