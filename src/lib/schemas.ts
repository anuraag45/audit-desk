import { z } from "zod";
import { urlSchema } from "@/lib/fetcher/validate-url";
import { CHECK_IDS } from "@/lib/report/check-ids";

// Every external input is parsed with Zod before use. Max lengths stop huge payloads
// (bcrypt also only reads the first 72 bytes).
export const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(200),
});

// ---- audits ----
export const VERTICALS = ["dental", "other"] as const;

// Staff types the business name; we never take it from the fetched page (that content is untrusted).
export const createAuditSchema = z.object({
  // Same syntactic rules as the fetcher (http/https, ports 80/443, no credentials, no internal names).
  url: urlSchema,
  businessName: z.string().trim().min(1).max(120),
  vertical: z.enum(VERTICALS).default("dental"),
  // Owner confirmed "Audit anyway" after a duplicate warning.
  allowDuplicate: z.boolean().optional(),
});

// Mongo ObjectId as 24 hex chars. mongoose.isValidObjectId also accepts any 12-char string, so use a regex.
export const objectIdSchema = z.string().regex(/^[a-f0-9]{24}$/i);

// Audit.slug = 16 random bytes in base64url = exactly 22 chars. Rejecting anything else
// before touching the database keeps junk requests off Mongo.
export const slugSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/);

export { CHECK_IDS };

// Public form: only what we need to reply. Limits stop oversized payloads.
export const enquirySchema = z.object({
  contactName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  checkIds: z.array(z.enum(CHECK_IDS)).max(CHECK_IDS.length).default([]),
});

// ---- leads ----
export const LEAD_STATUS_VALUES = ["new", "contacted", "replied", "won", "lost"] as const;

export const leadsQuerySchema = z.object({
  status: z.enum(LEAD_STATUS_VALUES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

// At least one field, so an empty PATCH is a 400 and not a silent no-op.
export const leadPatchSchema = z
  .object({
    status: z.enum(LEAD_STATUS_VALUES).optional(),
    notes: z.string().max(2000).optional(),
  })
  .strict()
  .refine((v) => v.status !== undefined || v.notes !== undefined, { message: "Nothing to update" });

// ---- audits list and actions (phase 1) ----
const oneOf = <T extends readonly [string, ...string[]]>(values: T) => z.enum(values).optional().catch(undefined);

// Invalid filter values fall back to "not set" so a stale bookmark never produces an error page.
export const AUDIT_SORTS = ["createdAt", "businessName", "speedScore", "failCount"] as const;
export const auditListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).catch(1).default(1),
  pageSize: z.coerce.number().int().catch(20).transform((n) => ([10, 20, 50].includes(n) ? n : 20)).default(20),
  q: z.string().trim().max(100).catch("").default(""),
  status: oneOf(["pending", "complete", "failed"] as const),
  speed: oneOf(["pending", "done", "failed"] as const),
  type: oneOf(VERTICALS),
  from: z.string().max(10).optional(),
  to: z.string().max(10).optional(),
  sort: z.enum(AUDIT_SORTS).catch("createdAt").default("createdAt"),
  order: z.enum(["asc", "desc"]).catch("desc").default("desc"),
  archived: z.enum(["active", "archived", "all"]).catch("active").default("active"),
});
export type AuditListQuery = z.infer<typeof auditListQuerySchema>;

export const auditPatchSchema = z
  .object({
    businessName: z.string().trim().min(1).max(120).optional(),
    vertical: z.enum(VERTICALS).optional(),
    privateNotes: z.string().max(5000).optional(),
    archived: z.boolean().optional(),
    alsoRevoke: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" })
  .refine((v) => v.alsoRevoke === undefined || v.archived === true, { message: "alsoRevoke only applies when archiving" });

export const auditDeleteSchema = z.object({ confirmName: z.string().max(200) }).strict();

export const auditBulkSchema = z
  .object({ action: z.enum(["archive", "restore"]), ids: z.array(objectIdSchema).min(1).max(50), alsoRevoke: z.boolean().optional() })
  .strict();

export const duplicateQuerySchema = z.object({ url: z.string().trim().min(1).max(2048) });
