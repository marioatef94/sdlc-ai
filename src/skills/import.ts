import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { CliError } from "../types/index.js";
import { escapeTerminalField as field } from "./terminal-text.js";

export interface ImportedSkillSource {
  /** Best-effort name derived from frontmatter or the source path. */
  name?: string;
  description?: string;
  /** Skill body text. Treated strictly as inert documentation content. */
  body: string;
  /** Absolute path that was imported, for `source.imported_from` provenance. */
  importedFrom: string;
  files: Record<string, string>;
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
 * Remove fenced code blocks and inline code spans, which Markdown renders
 * literally: a link-shaped template such as `[ADR](0001-title.md)` inside
 * them is example text, not a file reference that must exist.
 */
function withoutCode(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let fence: string | undefined;
  const kept: string[] = [];
  for (const line of lines) {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length && !line.trim().slice(marker.length).trim()) fence = undefined;
      continue;
    }
    if (marker) { fence = marker; continue; }
    kept.push(line.replace(/(`+)[^`]*?\1/g, ""));
  }
  return kept.join("\n");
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
  if (!fs.existsSync(resolved)) throw new CliError(`Skill import path does not exist: ${field(inputPath)}`);
  if (fs.lstatSync(resolved).isSymbolicLink()) throw new CliError("Skill import symlinks are not supported.");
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
          `Skill directory "${field(inputPath)}" must contain a SKILL.md, or exactly one .md file if SKILL.md is absent.`,
        );
      }
      filePath = path.join(resolved, markdownFiles[0]!);
    }
  } else {
    filePath = resolved;
  }
  const raw = fs.readFileSync(filePath, "utf8");
  if (fs.lstatSync(filePath).isSymbolicLink()) throw new CliError("Skill import symlinks are not supported.");
  const { frontmatter, body } = splitFrontmatter(raw);
  const name = typeof frontmatter.name === "string" ? frontmatter.name : undefined;
  const description = typeof frontmatter.description === "string" ? frontmatter.description : undefined;
  const files: Record<string, string> = {};
  if (stat.isDirectory()) {
    let count = 0;
    let bytes = 0;
    const walk = (dir: string): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const absolute = path.join(dir, entry.name);
        const relative = path.relative(resolved, absolute).replaceAll("\\", "/");
        if (entry.isSymbolicLink()) throw new CliError(`Skill import symlink is unsafe: ${field(relative)}`);
        if (entry.isDirectory()) { walk(absolute); continue; }
        if (!entry.isFile()) throw new CliError(`Unsupported skill import entry: ${field(relative)}`);
        if (absolute === filePath) continue;
        if (++count > 100) throw new CliError("Skill import exceeds 100 supporting files.");
        const data = fs.readFileSync(absolute);
        bytes += data.length;
        if (bytes > 5_000_000) throw new CliError("Skill import exceeds 5 MB of supporting files.");
        if (!Buffer.from(data.toString("utf8"), "utf8").equals(data) || data.includes(0)) throw new CliError(`Supporting file ${field(relative)} is not UTF-8 text and cannot be materialized faithfully.`);
        files[relative] = data.toString("base64");
      }
    };
    walk(resolved);
    // Check references in the main skill and supporting Markdown files relative to each file.
    const markdown: Array<[string, string]> = [[path.relative(resolved, filePath).replaceAll("\\", "/"), raw], ...Object.entries(files).filter(([name]) => name.toLowerCase().endsWith(".md")).map(([name, encoded]): [string, string] => [name, Buffer.from(encoded, "base64").toString("utf8")])];
    for (const [source, content] of markdown) for (const match of withoutCode(content).matchAll(/\]\((?!https?:|#|mailto:)([^)#]+)(?:#[^)]*)?\)/g)) {
      const ref = decodeURIComponent(match[1]!).replaceAll("\\", "/");
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(source), ref));
      if (/^(?:\/|[A-Za-z]:)/.test(ref) || target === ".." || target.startsWith("../")) throw new CliError(`Unsafe skill reference: ${field(ref)}`);
      if (!fs.existsSync(path.join(resolved, target)) || !fs.statSync(path.join(resolved, target)).isFile()) throw new CliError(`Missing skill reference: ${field(ref)}`);
    }
  }
  return { name, description, body: body.trim(), importedFrom: filePath, files };
}
