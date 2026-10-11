/** Recognized credential material is never routing metadata. Values are not echoed. */
export function containsCredentialMaterial(value: string): boolean {
  return /(?:-----BEGIN .*PRIVATE KEY-----|(?:api[_-]?key|token|password|secret|authorization)\s*[:=]\s*\S+|\bbearer\s+\S+|\b(?:sk-|ghp_|github_pat_|xox[baprs]-))/i.test(value);
}
