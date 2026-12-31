import mongoose, { Schema, type InferSchemaType } from "mongoose";

// Single document (key "agency"). Reading it when none exists must return documented defaults,
// see src/lib/agency.ts. Text is plain text and is rendered escaped.
const agencySchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: "agency" },
    name: { type: String, default: "", trim: true, maxlength: 120 },
    contactPerson: { type: String, default: "", trim: true, maxlength: 120 },
    email: { type: String, default: "", trim: true, maxlength: 254 },
    phone: { type: String, default: "", trim: true, maxlength: 40 },
    whatsapp: { type: String, default: "", trim: true, maxlength: 40 },
    website: { type: String, default: "", trim: true, maxlength: 2048 },
    address: { type: String, default: "", trim: true, maxlength: 300 },
    signature: { type: String, default: "", maxlength: 500 },
    currency: { type: String, default: "USD", uppercase: true, minlength: 3, maxlength: 3 },
    // IANA zone. Drives "this month" on the Overview. Storage stays UTC.
    timeZone: { type: String, default: "UTC", maxlength: 64 },
    branding: {
      primaryColor: { type: String, default: "" },
      secondaryColor: { type: String, default: "" },
      displayName: { type: String, default: "", maxlength: 120 },
      contactLines: { type: [String], default: [], validate: (v: string[]) => v.length <= 5 },
      footer: { type: String, default: "", maxlength: 500 },
      introduction: { type: String, default: "", maxlength: 1000 },
      ctaLabel: { type: String, default: "", maxlength: 60 },
      ctaUrl: { type: String, default: "", maxlength: 2048 },
    },
    // At most 200 KB, checked by the upload route (magic bytes). Stored as base64 text.
    logo: {
      mime: { type: String, enum: ["image/png", "image/jpeg", "image/webp"] },
      dataBase64: { type: String },
      bytes: { type: Number, max: 200 * 1024 },
      updatedAt: { type: Date },
    },
    // Outreach defaults. Both optional: absent means the built-in opt-out line and 14 days.
    outreach: {
      optOutLine: { type: String, maxlength: 300 },
      recentContactDays: { type: Number, min: 1, max: 90 },
    },
    notificationPrefs: { type: Map, of: Boolean, default: {} },
  },
  { timestamps: true },
);
// INDEX key (unique): guarantees a single settings document.

export type AgencySettingsDoc = InferSchemaType<typeof agencySchema>;
export const AgencySettings = mongoose.models.AgencySettings ?? mongoose.model("AgencySettings", agencySchema);
