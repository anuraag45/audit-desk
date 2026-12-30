import { logActivity } from "@/lib/activity";
import { DEFAULT_LIMITS, CsvError, parseCsv, restoreCell, startsWithFormula, writeCsv } from "@/lib/csv";
import { LEAD_STATUSES, PROSPECT_PRIORITIES } from "@/lib/crm-constants";
import { leadCreateSchema, prospectCreateSchema } from "@/lib/schemas-crm";
import { domainOf } from "@/lib/services/prospects";
import { domainCandidates, hashEmail, isEmail, normaliseEmail } from "@/lib/services/suppression";
import { Lead } from "@/models/Lead";
import { Prospect } from "@/models/Prospect";
import { Suppression } from "@/models/Suppression";

// CSV import for prospects and leads. Flow (enforced by the routes): template -> upload -> column mapping -> preview
// -> validation + duplicate detection + suppression check -> invalid-row report -> summary -> explicit confirm.
// `analyseImport` writes nothing. `commitImport` re-runs it on the same file and refuses unless the owner confirmed
// the exact number of rows the preview promised, so it never trusts the browser's preview.

export const IMPORT_TARGETS = ["prospects", "leads"] as const;
export type ImportTarget = (typeof IMPORT_TARGETS)[number];

export const IMPORT_LIMITS = { ...DEFAULT_LIMITS, maxBytes: 2_000_000, maxRows: 1000 };
const BATCH = 200;

export type FieldDef = { key: string; label: string; required?: boolean; aliases: string[] };
const common: FieldDef[] = [
  { key: "businessName", label: "Business name", aliases: ["business", "business name", "company", "company name", "name", "organisation", "organization"] },
  { key: "email", label: "Email", aliases: ["email", "e-mail", "email address"] },
  { key: "phone", label: "Phone", aliases: ["phone", "telephone", "tel", "mobile", "phone number"] },
  { key: "whatsapp", label: "WhatsApp", aliases: ["whatsapp", "whatsapp number"] },
  { key: "notes", label: "Notes", aliases: ["notes", "note", "comments"] },
];
export const IMPORT_FIELDS: Record<ImportTarget, FieldDef[]> = {
  prospects: [
    { ...common[0], required: true },
    { key: "website", label: "Website", aliases: ["website", "url", "web", "site", "domain"] },
    { key: "contactName", label: "Contact name", aliases: ["contact", "contact name", "person", "owner name"] },
    common[1], common[2], common[3],
    { key: "city", label: "City", aliases: ["city", "town"] },
    { key: "country", label: "Country", aliases: ["country"] },
    { key: "industry", label: "Industry", aliases: ["industry", "sector", "category", "type"] },
    { key: "tags", label: "Tags (separated by ;)", aliases: ["tags", "tag", "labels"] },
    { key: "priority", label: "Priority (low, normal, high)", aliases: ["priority"] },
    { key: "estimatedValue", label: "Estimated value", aliases: ["estimated value", "value", "deal value"] },
    { key: "currency", label: "Currency (3 letters)", aliases: ["currency"] },
    common[4],
  ],
  leads: [
    { ...common[0], aliases: [...common[0].aliases] },
    { key: "contactName", label: "Contact name", aliases: ["contact", "contact name", "person", "full name"] },
    common[1], common[2], common[3],
    { key: "status", label: "Status", aliases: ["status", "stage"] },
    { key: "dealValue", label: "Deal value", aliases: ["deal value", "value", "amount"] },
    { key: "currency", label: "Currency (3 letters)", aliases: ["currency"] },
    { key: "owner", label: "Owner", aliases: ["owner", "assigned to"] },
    common[4],
  ],
};

/** A mapping assigns a column index (0-based) or null to each field key. */
export type Mapping = Record<string, number | null>;

const norm = (h: string) => h.toLowerCase().replace(/[_\-]+/g, " ").replace(/\s+/g, " ").trim();

export function guessMapping(target: ImportTarget, headers: string[]): Mapping {
  const used = new Set<number>();
  const out: Mapping = {};
  for (const f of IMPORT_FIELDS[target]) {
    const names = [norm(f.key.replace(/([A-Z])/g, " $1")), ...f.aliases.map(norm)];
    const idx = headers.findIndex((h, i) => !used.has(i) && names.includes(norm(h)));
    out[f.key] = idx >= 0 ? idx : null;
    if (idx >= 0) used.add(idx);
  }
  return out;
}

export const templateCsv = (target: ImportTarget) => writeCsv([IMPORT_FIELDS[target].map((f) => f.key.replace(/([A-Z])/g, "_$1").toLowerCase())], { bom: true });

export type RowStatus = "valid" | "invalid" | "duplicate" | "suppressed";
export type RowReport = { line: number; status: RowStatus; reasons: string[]; values: Record<string, string> };
export type Analysis = {
  headers: string[];
  mapping: Mapping;
  total: number;
  counts: Record<RowStatus, number>;
  preview: RowReport[];
  /** Every row that will NOT be imported, for the downloadable invalid-row report. */
  rejected: RowReport[];
  importable: number;
};
type Prepared = { report: RowReport; doc: Record<string, unknown> | null };

const PHONE_OK = /^\+[\d\s().-]{5,}$/;
const digits = (s: string) => s.replace(/\D/g, "");
const tail = (s: string) => (digits(s).length >= 9 ? digits(s).slice(-9) : "");

export class ImportError extends Error {}

function readFile(csv: string) {
  let rows: string[][];
  try {
    rows = parseCsv(csv, IMPORT_LIMITS);
  } catch (e) {
    if (e instanceof CsvError) throw new ImportError(e.line ? `${e.message} (line ${e.line})` : e.message);
    throw e;
  }
  if (csv.includes("\uFFFD")) throw new ImportError("The file is not valid UTF-8 text. Save it as CSV UTF-8 and try again.");
  if (rows.length < 2) throw new ImportError("The file needs a header row and at least one data row.");
  return { headers: rows[0].map((h) => h.trim()), body: rows.slice(1) };
}

/** Validates, detects duplicates and checks the do-not-contact list. Writes nothing. */
export async function analyseImport(target: ImportTarget, csv: string, mappingIn?: Mapping): Promise<Analysis> {
  const { headers, body } = readFile(csv);
  const fields = IMPORT_FIELDS[target];
  const mapping = mappingIn ?? guessMapping(target, headers);
  const chosen = fields.map((f) => mapping[f.key]).filter((v): v is number => typeof v === "number");
  if (new Set(chosen).size !== chosen.length) throw new ImportError("Each column can be used for one field only.");
  if (chosen.some((i) => i < 0 || i >= headers.length)) throw new ImportError("The mapping points at a column that does not exist.");
  if (target === "prospects" && mapping.businessName == null) throw new ImportError("Map a column to Business name. Every prospect needs one.");
  if (target === "leads" && mapping.businessName == null && mapping.contactName == null) throw new ImportError("Map a column to Business name or Contact name.");

  const prepared: Prepared[] = body.map((cells, i) => prepareRow(target, fields, mapping, cells, i + 2));

  // One query per kind of existing data, never one per row.
  const existing = await loadExisting(target);
  const seen = { email: new Set<string>(), domain: new Set<string>(), phone: new Set<string>() };
  const candidates = prepared.filter((p) => p.doc);
  const emails = new Set<string>();
  const domains = new Set<string>();
  for (const p of candidates) {
    const d = p.doc!;
    if (d.email) {
      emails.add(normaliseEmail(d.email as string));
      for (const c of domainCandidates(((d.email as string).split("@")[1] ?? ""))) domains.add(c);
    }
    if (d.domain) for (const c of domainCandidates(d.domain as string)) domains.add(c);
  }
  const listed = emails.size || domains.size
    ? await Suppression.find({ $or: [{ type: "email", value: { $in: [...emails, ...[...emails].map(hashEmail)] } }, ...(domains.size ? [{ type: "domain", value: { $in: [...domains] } }] : [])] }).select("type value").lean()
    : [];
  const blockedEmails = new Set(listed.filter((s) => s.type === "email").map((s) => s.value as string));
  const blockedDomains = new Set(listed.filter((s) => s.type === "domain").map((s) => s.value as string));

  for (const p of candidates) {
    const d = p.doc!;
    const email = d.email ? normaliseEmail(d.email as string) : "";
    const domain = (d.domain as string | undefined) ?? "";
    const phone = tail((d.phone as string) ?? "");
    const suppressed = (email && (blockedEmails.has(email) || blockedEmails.has(hashEmail(email)))) || [...(email ? domainCandidates(email.split("@")[1] ?? "") : []), ...(domain ? domainCandidates(domain) : [])].some((c) => blockedDomains.has(c));
    if (suppressed) {
      p.report.status = "suppressed";
      p.report.reasons.push("The email or website is on the do-not-contact list. Skipped.");
      continue;
    }
    const dup: string[] = [];
    if (email && (existing.email.has(email) || seen.email.has(email))) dup.push(`email ${email} already exists`);
    if (domain && (existing.domain.has(domain) || seen.domain.has(domain))) dup.push(`website ${domain} already exists`);
    if (phone && (existing.phone.has(phone) || seen.phone.has(phone))) dup.push("phone number already exists");
    if (dup.length) {
      p.report.status = "duplicate";
      p.report.reasons.push(`Duplicate: ${dup.join(", ")}. Skipped.`);
      continue;
    }
    if (email) seen.email.add(email);
    if (domain) seen.domain.add(domain);
    if (phone) seen.phone.add(phone);
  }

  const reports = prepared.map((p) => p.report);
  const counts: Record<RowStatus, number> = { valid: 0, invalid: 0, duplicate: 0, suppressed: 0 };
  for (const r of reports) counts[r.status]++;
  return { headers, mapping, total: reports.length, counts, preview: reports.slice(0, 20), rejected: reports.filter((r) => r.status !== "valid"), importable: counts.valid };
}

function prepareRow(target: ImportTarget, fields: FieldDef[], mapping: Mapping, cells: string[], line: number): Prepared {
  const values: Record<string, string> = {};
  const reasons: string[] = [];
  for (const f of fields) {
    const idx = mapping[f.key];
    const raw = idx == null ? "" : (cells[idx] ?? "");
    const v = restoreCell(raw).trim();
    values[f.key] = v;
    // A cell that still starts with a formula character is refused, except a plus-prefixed phone number.
    const phoneField = f.key === "phone" || f.key === "whatsapp";
    if (v && startsWithFormula(v) && !(phoneField && PHONE_OK.test(v))) reasons.push(`${f.label}: starts with = + - or @, which spreadsheets can run as a formula. Remove it.`);
  }
  const report: RowReport = { line, status: "invalid", reasons, values };
  if (reasons.length) return { report, doc: null };

  const num = (k: string) => (values[k] === "" ? undefined : Number(values[k].replace(/,/g, "")));
  const input: Record<string, unknown> = {};
  const put = (k: string, v: unknown) => { if (v !== undefined && v !== "") input[k] = v; };
  for (const f of fields) if (!["tags", "priority", "estimatedValue", "dealValue", "status", "currency"].includes(f.key)) put(f.key, values[f.key]);
  if (target === "prospects") {
    put("tags", values.tags ? values.tags.split(/[;,]/).map((t) => t.trim()).filter(Boolean) : undefined);
    if (values.priority) {
      const p = values.priority.toLowerCase();
      if ((PROSPECT_PRIORITIES as readonly string[]).includes(p)) input.priority = p;
      else reasons.push("Priority must be low, normal or high.");
    }
  }
  if (target === "leads" && values.status) {
    const st = values.status.toLowerCase().replace(/\s+/g, "_");
    if ((LEAD_STATUSES as readonly string[]).includes(st)) input.status = st;
    else reasons.push(`Status must be one of: ${LEAD_STATUSES.join(", ")}.`);
  }
  const money = target === "prospects" ? "estimatedValue" : "dealValue";
  const amount = num(money);
  if (amount !== undefined) {
    if (!Number.isFinite(amount)) reasons.push("Value must be a number.");
    else input[money] = amount;
  }
  if (values.currency) input.currency = values.currency;
  if (target === "prospects") {
    if (values.website && !domainOf(values.website)) reasons.push("Website is not a valid address.");
    const parsed = prospectCreateSchema.safeParse(input);
    if (!parsed.success) reasons.push(...parsed.error.issues.map((i) => `${i.path.join(".") || "Row"}: ${i.message}`));
    if (amount !== undefined && !values.currency) reasons.push("Add a currency when you give a value.");
    if (reasons.length || !parsed.success) return { report, doc: null };
    const d = parsed.data;
    report.status = "valid";
    return { report, doc: { ...d, domain: domainOf(d.website), source: "import" } };
  }
  const parsed = leadCreateSchema.safeParse(input);
  if (!parsed.success) reasons.push(...parsed.error.issues.map((i) => i.message));
  if (reasons.length || !parsed.success) return { report, doc: null };
  report.status = "valid";
  return { report, doc: { ...parsed.data, source: "import" } };
}

async function loadExisting(target: ImportTarget) {
  const out = { email: new Set<string>(), domain: new Set<string>(), phone: new Set<string>() };
  // Bounded read of only the fields needed. Erased and archived records still count: re-adding them is the mistake.
  const cap = 50_000;
  const prospects = await Prospect.find({}).select("email domain phone").limit(cap).lean();
  for (const p of prospects) {
    if (p.email) out.email.add(normaliseEmail(p.email as string));
    if (target === "prospects" && p.domain) out.domain.add(p.domain as string);
    if (target === "prospects" && p.phone) { const t = tail(p.phone as string); if (t) out.phone.add(t); }
  }
  if (target === "leads") {
    out.email.clear();
    const leads = await Lead.find({ erasedAt: null }).select("email phone").limit(cap).lean();
    for (const l of leads) {
      if (l.email) out.email.add(normaliseEmail(l.email as string));
      if (l.phone) { const t = tail(l.phone as string); if (t) out.phone.add(t); }
    }
  }
  return out;
}

export type CommitResult = { inserted: number; failed: number; skipped: Record<Exclude<RowStatus, "valid">, number> };

export async function commitImport(target: ImportTarget, csv: string, mapping: Mapping, confirm: { expectedRows: number }): Promise<{ ok: true; result: CommitResult } | { ok: false; status: number; error: string }> {
  const a = await analyseImport(target, csv, mapping);
  if (a.importable !== confirm.expectedRows) return { ok: false, status: 409, error: `The file now gives ${a.importable} importable rows, not the ${confirm.expectedRows} you confirmed. Review the preview again.` };
  if (a.importable === 0) return { ok: false, status: 400, error: "There are no valid rows to import." };
  const { body } = readFile(csv);
  const fields = IMPORT_FIELDS[target];
  const rejectedLines = new Set(a.rejected.map((r) => r.line));
  const docs: Record<string, unknown>[] = [];
  const now = new Date();
  body.forEach((cells, i) => {
    const line = i + 2;
    if (rejectedLines.has(line)) return;
    const p = prepareRow(target, fields, mapping, cells, line);
    if (!p.doc) return;
    docs.push(target === "leads" ? { ...p.doc, statusHistory: [{ status: (p.doc.status as string) ?? "new", at: now, note: "Imported from CSV" }] } : p.doc);
  });
  const Model = target === "prospects" ? Prospect : Lead;
  let inserted = 0;
  for (let i = 0; i < docs.length; i += BATCH) {
    const batch = docs.slice(i, i + BATCH);
    try {
      inserted += (await Model.insertMany(batch, { ordered: false })).length;
    } catch (err) {
      const e = err as { insertedDocs?: unknown[]; result?: { insertedCount?: number } };
      inserted += e.insertedDocs?.length ?? e.result?.insertedCount ?? 0;
      console.error("import batch partly failed");
    }
  }
  await logActivity({ action: "import.csv", targetType: target, summary: `Imported ${inserted} ${target} from CSV (${a.counts.invalid} invalid, ${a.counts.duplicate} duplicate, ${a.counts.suppressed} suppressed skipped)` });
  return { ok: true, result: { inserted, failed: docs.length - inserted, skipped: { invalid: a.counts.invalid, duplicate: a.counts.duplicate, suppressed: a.counts.suppressed } } };
}

/** The downloadable report of rows that were not imported: line, result, reason, then the mapped values. Formula-safe. */
export function rejectedCsv(target: ImportTarget, rows: RowReport[]) {
  const keys = IMPORT_FIELDS[target].map((f) => f.key);
  return writeCsv([["line", "result", "reason", ...keys], ...rows.map((r) => [r.line, r.status, r.reasons.join(" "), ...keys.map((k) => r.values[k] ?? "")])], { bom: true });
}
