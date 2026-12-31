import { MAX_COMPETITORS } from "@/lib/audit-v2/competitors";
import { Audit } from "@/models/Audit";

export class CompetitorCapError extends Error {
  constructor() {
    super(`An audit can have at most ${MAX_COMPETITORS} competitors. Remove one from the table first.`);
  }
}

const isDuplicateKey = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: number }).code === 11000;

/**
 * Creates a competitor audit in the first free slot (1 to MAX_COMPETITORS). The unique partial index
 * {competitorOf, competitorSlot} is the lock: if two requests race for a slot, the database refuses the second
 * and it tries the next one. When every slot is taken it throws CompetitorCapError, so the cap cannot be exceeded.
 * A slot held by an archived audit (archived through another route) is released and retried once.
 */
export async function createCompetitorAudit(doc: Record<string, unknown>, parentId: string) {
  for (let slot = 1; slot <= MAX_COMPETITORS; slot++) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await Audit.create({ ...doc, competitorSlot: slot });
      } catch (e) {
        if (!isDuplicateKey(e)) throw e;
        const freed = await Audit.updateOne({ competitorOf: parentId, competitorSlot: slot, archivedAt: { $ne: null } }, { $unset: { competitorSlot: 1 } });
        if (freed.modifiedCount === 0) break; // a live competitor holds this slot
      }
    }
  }
  throw new CompetitorCapError();
}
