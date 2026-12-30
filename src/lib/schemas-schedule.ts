import { z } from "zod";
import { MAX_EVERY_DAYS, MIN_EVERY_DAYS } from "@/lib/audit-v2/schedule";

export const scheduleBody = z
  .object({
    frequency: z.enum(["weekly", "monthly", "custom"]),
    everyDays: z.number().int().min(MIN_EVERY_DAYS).max(MAX_EVERY_DAYS).optional(),
    timeZone: z.string().min(1).max(64).optional(),
  })
  .strict()
  .refine((b) => b.frequency !== "custom" || b.everyDays !== undefined, { message: "everyDays is required for a custom schedule" });
