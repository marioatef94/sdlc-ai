import { indexReferences } from "./index-references.js";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { createReadBudget, MAX_REPOSITORY_TEXT_BYTES, readBoundedText, type ReadBudget } from "../utils/filesystem.js";
import { parse as parseYaml } from "yaml";
import { knowledgeRootFor, knowledgeRootRelative } from "./placement.js";

export const KNOWLEDGE_CATEGORIES = [
  "architecture", "business", "contracts", "data", "testing", "operations",
] as const;

type KnowledgeCategory = typeof KNOWLEDGE_CATEGORIES[number];
type KnowledgeStatus = "draft" | "approved" | "stale" | "conflicted";

export interface KnowledgeValidationResult {
  status: "valid" | "invalid";
  repo_id: string;
  layout: string | null;
  scan_mode: string | null;
  coverage: string | null;
  content_revision: string;
  artifact_hashes: Record<string, string>;
  semantic_hashes?: Record<string, string>;
  declared_status?: KnowledgeStatus;
  errors: string[];
  warnings: string[];
}

export interface ParsedKnowledgeFile {
  relativePath: string;
  absolutePath: string;
  text: string;
  body: string;
  metadata: Record<string, any> | null;
}

interface CoverageEntry {
  category?: string;
  status?: string;
  reason?: string;
  evidence?: unknown;
}

const STATUS_WEIGHT: Record<KnowledgeStatus, number> = {
  approved: 0,
  draft: 1,
  stale: 2,
  conflicted: 3,
};

const STATUS_TRUST: Record<KnowledgeStatus, Set<string>> = {
  draft: new Set(["draft"]),
  approved: new Set(["approved", "verified"]),
  stale: new Set(["stale"]),
  conflicted: new Set(["conflicted", "contradicted"]),
};

export function validateKnowledgeTree(
  repoRoot: string,
  projectDir: string,
  repoId: string,
  approvalReady = false,
): KnowledgeValidationResult {
  const root = path.resolve(repoRoot);
  const knowledgeRoot = knowledgeRootFor(root, "standalone", projectDir)!;
  return validateKnowledgeRoot(knowledgeRoot, repoId, approvalReady, knowledgeRootRelative("standalone", projectDir)!);
}

/** Total bytes one knowledge validation run may read across all documents. */
export const KNOWLEDGE_AGGREGATE_LIMIT_BYTES = 64 * 1024 * 1024;

/** Run the same deterministic rules against an already resolved knowledge root. */
export function validateKnowledgeRoot(
  resolvedKnowledgeRoot: string,
  repoId: string,
  approvalReady = false,
  rootLabel = "knowledge",
  options: { aggregateLimitBytes?: number; staged?: ReadonlyMap<string, string> } = {},
): KnowledgeValidationResult {
  const knowledgeRoot = path.resolve(resolvedKnowledgeRoot);
  const budget = createReadBudget(options.aggregateLimitBytes ?? KNOWLEDGE_AGGREGATE_LIMIT_BYTES, "Knowledge validation");
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!fs.existsSync(knowledgeRoot)) {
    errors.push(`${rootLabel}: knowledge directory missing`);
    return finish(repoId, null, null, null, [], errors, warnings);
  }
  if (!fs.statSync(knowledgeRoot).isDirectory()) {
    errors.push(`${rootLabel}: expected a directory`);
    return finish(repoId, null, null, null, [], errors, warnings);
  }

  const files = walkMarkdown(knowledgeRoot, errors).map((absolutePath) =>
    parseKnowledgeFile(knowledgeRoot, absolutePath, errors, budget, options.staged?.get(absolutePath)));
  const rootIndex = files.find((file) => file.relativePath === "index.md");
  if (!rootIndex) {
    errors.push(`${rootLabel}/index.md: root knowledge index missing`);
    return finish(repoId, null, null, null, files, errors, warnings);
  }

  const rootMeta = rootIndex.metadata;
  if (!rootMeta) {
    warnings.push("knowledge/index.md: legacy flat index has no structured frontmatter");
    if (approvalReady) {
      errors.push("knowledge/index.md: structured frontmatter is required for approval-ready validation");
    }
    validateLinks(files, knowledgeRoot, errors);
    return finish(repoId, "flat", null, null, files, errors, warnings);
  }

  const layout = stringValue(rootMeta.layout);
  const scanMode = stringValue(rootMeta.scan_mode);
  const coverage = stringValue(rootMeta.coverage);
  if (!layout) errors.push("knowledge/index.md: frontmatter field \"layout\" is required");
  if (!stringValue(rootMeta.repo_id)) errors.push("knowledge/index.md: frontmatter field \"repo_id\" is required");
  if (stringValue(rootMeta.repo_id) && rootMeta.repo_id !== repoId) {
    errors.push(`knowledge/index.md: repo_id \"${rootMeta.repo_id}\" does not match configured repo \"${repoId}\"`);
  }
  if (!scanMode) errors.push("knowledge/index.md: frontmatter field \"scan_mode\" is required");
  if (!coverage) errors.push("knowledge/index.md: frontmatter field \"coverage\" is required");
  validateStatusTrust("knowledge/index.md", rootMeta, errors);

  if (layout === "flat") {
    warnings.push("knowledge/index.md: legacy flat layout remains supported but is not canonical for new initialization");
    if (approvalReady) errors.push("knowledge/index.md: migrate the flat layout before approval-ready validation");
    validateLinks(files, knowledgeRoot, errors);
    return finish(repoId, layout, scanMode, coverage, files, errors, warnings);
  }
  if (layout !== "feature-oriented" && layout !== "repo-feature-oriented") {
    errors.push(`knowledge/index.md: unsupported layout \"${layout ?? "missing"}\"`);
  }

  for (const file of files.filter((candidate) => candidate.relativePath.startsWith("system/"))) {
    if (!["system/overview.md", "system/architecture.md"].includes(file.relativePath)) {
      errors.push(`knowledge/${file.relativePath}: unsupported system document`);
      continue;
    }
    validateDocumentMetadata(file, errors, false);
  }

  if (layout === "repo-feature-oriented") {
    validateRepoFeatures(files, rootMeta, scanMode, errors, warnings);
    validateAggregateStatuses(rootMeta, files, [], errors);
  } else if (layout === "feature-oriented") {
    warnings.push("knowledge/index.md: service-oriented feature layout remains supported for compatibility but is not canonical for new initialization");
    const servicesDir = path.join(knowledgeRoot, "services");
    const serviceDirs = fs.existsSync(servicesDir)
      ? fs.readdirSync(servicesDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
      : [];
    const declaredServices = Array.isArray(rootMeta.services)
      ? rootMeta.services
        .map((entry: unknown) => typeof entry === "string" ? entry : stringValue((entry as any)?.id))
        .filter((entry: string | null): entry is string => entry !== null)
      : [];
    if (!serviceDirs.length) errors.push("knowledge/services: at least one human-confirmed service is required");
    for (const service of serviceDirs) {
      if (!declaredServices.includes(service)) errors.push(`knowledge/index.md: service \"${service}\" is not declared in frontmatter services`);
      validateService(service, files, scanMode, errors, warnings);
    }
    for (const service of declaredServices) {
      if (!serviceDirs.includes(service)) errors.push(`knowledge/index.md: declared service \"${service}\" has no service directory`);
    }
    validateAggregateStatuses(rootMeta, files, serviceDirs, errors);
  }
  validateLinks(files, knowledgeRoot, errors);
  for (const status of ["stale", "conflicted"]) {
    if (files.some((file) => file.metadata?.status === status)) {
      (approvalReady ? errors : warnings).push(`knowledge: unresolved ${status} items block approval-ready validation`);
    }
  }

  return finish(repoId, layout, scanMode, coverage, files, errors, warnings);
}

function validateRepoFeatures(
  files: ParsedKnowledgeFile[],
  rootMeta: Record<string, any>,
  scanMode: string | null,
  errors: string[],
  warnings: string[],
): void {
  const documentsByCategory = new Map<KnowledgeCategory, ParsedKnowledgeFile[]>();
  for (const category of KNOWLEDGE_CATEGORIES) documentsByCategory.set(category, []);

  for (const file of files) {
    if (file.relativePath === "index.md" || file.relativePath.startsWith("system/")) continue;
    const segments = file.relativePath.split("/");
    const category = segments[0]!;
    if (!KNOWLEDGE_CATEGORIES.includes(category as KnowledgeCategory)) {
      errors.push(`knowledge/${file.relativePath}: unsupported knowledge category \"${category}\"`);
      continue;
    }
    if (segments.length !== 2) {
      errors.push(`knowledge/${file.relativePath}: feature documents must live directly under their category directory`);
      continue;
    }
    documentsByCategory.get(category as KnowledgeCategory)!.push(file);
    validateDocumentMetadata(file, errors, true, undefined, category);
  }

  validateCategoryCoverage("knowledge/index.md", rootMeta, documentsByCategory, scanMode, errors, warnings);
  const rootBody = files.find((candidate) => candidate.relativePath === "index.md")?.body ?? "";
  const references = indexReferences(rootBody);
  for (const documents of documentsByCategory.values()) {
    for (const file of documents) {
      const referenceCount = references.filter((reference) => reference === file.relativePath).length;
      if (referenceCount === 0) errors.push(`knowledge/index.md: feature document \"${file.relativePath}\" is not indexed`);
      if (referenceCount > 1) errors.push(`knowledge/index.md: feature document \"${file.relativePath}\" is indexed more than once`);
    }
  }
}

function validateCategoryCoverage(
  indexLabel: string,
  metadata: Record<string, any>,
  documentsByCategory: Map<KnowledgeCategory, ParsedKnowledgeFile[]>,
  scanMode: string | null,
  errors: string[],
  warnings: string[],
): void {
  const coverageEntries = Array.isArray(metadata.category_coverage)
    ? metadata.category_coverage as CoverageEntry[]
    : [];
  const coverageByCategory = new Map(coverageEntries.map((entry) => [entry.category, entry]));
  if (scanMode === "full") {
    for (const category of KNOWLEDGE_CATEGORIES) {
      const entry = coverageByCategory.get(category);
      if (!entry) {
        errors.push(`${indexLabel}: full scan must account for category \"${category}\"`);
      }
    }
  }
  for (const entry of coverageEntries) {
    if (!KNOWLEDGE_CATEGORIES.includes(entry.category as KnowledgeCategory)) {
      errors.push(`${indexLabel}: unsupported coverage category \"${entry.category ?? "missing"}\"`);
      continue;
    }
    if (!["covered", "not-applicable", "unknown"].includes(entry.status ?? "")) {
      errors.push(`${indexLabel}: category \"${entry.category}\" has invalid coverage status`);
      continue;
    }
    if (entry.status === "covered" && !(documentsByCategory.get(entry.category as KnowledgeCategory)?.length)) {
      errors.push(`${indexLabel}: category \"${entry.category}\" is covered but has no feature document`);
    }
    if (entry.status !== "covered") {
      if (!stringValue(entry.reason)) errors.push(`${indexLabel}: category \"${entry.category}\" requires a coverage reason`);
      if (!Array.isArray(entry.evidence) || entry.evidence.length === 0) {
        errors.push(`${indexLabel}: category \"${entry.category}\" requires coverage evidence`);
      }
      if (entry.status === "unknown") warnings.push(`${indexLabel}: category \"${entry.category}\" remains unknown`);
    }
  }
}

function validateService(
  service: string,
  files: ParsedKnowledgeFile[],
  scanMode: string | null,
  errors: string[],
  warnings: string[],
): void {
  const prefix = `services/${service}/`;
  const index = files.find((file) => file.relativePath === `${prefix}index.md`);
  if (!index) {
    errors.push(`knowledge/${prefix}index.md: service index missing`);
  } else if (!index.metadata) {
    errors.push(`knowledge/${prefix}index.md: structured frontmatter missing`);
  } else {
    if (index.metadata.service !== service) {
      errors.push(`knowledge/${prefix}index.md: service metadata must equal \"${service}\"`);
    }
    for (const field of ["purpose", "owner"]) {
      if (!stringValue(index.metadata[field])) errors.push(`knowledge/${prefix}index.md: frontmatter field \"${field}\" is required`);
    }
    validateStatusTrust(`knowledge/${prefix}index.md`, index.metadata, errors);
  }

  const serviceDocuments = files.filter((file) => file.relativePath.startsWith(prefix) && file !== index);
  const documentsByCategory = new Map<KnowledgeCategory, ParsedKnowledgeFile[]>();
  for (const category of KNOWLEDGE_CATEGORIES) documentsByCategory.set(category, []);
  for (const file of serviceDocuments) {
    const tail = file.relativePath.slice(prefix.length);
    const segments = tail.split("/");
    if (segments.length < 2) {
      errors.push(`knowledge/${file.relativePath}: feature documents must live under a category directory`);
      continue;
    }
    const category = segments[0]!;
    if (!KNOWLEDGE_CATEGORIES.includes(category as KnowledgeCategory)) {
      errors.push(`knowledge/${file.relativePath}: unsupported knowledge category \"${category}\"`);
      continue;
    }
    documentsByCategory.get(category as KnowledgeCategory)!.push(file);
    validateDocumentMetadata(file, errors, true, service, category);
  }

  const coverageEntries = Array.isArray(index?.metadata?.category_coverage)
    ? index.metadata.category_coverage as CoverageEntry[]
    : [];
  const coverageByCategory = new Map(coverageEntries.map((entry) => [entry.category, entry]));
  if (scanMode === "full") {
    for (const category of KNOWLEDGE_CATEGORIES) {
      const entry = coverageByCategory.get(category);
      if (!entry) {
        errors.push(`knowledge/${prefix}index.md: full scan must account for category \"${category}\"`);
        continue;
      }
      if (!["covered", "not-applicable", "unknown"].includes(entry.status ?? "")) {
        errors.push(`knowledge/${prefix}index.md: category \"${category}\" has invalid coverage status`);
        continue;
      }
      if (entry.status === "covered" && !(documentsByCategory.get(category)?.length)) {
        errors.push(`knowledge/${prefix}index.md: category \"${category}\" is covered but has no feature document`);
      }
      if (entry.status !== "covered") {
        if (!stringValue(entry.reason)) errors.push(`knowledge/${prefix}index.md: category \"${category}\" requires a coverage reason`);
        if (!Array.isArray(entry.evidence) || entry.evidence.length === 0) {
          errors.push(`knowledge/${prefix}index.md: category \"${category}\" requires coverage evidence`);
        }
        if (entry.status === "unknown") warnings.push(`knowledge/${prefix}index.md: category \"${category}\" remains unknown`);
      }
    }
  }
  for (const entry of coverageEntries) {
    if (!KNOWLEDGE_CATEGORIES.includes(entry.category as KnowledgeCategory)) {
      errors.push(`knowledge/${prefix}index.md: unsupported coverage category \"${entry.category ?? "missing"}\"`);
    }
  }
}

function validateDocumentMetadata(
  file: ParsedKnowledgeFile,
  errors: string[],
  featureDocument: boolean,
  service?: string,
  category?: string,
): void {
  const label = `knowledge/${file.relativePath}`;
  if (!file.metadata) {
    errors.push(`${label}: structured frontmatter missing`);
    return;
  }
  const fields = featureDocument
    ? ["feature", "category", "status", "trust", "owner", "topic_triggers", "path_triggers", "last_validated", "evidence"]
    : ["status", "trust", "owner", "topic_triggers", "path_triggers", "last_validated", "evidence"];
  for (const field of fields) {
    if (!(field in file.metadata)) errors.push(`${label}: frontmatter field \"${field}\" is required`);
  }
  for (const field of ["owner"]) {
    if (!stringValue(file.metadata[field])) errors.push(`${label}: frontmatter field \"${field}\" must be non-empty`);
  }
  for (const field of ["topic_triggers", "path_triggers", "evidence"]) {
    if (!Array.isArray(file.metadata[field])) errors.push(`${label}: frontmatter field \"${field}\" must be an array`);
  }
  if (featureDocument) {
    if (service !== undefined) {
      if (!("service" in file.metadata)) errors.push(`${label}: frontmatter field \"service\" is required`);
      else if (file.metadata.service !== service) errors.push(`${label}: service metadata must equal \"${service}\"`);
    }
    if (file.metadata.category !== category) errors.push(`${label}: category metadata must match directory \"${category}\"`);
    if (!stringValue(file.metadata.feature)) errors.push(`${label}: feature metadata must be non-empty`);
  }
  if (!file.body.trim()) errors.push(`${label}: empty placeholder documents are prohibited`);
  validateStatusTrust(label, file.metadata, errors);
}

function validateStatusTrust(label: string, metadata: Record<string, any>, errors: string[]): void {
  const status = metadata.status as KnowledgeStatus;
  const trust = stringValue(metadata.trust);
  if (!Object.hasOwn(STATUS_WEIGHT, status)) {
    errors.push(`${label}: invalid status \"${metadata.status ?? "missing"}\"`);
    return;
  }
  if (!trust || !STATUS_TRUST[status].has(trust)) {
    errors.push(`${label}: trust \"${trust ?? "missing"}\" is inconsistent with status \"${status}\"`);
  }
}

function validateAggregateStatuses(
  rootMeta: Record<string, any>,
  files: ParsedKnowledgeFile[],
  services: string[],
  errors: string[],
): void {
  const serviceStatuses: KnowledgeStatus[] = [];
  for (const service of services) {
    const prefix = `services/${service}/`;
    const serviceIndex = files.find((file) => file.relativePath === `${prefix}index.md`);
    const featureStatuses = files
      .filter((file) => file.relativePath.startsWith(prefix) && file !== serviceIndex)
      .map((file) => file.metadata?.status)
      .filter(isKnowledgeStatus);
    const expected = worstStatus(featureStatuses);
    if (expected && !matchesAggregate(serviceIndex?.metadata?.status, expected)) {
      errors.push(`knowledge/${prefix}index.md: aggregate status must be \"${expected}\"`);
    }
    if (isKnowledgeStatus(serviceIndex?.metadata?.status)) serviceStatuses.push(serviceIndex.metadata.status);
  }
  const systemStatuses = files
    .filter((file) => file.relativePath.startsWith("system/"))
    .map((file) => file.metadata?.status)
    .filter(isKnowledgeStatus);
  const repoFeatureStatuses = services.length === 0
    ? files
      .filter((file) => KNOWLEDGE_CATEGORIES.some((category) => file.relativePath.startsWith(`${category}/`)))
      .map((file) => file.metadata?.status)
      .filter(isKnowledgeStatus)
    : [];
  const expectedRoot = worstStatus([...serviceStatuses, ...systemStatuses, ...repoFeatureStatuses]);
  if (expectedRoot && !matchesAggregate(rootMeta.status, expectedRoot)) {
    errors.push(`knowledge/index.md: aggregate status must be \"${expectedRoot}\"`);
  }
}

function validateLinks(files: ParsedKnowledgeFile[], knowledgeRoot: string, errors: string[]): void {
  for (const file of files) {
    for (const match of file.body.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const raw = match[1]!.trim().replace(/^<|>$/g, "").split("#")[0]!;
      if (!raw || /^(?:https?:|mailto:)/i.test(raw)) continue;
      const resolved = path.resolve(path.dirname(file.absolutePath), decodeURIComponent(raw));
      const relative = path.relative(knowledgeRoot, resolved);
      if (relative.startsWith("..") || path.isAbsolute(relative)) {
        errors.push(`knowledge/${file.relativePath}: link escapes the knowledge boundary: ${raw}`);
      } else if (!fs.existsSync(resolved)) {
        errors.push(`knowledge/${file.relativePath}: broken link ${raw}`);
      }
    }
  }
}

export function parseKnowledgeFile(root: string, absolutePath: string, errors: string[], budget: ReadBudget, staged?: string): ParsedKnowledgeFile {
  const text = (staged ?? readBoundedText(absolutePath, MAX_REPOSITORY_TEXT_BYTES, `Knowledge document ${path.basename(absolutePath)}`, { noFollow: true, budget })).replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const relativePath = path.relative(root, absolutePath).replaceAll("\\", "/");
  if (!text.startsWith("---\n")) return { relativePath, absolutePath, text, body: text, metadata: null };
  const end = text.indexOf("\n---\n", 4);
  if (end === -1) {
    errors.push(`knowledge/${relativePath}: frontmatter closing delimiter missing`);
    return { relativePath, absolutePath, text, body: text, metadata: null };
  }
  try {
    const metadata = parseYaml(text.slice(4, end)) as Record<string, any>;
    return { relativePath, absolutePath, text, body: text.slice(end + 5), metadata };
  } catch (error) {
    errors.push(`knowledge/${relativePath}: invalid YAML frontmatter: ${String(error)}`);
    return { relativePath, absolutePath, text, body: text.slice(end + 5), metadata: null };
  }
}

function finish(
  repoId: string,
  layout: string | null,
  scanMode: string | null,
  coverage: string | null,
  files: ParsedKnowledgeFile[],
  errors: string[],
  warnings: string[],
): KnowledgeValidationResult {
  const artifactHashes: Record<string, string> = {};
  const semanticParts: string[] = [];
  const semanticHashes: Record<string, string> = {};
  for (const file of [...files].sort((a, b) => a.relativePath.localeCompare(b.relativePath))) {
    artifactHashes[file.relativePath] = `sha256:${sha256(file.text)}`;
    const semantic = semanticFile(file);
    semanticHashes[file.relativePath] = `sha256:${sha256(semantic)}`;
    semanticParts.push(`${file.relativePath}\n${semantic}`);
  }
  return {
    status: errors.length ? "invalid" : "valid",
    repo_id: repoId,
    layout: layout ?? null,
    scan_mode: scanMode ?? null,
    coverage: coverage ?? null,
    content_revision: `sha256:${sha256(semanticParts.join("\n\u0000\n"))}`,
    artifact_hashes: artifactHashes,
    semantic_hashes: semanticHashes,
    declared_status: files.find((file) => file.relativePath === "index.md")?.metadata?.status,
    errors: [...new Set(errors)].sort(),
    warnings: [...new Set(warnings)].sort(),
  };
}

function semanticFile(file: ParsedKnowledgeFile): string {
  if (!file.metadata) return file.body.trimEnd();
  const metadata = { ...file.metadata };
  for (const field of ["status", "trust", "approval", "approved_at"]) delete metadata[field];
  return `${stableJson(metadata)}\n---\n${file.body.trimEnd()}`;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export const MAX_KNOWLEDGE_DEPTH = 32;

function walkMarkdown(root: string, errors: string[]): string[] {
  const files: string[] = [];
  const walk = (directory: string, depth: number) => {
    if (depth > MAX_KNOWLEDGE_DEPTH) {
      errors.push(`${path.relative(root, directory).split(path.sep).slice(0, 4).join("/")}/...: knowledge directory nesting exceeds ${MAX_KNOWLEDGE_DEPTH} levels; flatten or remove the deep directory chain`);
      return;
    }
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = path.join(directory, entry.name);
      // Migration snapshots are independent references, never canonical approval inputs.
      if (depth === 0 && entry.isDirectory() && entry.name === "adopted") continue;
      if (entry.isDirectory()) walk(absolute, depth + 1);
      else if (entry.isFile() && entry.name.endsWith(".md")) files.push(absolute);
    }
  };
  walk(root, 0);
  return files;
}

// An edited index may itself require human review even when all its children are approved.
function matchesAggregate(status: unknown, expected: KnowledgeStatus): boolean {
  return status === expected || (status === "draft" && expected === "approved");
}

function worstStatus(statuses: KnowledgeStatus[]): KnowledgeStatus | undefined {
  return [...statuses].sort((a, b) => STATUS_WEIGHT[b] - STATUS_WEIGHT[a])[0];
}

function isKnowledgeStatus(value: unknown): value is KnowledgeStatus {
  return typeof value === "string" && Object.hasOwn(STATUS_WEIGHT, value);
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
