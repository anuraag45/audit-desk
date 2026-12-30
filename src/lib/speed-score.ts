// Mobile PageSpeed performance score 0 to 100, only when PSI really returned a number. Never defaulted.
export function performanceScore(json: unknown): number | undefined {
  const lh = (json as { lighthouseResult?: { categories?: { performance?: { score?: unknown } }; configSettings?: { emulatedFormFactor?: unknown } } } | null)?.lighthouseResult;
  const form = lh?.configSettings?.emulatedFormFactor;
  if (typeof form === "string" && form !== "mobile") return undefined;
  const score = lh?.categories?.performance?.score;
  return typeof score === "number" && Number.isFinite(score) && score >= 0 && score <= 1 ? Math.round(score * 100) : undefined;
}
