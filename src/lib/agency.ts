import { AgencySettings } from "@/models/AgencySettings";

// Documented defaults used when the owner has not saved agency settings yet.
export const DEFAULT_TIME_ZONE = "UTC";

export const isValidTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export async function getAgencyTimeZone(): Promise<string> {
  const doc = await AgencySettings.findOne({ key: "agency" }).select("timeZone").lean();
  const tz = doc?.timeZone;
  return tz && isValidTimeZone(tz) ? tz : DEFAULT_TIME_ZONE;
}
