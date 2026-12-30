import mongoose, { Schema, type InferSchemaType } from "mongoose";

import { TEMPLATE_CATEGORIES } from "@/lib/templates/variables";

export { TEMPLATE_CATEGORIES };

// Owner-editable message template. Plain text with {{variables}} from a fixed whitelist
// (src/lib/templates/variables.ts). Starters are copies the owner may edit or delete.
const templateSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    category: { type: String, enum: TEMPLATE_CATEGORIES, default: "custom" },
    subject: { type: String, trim: true, maxlength: 200, default: "" },
    body: { type: String, maxlength: 5000, default: "" },
    isDefault: { type: Boolean, default: false },
    isStarter: { type: Boolean, default: false },
    // Which built-in starter this is a copy of, so "Add starter templates" only adds the missing ones.
    starterKey: { type: String, trim: true, maxlength: 40 },
  },
  { timestamps: true },
);
// INDEX {category, isDefault:-1}: the list filtered by category, defaults first.
templateSchema.index({ category: 1, isDefault: -1 });
// INDEX category (unique, partial isDefault = true): at most one default per category, backing the service rule.
templateSchema.index({ category: 1 }, { unique: true, partialFilterExpression: { isDefault: true }, name: "one_default_per_category" });
// INDEX starterKey (sparse): finding which starters already exist.
templateSchema.index({ starterKey: 1 }, { sparse: true });

export type EmailTemplateDoc = InferSchemaType<typeof templateSchema>;
export const EmailTemplate = mongoose.models.EmailTemplate ?? mongoose.model("EmailTemplate", templateSchema);
