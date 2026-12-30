import { z } from "zod";
import type { Finding } from "./findings";
import { scanText, type GuardContext } from "./guard";

// Validates what the model returned. Anything that does not match is a FAILED generation, never a partial draft.
const oneLineText = (max: number) => z.string().trim().min(1).max(max).refine((s) => !/[\r\n]/.test(s), "must be one line");
const issueSchema = z.object({ id: z.enum(["meta", "crawl", "schema", "speed", "contact"]), text: z.string().trim().min(1).max(400) }).strict();

export const modelOutputSchema = z
  .object({
    subject: oneLineText(120),
    introduction: z.string().trim().min(1).max(900),
    issues: z.array(issueSchema).max(6),
    impact: z.string().trim().max(500).default(""),
    improvements: z.string().trim().max(500).default(""),
    cta: z.string().trim().max(300).default(""),
  })
  .strict();
export type ModelOutput = z.infer<typeof modelOutputSchema>;

export type Validated = { ok: true; output: ModelOutput } | { ok: false; reasons: string[] };

export function validateModelOutput(raw: unknown, findings: Finding[], ctx: GuardContext): Validated {
  const parsed = modelOutputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reasons: ["the reply did not match the expected format"] };
  const out = parsed.data;
  const reasons: string[] = [];
  const known = new Set(findings.map((f) => f.id as string));
  if (ctx.neutral && out.issues.length > 0) reasons.push("listed issues in a neutral introduction");
  for (const i of out.issues) if (!known.has(i.id)) reasons.push(`mentioned the ${i.id} check, which is not a verified issue`);
  if (new Set(out.issues.map((i) => i.id)).size !== out.issues.length) reasons.push("repeated an issue");
  const text = [out.subject, out.introduction, ...out.issues.map((i) => i.text), out.impact, out.improvements, out.cta].join("\n");
  reasons.push(...scanText(text, ctx));
  return reasons.length ? { ok: false, reasons: [...new Set(reasons)] } : { ok: true, output: out };
}
