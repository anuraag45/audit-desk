import { OPT_OUT_LINE, RECENT_CONTACT_DAYS } from "@/lib/outreach/constants";
import { AgencySettings } from "@/models/AgencySettings";

// Single AgencySettings document (key "agency"). Reading when none exists returns the documented defaults.
export const AGENCY_DEFAULTS = {
  name: "",
  contactPerson: "",
  email: "",
  phone: "",
  whatsapp: "",
  website: "",
  address: "",
  signature: "",
  currency: "USD",
  timeZone: "UTC",
};
export const BRANDING_DEFAULTS = { primaryColor: "", secondaryColor: "", displayName: "", contactLines: [] as string[], footer: "", introduction: "", ctaLabel: "", ctaUrl: "" };

export async function readAgency() {
  const doc = await AgencySettings.findOne({ key: "agency" }).select("-logo.dataBase64").lean();
  const agency = { ...AGENCY_DEFAULTS };
  for (const k of Object.keys(AGENCY_DEFAULTS) as (keyof typeof AGENCY_DEFAULTS)[]) if (doc && typeof doc[k] === "string" && doc[k] !== "") (agency as Record<string, string>)[k] = doc[k] as string;
  const b = doc?.branding;
  const branding = { ...BRANDING_DEFAULTS, ...(b ? { primaryColor: b.primaryColor ?? "", secondaryColor: b.secondaryColor ?? "", displayName: b.displayName ?? "", contactLines: [...(b.contactLines ?? [])], footer: b.footer ?? "", introduction: b.introduction ?? "", ctaLabel: b.ctaLabel ?? "", ctaUrl: b.ctaUrl ?? "" } : {}) };
  const logo = doc?.logo?.mime ? { mime: doc.logo.mime as string, bytes: doc.logo.bytes ?? 0, updatedAt: doc.logo.updatedAt ?? null } : null;
  return { agency, branding, logo };
}

export const saveAgency = (values: typeof AGENCY_DEFAULTS) =>
  AgencySettings.updateOne({ key: "agency" }, { $set: values }, { upsert: true });

export const saveBranding = (values: typeof BRANDING_DEFAULTS) =>
  AgencySettings.updateOne({ key: "agency" }, { $set: { branding: values } }, { upsert: true });

// Outreach defaults: the opt-out line in every draft footer and the "recently contacted" window in days.
export type OutreachSettings = { optOutLine: string; recentContactDays: number };
export const OUTREACH_DEFAULTS: OutreachSettings = { optOutLine: OPT_OUT_LINE, recentContactDays: RECENT_CONTACT_DAYS };

export async function readOutreachSettings(): Promise<OutreachSettings> {
  const doc = await AgencySettings.findOne({ key: "agency" }).select("outreach").lean();
  const o = doc?.outreach as { optOutLine?: string; recentContactDays?: number } | undefined;
  return {
    optOutLine: typeof o?.optOutLine === "string" && o.optOutLine.trim() ? o.optOutLine.trim() : OUTREACH_DEFAULTS.optOutLine,
    recentContactDays: typeof o?.recentContactDays === "number" ? o.recentContactDays : OUTREACH_DEFAULTS.recentContactDays,
  };
}

export const saveOutreachSettings = (v: OutreachSettings) => AgencySettings.updateOne({ key: "agency" }, { $set: { outreach: v } }, { upsert: true });
