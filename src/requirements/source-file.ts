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
  if (looksBinary(bytes)) {
    throw new CliError(
      `${describeUnsupportedFormat(resolvedPath, bytes)} Supply a .md/.txt/.json/.yaml/.csv export instead: ${resolvedPath}`,
    );
  }
  const content = bytes.toString("utf8").trim();
  if (!content) throw new CliError(`Requirements source file is empty: ${resolvedPath}`);
  const fingerprint = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  return { resolvedPath, content, provenance: { kind: "file", path: resolvedPath, fingerprint } };
}

/**
 * Message-only honesty improvement: name the specific unsupported binary
 * format when it's cheaply detectable, instead of a generic "binary" message.
 * This never changes the accept/reject decision made by looksBinary().
 */
function describeUnsupportedFormat(resolvedPath: string, bytes: Buffer): string {
  const ext = path.extname(resolvedPath).toLowerCase();
  const isZipContainer = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  const isPdf = bytes.length >= 5 && bytes.subarray(0, 5).toString("latin1") === "%PDF-";
  if (isPdf || ext === ".pdf") {
    return "Requirements source file is a PDF document; PDF text extraction is not yet supported.";
  }
  if ((isZipContainer && ext === ".docx") || ext === ".docx") {
    return "Requirements source file is a Word (.docx) document; DOCX text extraction is not yet supported.";
  }
  if ((isZipContainer && ext === ".xlsx") || ext === ".xlsx") {
    return "Requirements source file is an Excel (.xlsx) spreadsheet; XLSX text extraction is not yet supported.";
  }
  if (isZipContainer) {
    return "Requirements source file is a ZIP-based binary format; text extraction is not yet supported.";
  }
  return "Requirements source file is binary or unsupported.";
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
