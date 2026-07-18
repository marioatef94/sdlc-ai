/**
 * Structural merge helpers per merge-policy.md "Format-appropriate handling":
 * JSON/YAML deep-merge writes only Poimen-owned keys and preserves all user
 * keys; no markers are ever inserted into structured formats.
 */

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

function isPlainObject(v: unknown): v is Record<string, Json> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Deep-merge `owned` into `existing`: Poimen-owned keys are set to the owned
 * value; everything else in `existing` is preserved. When `onlyIfMissing` is
 * true, existing values win (used for timestamps that must not churn).
 */
export function deepMergeOwned(
  existing: Json,
  owned: Json,
  opts: { onlyIfMissing?: boolean } = {},
): Json {
  if (isPlainObject(existing) && isPlainObject(owned)) {
    const out: Record<string, Json> = { ...existing };
    for (const [k, v] of Object.entries(owned)) {
      if (k in out) {
        out[k] = deepMergeOwned(out[k] as Json, v, opts);
      } else {
        out[k] = v;
      }
    }
    return out;
  }
  if (opts.onlyIfMissing && existing !== undefined && existing !== null) return existing;
  return owned;
}

export function stableStringifyJson(v: Json): string {
  return `${JSON.stringify(v, null, 2)}\n`;
}

export function jsonEquals(a: Json, b: Json): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
