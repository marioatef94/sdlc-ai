import * as fs from "node:fs";
import * as path from "node:path";
import { FrameworkContext } from "../types/index.js";
import { knowledgeRootFor } from "../knowledge/placement.js";
import { MAX_REPOSITORY_TEXT_BYTES, readBoundedText } from "../utils/filesystem.js";

/** Validate that every path referenced by a generated knowledge index resolves. */
export function findBrokenKnowledgeReferences(ctx: FrameworkContext, indexText: string): string[] {
  const broken: string[] = [];
  const seen = new Set<string>();
  for (const m of indexText.matchAll(/`(\.poimen[^`]*?\.md)`/g)) {
    const rel = m[1]!;
    if (seen.has(rel)) continue;
    seen.add(rel);
    if (!ctx.exists(rel)) broken.push(rel);
  }
  return broken;
}

const FEATURE_FRONTMATTER_FIELDS = ["feature", "category", "status", "trust", "owner"] as const;
const REPO_CATEGORIES = ["architecture", "business", "contracts", "data", "testing", "operations"] as const;

/**
 * Validate the canonical Root Index -> Feature Metadata route and the legacy
 * Root Index -> Service Index -> Feature Metadata compatibility route.
 */
export function findBrokenKnowledgeTree(repoRoot: string, projectDir: string): string[] {
  const problems: string[] = [];
  const knowledgeDir = knowledgeRootFor(repoRoot, "standalone", projectDir)!;
  const rootIndex = path.join(knowledgeDir, "index.md");
  if (!fs.existsSync(rootIndex)) return problems;
  const rootText = readBoundedText(rootIndex, MAX_REPOSITORY_TEXT_BYTES, "reference-validator.ts input");
  const layout = rootText.match(/^layout\s*:\s*([^\s#]+)/m)?.[1];

  if (layout === "repo-feature-oriented") {
    validateIndexReferences(repoRoot, projectDir, `${projectDir}/knowledge/index.md`, rootText, problems);
    for (const category of REPO_CATEGORIES) {
      const categoryDir = path.join(knowledgeDir, category);
      if (!fs.existsSync(categoryDir)) continue;
      for (const featurePath of walkMarkdown(categoryDir)) {
        validateFeatureMetadata(featurePath, repoRoot, problems, false);
      }
    }
    return problems;
  }

  const servicesDir = path.join(knowledgeDir, "services");
  if (!fs.existsSync(servicesDir)) return problems;
  for (const service of fs.readdirSync(servicesDir, { withFileTypes: true })) {
    if (!service.isDirectory()) continue;
    const serviceRel = `${projectDir}/knowledge/services/${service.name}`;
    const indexPath = path.join(servicesDir, service.name, "index.md");
    if (!fs.existsSync(indexPath)) {
      problems.push(`${serviceRel}/index.md: service index missing (every service directory requires one)`);
      continue;
    }
    validateIndexReferences(
      repoRoot,
      projectDir,
      `${serviceRel}/index.md`,
      readBoundedText(indexPath, MAX_REPOSITORY_TEXT_BYTES, "reference-validator.ts input"),
      problems,
    );
    for (const featurePath of walkMarkdown(path.join(servicesDir, service.name))) {
      if (path.basename(featurePath) === "index.md") continue;
      validateFeatureMetadata(featurePath, repoRoot, problems, true);
    }
  }
  return problems;
}

function validateIndexReferences(
  repoRoot: string,
  projectDir: string,
  indexLabel: string,
  indexText: string,
  problems: string[],
): void {
  for (const match of indexText.matchAll(/(?:`|\()([^`)]+?\.md)(?:`|\))/g)) {
    const raw = match[1]!.trim();
    const absolute = raw.startsWith(`${projectDir}/`)
      ? path.join(repoRoot, raw)
      : path.resolve(path.dirname(path.join(repoRoot, indexLabel)), raw);
    if (!fs.existsSync(absolute)) problems.push(`${indexLabel}: broken reference ${raw}`);
  }
}

function validateFeatureMetadata(featurePath: string, repoRoot: string, problems: string[], requireService: boolean): void {
  const text = readBoundedText(featurePath, MAX_REPOSITORY_TEXT_BYTES, "reference-validator.ts input");
  const relDisplay = path.relative(repoRoot, featurePath).replace(/\\/g, "/");
  if (!text.startsWith("---\n")) {
    problems.push(`${relDisplay}: missing feature-metadata frontmatter`);
    return;
  }
  const end = text.indexOf("\n---", 4);
  const frontmatter = end === -1 ? "" : text.slice(4, end);
  const fields = requireService ? [...FEATURE_FRONTMATTER_FIELDS, "service"] : FEATURE_FRONTMATTER_FIELDS;
  for (const field of fields) {
    if (!new RegExp(`^${field}\\s*:`, "m").test(frontmatter)) {
      problems.push(`${relDisplay}: frontmatter missing required field "${field}"`);
    }
  }
}

function walkMarkdown(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkMarkdown(target));
    else if (entry.name.endsWith(".md")) out.push(target);
  }
  return out;
}
