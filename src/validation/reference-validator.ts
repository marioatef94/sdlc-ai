import * as fs from "node:fs";
import * as path from "node:path";
import { FrameworkContext } from "../types/index.js";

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

const FEATURE_FRONTMATTER_FIELDS = ["feature", "service", "category", "status", "trust", "owner"] as const;

/**
 * Hierarchical knowledge-tree validation (feature-oriented layout,
 * governance/context-discovery.md): walks Root Index → Service Indexes →
 * Feature Metadata on disk and reports, as repo-relative problem strings:
 * - service-index backtick references that do not resolve,
 * - feature documents missing required frontmatter metadata fields.
 * The ROOT index's own references are validated separately (they may resolve
 * against a pending plan); this walker covers the on-disk service tier that
 * humans author. An absent services/ directory is valid (no services yet).
 */
export function findBrokenKnowledgeTree(repoRoot: string, projectDir: string): string[] {
  const problems: string[] = [];
  const servicesDir = path.join(repoRoot, projectDir, "knowledge", "services");
  if (!fs.existsSync(servicesDir)) return problems;

  for (const service of fs.readdirSync(servicesDir, { withFileTypes: true })) {
    if (!service.isDirectory()) continue;
    const serviceRel = `${projectDir}/knowledge/services/${service.name}`;
    const indexPath = path.join(servicesDir, service.name, "index.md");
    if (!fs.existsSync(indexPath)) {
      problems.push(`${serviceRel}/index.md: service index missing (every service directory requires one)`);
      continue;
    }
    const indexText = fs.readFileSync(indexPath, "utf8");
    const escaped = projectDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const refPattern = new RegExp("`(" + escaped + "/knowledge/[^`]+?\\.md)`", "g");
    for (const m of indexText.matchAll(refPattern)) {
      const rel = m[1]!;
      if (!fs.existsSync(path.join(repoRoot, rel))) {
        problems.push(`${serviceRel}/index.md: broken reference ${rel}`);
      }
    }
    // Feature metadata: every non-index markdown under the service carries
    // the discovery frontmatter (context-discovery.md "Feature Metadata").
    for (const featureRel of walkMarkdown(path.join(servicesDir, service.name))) {
      if (path.basename(featureRel) === "index.md") continue;
      const text = fs.readFileSync(featureRel, "utf8");
      const relDisplay = `${serviceRel}/${path.relative(path.join(servicesDir, service.name), featureRel).replace(/\\/g, "/")}`;
      if (!text.startsWith("---\n")) {
        problems.push(`${relDisplay}: missing feature-metadata frontmatter`);
        continue;
      }
      const end = text.indexOf("\n---", 4);
      const frontmatter = end === -1 ? "" : text.slice(4, end);
      for (const field of FEATURE_FRONTMATTER_FIELDS) {
        if (!new RegExp(`^${field}\\s*:`, "m").test(frontmatter)) {
          problems.push(`${relDisplay}: frontmatter missing required field "${field}"`);
        }
      }
    }
  }
  return problems;
}

function walkMarkdown(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkMarkdown(p));
    else if (entry.name.endsWith(".md")) out.push(p);
  }
  return out;
}
