/** Real clock (injected via Deps.now so planners stay deterministic in tests). */
export function isoNow(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}
