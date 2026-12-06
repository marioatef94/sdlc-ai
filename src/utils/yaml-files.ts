import { parse as parseYaml } from "yaml";
import { CliError } from "../types/index.js";
import { readBoundedText } from "./filesystem.js";

/** Upper bound for repository-controlled YAML (manifests, project/local config). */
export const YAML_FILE_LIMIT = 2 * 1024 * 1024;
const MAX_ALIASES = 100;

/** Parse YAML text with an alias cap (billion-laughs guard) and an actionable error. */
export function parseYamlText(text: string, label: string): unknown {
  try { return parseYaml(text, { maxAliasCount: MAX_ALIASES }); }
  catch (error) {
    const detail = error instanceof Error ? error.message.split("\n")[0] : String(error);
    throw new CliError(`${label} is not valid YAML: ${detail}. Fix or restore the file; nothing was changed.`);
  }
}

/**
 * Single bounded loader for repository-controlled YAML files: regular files only
 * (no symlink following), size-capped, alias-capped, with an actionable parse error.
 */
export function readBoundedYaml(file: string, label = file, maxBytes = YAML_FILE_LIMIT): any {
  return parseYamlText(readBoundedText(file, maxBytes, label, { noFollow: true }), label);
}
