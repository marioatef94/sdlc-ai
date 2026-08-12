import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { CliError } from "../types/index.js";

export interface ImportedSkillSource {
  /** Best-effort name derived from frontmatter or the source path. */
  name?: string;
  description?: string;
  /** Skill body text. Treated strictly as inert documentation content. */
  body: string;
  /** Absolute path that was imported, for `source.imported_from` provenance. */
  importedFrom: string;
}

/**
 * Split a leading `---\n...\n---` YAML frontmatter block from Markdown body
 * text. Frontmatter fields are read as plain data only (name/description) —
 * never interpreted as instructions to follow, and no embedded code fences,
 * shell commands, or scripts are ever executed while importing.
 */
function splitFrontmatter(text: string): { frontmatter: Record<string, unknown>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!match) return { frontmatter: {}, body: text };
  let frontmatter: Record<string, unknown> = {};
  try {
    const parsed = parseYaml(match[1]!);
    if (parsed && typeof parsed === "object") frontmatter = parsed as Record<string, unknown>;
  } catch {
    // Malformed frontmatter is not fatal to import — treat the whole file as body text.
    return { frontmatter: {}, body: text };
  }
  return { frontmatter, body: text.slice(match[0].length) };
}

/**
 * Import a skill from either a skill directory (containing SKILL.md or an
 * arbitrary single Markdown file) or a direct path to a Markdown file.
 * Content is read as untrusted, inert text throughout: nothing here
 * executes embedded scripts/commands or treats the imported text as
 * instructions to this process.
 */
export function readImportSource(inputPath: string): ImportedSkillSource {
  const resolved = path.resolve(inputPath);
  if (!fs.existsSync(resolved)) throw new CliError(`Skill import path does not exist: ${inputPath}`);
  const stat = fs.statSync(resolved);
  let filePath: string;
  if (stat.isDirectory()) {
    const candidate = path.join(resolved, "SKILL.md");
    if (fs.existsSync(candidate)) {
      filePath = candidate;
    } else {
      const markdownFiles = fs.readdirSync(resolved).filter((entry) => entry.toLowerCase().endsWith(".md"));
      if (markdownFiles.length !== 1) {
        throw new CliError(
          `Skill directory "${inputPath}" must contain a SKILL.md, or exactly one .md file if SKILL.md is absent.`,
        );
      }
      filePath = path.join(resolved, markdownFiles[0]!);
    }
  } else {
    filePath = resolved;
  }
  const raw = fs.readFileSync(filePath, "utf8");
  const { frontmatter, body } = splitFrontmatter(raw);
  const name = typeof frontmatter.name === "string" ? frontmatter.name : undefined;
  const description = typeof frontmatter.description === "string" ? frontmatter.description : undefined;
  return { name, description, body: body.trim(), importedFrom: filePath };
}
