import { z } from "zod";
import { urlSchema } from "@/lib/fetcher/validate-url";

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
});

// Mongo ObjectId as 24 hex chars. mongoose.isValidObjectId also accepts any 12-char string, so use a regex.
export const objectIdSchema = z.string().regex(/^[a-f0-9]{24}$/i);

// Audit.slug = 16 random bytes in base64url = exactly 22 chars. Rejecting anything else
// before touching the database keeps junk requests off Mongo.
export const slugSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/);

export const CHECK_IDS = ["meta", "crawl", "schema", "speed", "contact"] as const;

// Public form: only what we need to reply. Limits stop oversized payloads.
export const enquirySchema = z.object({
  contactName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  checkIds: z.array(z.enum(CHECK_IDS)).max(CHECK_IDS.length).default([]),
});
