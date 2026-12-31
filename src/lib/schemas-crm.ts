import { z } from "zod";
import { isValidTimeZone } from "@/lib/agency";
import { COMM_CHANNELS, COMM_DIRECTIONS, COMM_ENTITIES, FOLLOW_UP_TYPES, LEAD_STATUSES, PROSPECT_PRIORITIES, PROSPECT_SOURCES, PROSPECT_STATUSES } from "@/lib/crm-constants";
import { objectIdSchema } from "@/lib/schemas";

// Zod schemas for prospects, leads, follow-ups and communications (phase 2). Every private route parses with these.

const text = (max: number) => z.string().trim().max(max);
const pageSizeSchema = z.coerce.number().int().catch(20).transform((n) => ([10, 20, 50].includes(n) ? n : 20)).default(20);
const pageSchema = z.coerce.number().int().min(1).max(10000).catch(1).default(1);
const oneOf = <T extends readonly [string, ...string[]]>(values: T) => z.enum(values).optional().catch(undefined);
const currency = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code");
const email = z.string().trim().toLowerCase().email().max(254);
const emptyToUndef = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (v === "" || v === null ? undefined : v), s.optional());

// ---- prospects ----
export const PROSPECT_SORTS = ["createdAt", "businessName", "lastContactedAt", "nextFollowUpAt", "estimatedValue", "priority"] as const;

export const prospectListQuerySchema = z.object({
  page: pageSchema,
  pageSize: pageSizeSchema,
  q: z.string().trim().max(100).catch("").default(""),
  status: oneOf(PROSPECT_STATUSES),
  priority: oneOf(PROSPECT_PRIORITIES),
  source: oneOf(PROSPECT_SOURCES),
  tag: z.string().trim().max(30).catch("").default(""),
  country: z.string().trim().max(80).catch("").default(""),
  hasFollowUp: z.enum(["yes", "no"]).optional().catch(undefined),
  archived: z.enum(["active", "archived", "all"]).catch("active").default("active"),
  sort: z.enum(PROSPECT_SORTS).catch("createdAt").default("createdAt"),
  order: z.enum(["asc", "desc"]).catch("desc").default("desc"),
});
export type ProspectListQuery = z.infer<typeof prospectListQuerySchema>;

const prospectFields = {
  businessName: text(120).min(1),
  website: text(300),
  contactName: text(120),
  email: z.union([z.literal(""), email]),
  phone: text(40),
  whatsapp: text(40),
  city: text(80),
  country: text(80),
  industry: text(80),
  source: z.enum(PROSPECT_SOURCES),
  status: z.enum(PROSPECT_STATUSES),
  priority: z.enum(PROSPECT_PRIORITIES),
  tags: z.array(text(30).min(1)).max(10),
  notes: z.string().max(5000),
  estimatedValue: z.number().min(0).max(1e12).nullable(),
  currency: z.union([z.literal(""), currency]),
};

export const prospectCreateSchema = z
  .object({ ...prospectFields, confirmDuplicate: z.boolean().optional() })
  .partial()
  .required({ businessName: true })
  .strict();

export const prospectPatchSchema = z
  .object({ ...prospectFields, archived: z.boolean(), confirmDuplicate: z.boolean() })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });

export const prospectDeleteSchema = z.object({ confirmName: text(120), cascade: z.boolean().optional() }).strict();
export const fromAuditSchema = z.object({ auditId: objectIdSchema }).strict();

// ---- leads ----
export const leadCreateSchema = z
  .object({
    businessName: emptyToUndef(text(120)),
    contactName: emptyToUndef(text(120)),
    email: z.union([z.literal(""), email]).optional(),
    phone: emptyToUndef(text(40)),
    whatsapp: emptyToUndef(text(40)),
    notes: z.string().max(2000).optional(),
    dealValue: z.number().min(0).max(1e12).optional(),
    currency: emptyToUndef(currency),
    owner: emptyToUndef(text(80)),
    auditId: emptyToUndef(objectIdSchema),
    status: z.enum(LEAD_STATUSES).optional(),
  })
  .strict()
  .refine((v) => !!(v.businessName || v.contactName), { message: "Enter a business or contact name" })
  .refine((v) => !!(v.email || v.phone || v.whatsapp), { message: "Enter an email, phone or WhatsApp number" })
  .refine((v) => v.dealValue === undefined || !!v.currency, { message: "Choose a currency for the deal value" });

// Extends the phase 1 patch (status, notes). Still strict, still refuses an empty body.
export const leadPatchFullSchema = z
  .object({
    status: z.enum(LEAD_STATUSES),
    statusNote: text(300),
    notes: z.string().max(2000),
    businessName: text(120),
    contactName: text(120),
    email: z.union([z.literal(""), email]),
    phone: text(40),
    whatsapp: text(40),
    dealValue: z.number().min(0).max(1e12).nullable(),
    currency: z.union([z.literal(""), currency]),
    owner: text(80),
    archived: z.boolean(),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });

export const leadDeleteSchema = z.object({ confirmName: text(120) }).strict();

export const leadMergeSchema = z
  .object({ targetId: objectIdSchema, sourceId: objectIdSchema, keepValueFrom: z.enum(["target", "source"]).optional() })
  .strict()
  .refine((v) => v.targetId !== v.sourceId, { message: "Choose two different leads" });

// ---- communications ----
export const communicationCreateSchema = z
  .object({
    entityType: z.enum(COMM_ENTITIES),
    entityId: objectIdSchema,
    direction: z.enum(COMM_DIRECTIONS),
    channel: z.enum(COMM_CHANNELS),
    subject: text(200).optional(),
    body: z.string().max(5000).optional(),
    at: z.coerce.date().optional(),
  })
  .strict()
  .refine((v) => !!(v.subject || v.body), { message: "Write what happened" });

export const communicationQuerySchema = z.object({ entityType: z.enum(COMM_ENTITIES), entityId: objectIdSchema, limit: z.coerce.number().int().min(1).max(100).catch(50).default(50) });

// ---- follow-ups ----
export const FOLLOW_UP_VIEWS = ["overdue", "today", "upcoming", "completed"] as const;

const timeZoneSchema = z.string().trim().max(64).refine(isValidTimeZone, { message: "Unknown time zone" });
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
const when = { date: dateStr, time: timeStr, timeZone: timeZoneSchema.optional() };

export const followUpListQuerySchema = z.object({
  view: z.enum(FOLLOW_UP_VIEWS).catch("overdue").default("overdue"),
  page: pageSchema,
  pageSize: pageSizeSchema,
});

export const followUpCreateSchema = z
  .object({
    ...when,
    type: z.enum(FOLLOW_UP_TYPES).default("email"),
    note: text(500).default(""),
    prospectId: emptyToUndef(objectIdSchema),
    leadId: emptyToUndef(objectIdSchema),
    auditId: emptyToUndef(objectIdSchema),
  })
  .strict()
  .refine((v) => !!(v.prospectId || v.leadId || v.auditId), { message: "Link the follow-up to a prospect, lead or audit" });

export const followUpActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("complete"), log: text(1000).optional() }).strict(),
  z.object({ action: z.literal("cancel") }).strict(),
  // Snooze by 1, 3 or 7 days from now, or until a custom date and time.
  z
    .object({ action: z.literal("snooze"), days: z.union([z.literal(1), z.literal(3), z.literal(7)]).optional(), date: dateStr.optional(), time: timeStr.optional(), timeZone: timeZoneSchema.optional() })
    .strict()
    .refine((v) => v.days !== undefined || (!!v.date && !!v.time), { message: "Choose 1, 3 or 7 days, or a date and time" }),
  z.object({ action: z.literal("reschedule"), ...when, note: text(500).optional(), type: z.enum(FOLLOW_UP_TYPES).optional() }).strict(),
]);

// ---- CSV import ----
const importTarget = z.enum(["prospects", "leads"]);
const mappingSchema = z.record(z.string().max(40), z.number().int().min(0).max(49).nullable());
// The file travels as text in JSON. 2.1 MB of characters leaves room for the escaping the JSON adds.
const csvText = z.string().min(1).max(2_100_000);
export const importPreviewSchema = z.object({ target: importTarget, csv: csvText, mapping: mappingSchema.optional() }).strict();
export const importCommitSchema = z.object({ target: importTarget, csv: csvText, mapping: mappingSchema, confirm: z.literal(true), expectedRows: z.number().int().min(1).max(1000) }).strict();
export const importTemplateQuery = z.object({ target: importTarget });
