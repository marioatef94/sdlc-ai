import * as path from "node:path";

/**
 * Turn an unexpected internal error into an actionable one-line message.
 * Raw stack-like messages, absolute paths and library names are not useful to users.
 */
export function describeUnexpectedError(error: unknown): string {
  const err = error as { code?: string; name?: string; message?: string; path?: string } | undefined;
  if (err?.code === "ENOENT") {
    const target = err.path ? path.basename(path.dirname(err.path)) + "/" + path.basename(err.path) : "a required file";
    return `A required file was not found (${target}). Check the task ID or path, or run poimen status.`;
  }
  if (err?.code === "EACCES" || err?.code === "EPERM") return "Permission denied while accessing a file. No files were changed.";
  if (err?.name === "YAMLParseError") {
    const first = String(err.message ?? "").split(/\r?\n/)[0] ?? "";
    return `A Poimen configuration file is not valid YAML (${first}). Fix or restore the file, then run poimen config validate.`;
  }
  if (err?.name === "TypeError" || err?.name === "RangeError") {
    return "Unexpected internal error. A Poimen state file may be malformed; run poimen config validate and poimen workspace readiness.";
  }
  return String(error);
}
