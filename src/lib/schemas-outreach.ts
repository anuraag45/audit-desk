import { z } from "zod";
import { LENGTHS, SERVICE_FOCUS, TONES } from "@/lib/outreach/constants";
import { objectIdSchema } from "@/lib/schemas";
import { TEMPLATE_CATEGORIES, TEMPLATE_VARIABLES, unknownVariables } from "@/lib/templates/variables";

// Zod schemas for templates, suppression, outreach drafts and compliance actions (phase 2, part B).

const text = (max: number) => z.string().trim().max(max);
const optionalEmail = z.union([z.literal(""), z.string().trim().toLowerCase().email().max(254)]);
const oneLine = (max: number) => text(max).refine((s) => !/[\r\n]/.test(s), "Use one line");

// ---- templates ----
const noUnknownVariables = (field: string) => (v: string, ctx: z.RefinementCtx) => {
  const bad = unknownVariables(v);
  if (bad.length) ctx.addIssue({ code: "custom", message: `${field} uses unknown variables: ${bad.map((b) => `{{${b}}}`).join(", ")}. Allowed: ${TEMPLATE_VARIABLES.map((n) => `{{${n}}}`).join(", ")}.` });
};

export const templateInputSchema = z
  .object({
    name: text(80).min(1),
    category: z.enum(TEMPLATE_CATEGORIES),
    subject: oneLine(200).superRefine(noUnknownVariables("The subject")),
    body: z.string().max(5000).superRefine(noUnknownVariables("The body")),
  })
  .strict();
export const templatePatchSchema = z
  .object({ name: text(80).min(1), category: z.enum(TEMPLATE_CATEGORIES), subject: oneLine(200).superRefine(noUnknownVariables("The subject")), body: z.string().max(5000).superRefine(noUnknownVariables("The body")), isDefault: z.boolean() })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });
export const templateCategoryQuery = z.object({ category: z.enum(TEMPLATE_CATEGORIES).optional().catch(undefined) });

// ---- suppression ----
export const suppressionCreateSchema = z
  .object({ type: z.enum(["email", "domain"]), value: text(254).min(1), note: text(300).optional() })
  .strict();
export const suppressionDeleteSchema = z.object({ id: objectIdSchema }).strict();

// ---- compliance actions ----
export const optOutSchema = z.object({ includeDomain: z.boolean().default(true) }).strict();
export const eraseSchema = z.object({ confirmName: text(120), includeDomain: z.boolean().default(true) }).strict();

// ---- outreach ----
const settingsFields = {
  tone: z.enum(TONES).default("professional"),
  length: z.enum(LENGTHS).default("medium"),
  service: z.enum(SERVICE_FOCUS).default("any"),
  cta: text(300).default(""),
  includeLink: z.boolean().default(true),
  neutral: z.boolean().default(false),
  // "follow_up" writes a follow-up from the recorded history of a prospect or lead.
  kind: z.enum(["outreach", "follow_up"]).default("outreach"),
};

export const generateSchema = z
  .object({
    auditId: objectIdSchema,
    prospectId: objectIdSchema.optional(),
    leadId: objectIdSchema.optional(),
    recipientName: oneLine(120).default(""),
    recipientEmail: optionalEmail.default(""),
    senderName: oneLine(120).default(""),
    agencyName: oneLine(120).default(""),
    signature: text(500).default(""),
    ...settingsFields,
    // "template" never calls Gemini. "gemini" needs a configured key.
    mode: z.enum(["template", "gemini"]).default("template"),
    templateId: objectIdSchema.optional(),
    continueAnyway: z.boolean().default(false),
  })
  .strict();
export type GenerateInput = z.infer<typeof generateSchema>;

const sectionsSchema = z
  .object({
    greeting: text(200),
    introduction: text(1200),
    issues: z.array(text(400)).max(8),
    impact: text(800),
    improvements: text(800),
    reportLink: text(2048),
    cta: text(400),
    signature: text(500),
  })
  .strict();

export const draftSaveSchema = z
  .object({
    auditId: objectIdSchema,
    prospectId: objectIdSchema.optional(),
    leadId: objectIdSchema.optional(),
    recipientName: oneLine(120).default(""),
    recipientEmail: optionalEmail.default(""),
    settings: z.object({ ...settingsFields, templateId: objectIdSchema.optional() }).strict(),
    subject: oneLine(200).min(1),
    sections: sectionsSchema.nullable(),
    // Used only when sections is null (a draft built from a saved template): the full text including the footer.
    body: z.string().max(5000).default(""),
    footer: text(1000),
    source: z.enum(["gemini", "template"]),
    model: text(80).default(""),
    issueIds: z.array(z.enum(["meta", "crawl", "schema", "speed", "contact"])).max(5).default([]),
  })
  .strict();
export type DraftSaveInput = z.infer<typeof draftSaveSchema>;

export const draftPatchSchema = z
  .object({ recipientName: oneLine(120), recipientEmail: optionalEmail, subject: oneLine(200).min(1), sections: sectionsSchema.nullable(), body: z.string().max(5000) })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });

export const draftApproveSchema = z.object({ acknowledgeFlags: z.boolean().default(false), reviewed: z.literal(true) }).strict();
export const draftContactedSchema = z.object({ confirmSent: z.literal(true) }).strict();

export const draftListQuery = z.object({
  auditId: objectIdSchema.optional().catch(undefined),
  prospectId: objectIdSchema.optional().catch(undefined),
  leadId: objectIdSchema.optional().catch(undefined),
});

// ---- outreach settings ----
export const outreachSettingsSchema = z
  .object({
    optOutLine: text(300).min(10, "Write at least a short sentence").refine((v) => !/[\r\n]/.test(v), "Use one line"),
    recentContactDays: z.number().int().min(1, "Use 1 to 90 days").max(90, "Use 1 to 90 days"),
  })
  .strict();
