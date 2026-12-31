import { writeCsv } from "@/lib/csv";

// Field definitions, column guessing and the template for CSV import. No imports from the database layer, so the
// import wizard (a client component) can use it too.

export const IMPORT_TARGETS = ["prospects", "leads"] as const;
export type ImportTarget = (typeof IMPORT_TARGETS)[number];

export type FieldDef = { key: string; label: string; required?: boolean; aliases: string[] };
const common: FieldDef[] = [
  { key: "businessName", label: "Business name", aliases: ["business", "business name", "company", "company name", "name", "organisation", "organization"] },
  { key: "email", label: "Email", aliases: ["email", "e-mail", "email address", "mail"] },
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

