import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { CliError } from "../types/index.js";

export interface RequirementsSource {
  resolvedPath: string;
  content: string;
  provenance: { kind: "file"; path: string; fingerprint: string };
}

export function readRequirementsSourceFile(
  activeRepo: string,
  suppliedPaths: readonly string[],
  options: { allowAbsolute?: boolean } = {},
): RequirementsSource {
  if (suppliedPaths.length !== 1 || !suppliedPaths[0]?.trim()) {
    throw new CliError("Requirements --file accepts exactly one source file.");
  }
  const supplied = suppliedPaths[0].trim();
  if (path.isAbsolute(supplied) && !options.allowAbsolute) {
    throw new CliError(`Absolute requirements source paths are not permitted in this environment: ${supplied}`);
  }
  const resolvedPath = path.resolve(activeRepo, supplied);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolvedPath);
  } catch {
    throw new CliError(`Requirements source file is missing or unreadable: ${resolvedPath}`);
  }
  if (!stat.isFile()) throw new CliError(`Requirements source must be a regular file: ${resolvedPath}`);
  try {
    fs.accessSync(resolvedPath, fs.constants.R_OK);
  } catch {
    throw new CliError(`Requirements source file is unreadable: ${resolvedPath}`);
  }
  const bytes = fs.readFileSync(resolvedPath);
  if (!bytes.length) throw new CliError(`Requirements source file is empty: ${resolvedPath}`);
  if (looksBinary(bytes)) throw new CliError(`Requirements source file is binary or unsupported: ${resolvedPath}`);
  const content = bytes.toString("utf8").trim();
  if (!content) throw new CliError(`Requirements source file is empty: ${resolvedPath}`);
  const fingerprint = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  return { resolvedPath, content, provenance: { kind: "file", path: resolvedPath, fingerprint } };
}

function looksBinary(bytes: Buffer): boolean {
  const sample = bytes.subarray(0, Math.min(bytes.length, 8192));
  if (sample.includes(0)) return true;
  let control = 0;
  for (const byte of sample) {
    if (byte < 9 || (byte > 13 && byte < 32)) control += 1;
  }
  return control / sample.length > 0.05;
}
