import { logActivity } from "@/lib/activity";
import { renderTemplate, SAMPLE_VALUES } from "@/lib/templates/render";
import { STARTERS } from "@/lib/templates/starters";
import type { TemplateCategory } from "@/lib/templates/variables";
import { EmailTemplate } from "@/models/EmailTemplate";
import type { Outcome } from "./communications";

type Lean = { _id: unknown; name: string; category: string; subject?: string; body?: string; isDefault?: boolean; isStarter?: boolean; updatedAt?: Date };
const present = (t: Lean) => ({
  id: String(t._id),
  name: t.name,
  category: t.category as TemplateCategory,
  subject: t.subject ?? "",
  body: t.body ?? "",
  isDefault: !!t.isDefault,
  isStarter: !!t.isStarter,
  updatedAt: t.updatedAt ?? null,
});
export type PresentedTemplate = ReturnType<typeof present>;

export async function listTemplates(category?: string) {
  const rows = await EmailTemplate.find(category ? { category } : {}).sort({ category: 1, isDefault: -1, name: 1 }).limit(200).lean();
  return rows.map(present);
}

export async function getTemplate(id: string) {
  const t = await EmailTemplate.findById(id).lean();
  return t ? present(t) : null;
}

export async function createTemplate(input: { name: string; category: TemplateCategory; subject: string; body: string }) {
  const doc = await EmailTemplate.create(input);
  await logActivity({ action: "template.created", targetType: "template", targetId: String(doc._id), summary: `Created template ${input.name}` });
  return present(doc.toObject());
}

// At most one default per category. Unset the others first, then set (a unique partial index backs this up).
async function makeDefault(id: string, category: string) {
  await EmailTemplate.updateMany({ category, isDefault: true, _id: { $ne: id } }, { $set: { isDefault: false } });
  await EmailTemplate.updateOne({ _id: id }, { $set: { isDefault: true } });
}

export async function updateTemplate(id: string, patch: Partial<{ name: string; category: TemplateCategory; subject: string; body: string; isDefault: boolean }>): Promise<Outcome<{ template: PresentedTemplate }>> {
  const current = await EmailTemplate.findById(id).lean();
  if (!current) return { ok: false, status: 404, error: "Not found" };
  const { isDefault, ...fields } = patch;
  const categoryChanged = fields.category !== undefined && fields.category !== current.category;
  // Moving a default into another category would clash with that category's default, so it stops being one.
  if (Object.keys(fields).length || categoryChanged) await EmailTemplate.updateOne({ _id: id }, { $set: { ...fields, ...(categoryChanged ? { isDefault: false } : {}) } }, { runValidators: true });
  const category = fields.category ?? current.category;
  if (isDefault === true) await makeDefault(id, category);
  if (isDefault === false) await EmailTemplate.updateOne({ _id: id }, { $set: { isDefault: false } });
  return { ok: true, template: present((await EmailTemplate.findById(id).lean())!) };
}

export async function duplicateTemplate(id: string): Promise<Outcome<{ template: PresentedTemplate }>> {
  const t = await EmailTemplate.findById(id).lean();
  if (!t) return { ok: false, status: 404, error: "Not found" };
  const doc = await EmailTemplate.create({ name: `${t.name} (copy)`.slice(0, 80), category: t.category, subject: t.subject, body: t.body });
  return { ok: true, template: present(doc.toObject()) };
}

export async function deleteTemplate(id: string): Promise<Outcome<object>> {
  const t = await EmailTemplate.findByIdAndDelete(id).lean();
  if (!t) return { ok: false, status: 404, error: "Not found" };
  await logActivity({ action: "template.deleted", targetType: "template", targetId: id, summary: `Deleted template ${t.name}` });
  return { ok: true };
}

/** Adds the starters that are not there yet, as ordinary editable templates. Never overwrites an existing one. */
export async function addStarters(): Promise<{ added: number; existing: number }> {
  const have = new Set((await EmailTemplate.find({ starterKey: { $in: STARTERS.map((s) => s.key) } }).select("starterKey").lean()).map((t) => t.starterKey as string));
  const missing = STARTERS.filter((s) => !have.has(s.key));
  if (missing.length) await EmailTemplate.insertMany(missing.map((s) => ({ name: s.name, category: s.category, subject: s.subject, body: s.body, isStarter: true, starterKey: s.key })));
  return { added: missing.length, existing: STARTERS.length - missing.length };
}

/** Preview with labelled sample values. Nothing is stored or sent. */
export async function previewTemplate(id: string) {
  const t = await EmailTemplate.findById(id).lean();
  if (!t) return null;
  const subject = renderTemplate(t.subject ?? "", SAMPLE_VALUES);
  const body = renderTemplate(t.body ?? "", SAMPLE_VALUES);
  return { sample: true as const, subject: subject.text, body: body.text, missing: [...new Set([...subject.missing, ...body.missing])], unknown: [...new Set([...subject.unknown, ...body.unknown])] };
}
