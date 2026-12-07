import { containsCredentialMaterial } from "../models/metadata.js";

/** Machine-readable output shared by the read-only `--json` views: one document, credential-like strings redacted. */
export function emitJson(out: (line: string) => void, value: unknown): void {
  out(JSON.stringify(value, (_key, entry: unknown) =>
    typeof entry === "string" && containsCredentialMaterial(entry) ? "[redacted]" : entry, 2));
}
