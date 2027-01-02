import { adoptedReferences, referenceFile, type ReferenceSource } from "./references.js";
import * as path from "node:path";
import { selectCandidates, type RankedCandidate } from "../context/candidate-ranker.js";
import { defaultContextResolverIo, parseIndexReferences } from "../context/index-reader.js";
import { assertKnowledgeDocumentFile } from "../context/knowledge-document.js";
import { approvalRecordFor, normalizeStatus, normalizeTrust, stringArray, stringValue } from "../context/resolver.js";
import { matchTriggers } from "../context/trigger-matcher.js";
import type { ContextDiagnostic, ContextResolverIo, KnowledgeStatus, KnowledgeTrust } from "../context/types.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { projectPath } from "../framework/paths.js";
import { CliError } from "../types/index.js";
import { createReadBudget, readBoundedText } from "../utils/filesystem.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { sha256 } from "../utils/hashing.js";
import { parseKnowledgeFile } from "./validator.js";
import { bodyLines, parseSections, sectionOwnText, sectionText, slugifyHeading, type KnowledgeSection } from "./sections.js";
import { resolveKnowledgeValidationTarget } from "./target-resolver.js";

/**
 * Read-only, deterministic knowledge queries shared by the CLI and the MCP server. Everything
 * here reuses the resolver's index parsing, trigger matching, ranking, approval-drift check and
 * document-file safety check; nothing writes, and nothing interprets meaning.
 */

/** Hard limits that bound every response and every request. */
export const KNOWLEDGE_QUERY_LIMITS = {
  maxPaths: 500,
  maxTopics: 100,
  maxArgumentChars: 1024,
  maxDocuments: 50,
  maxIndexEntries: 1000,
  /** Bytes of section text one resolve response may carry. */
  maxResolveTextBytes: 96 * 1024,
  /** Bytes of document or section text one read response may carry. */
  maxReadBytes: 64 * 1024,
} as const;

export interface KnowledgeSource {
  knowledgeRoot: string;
  repoRoot: string;
  repoId: string;
  /** Authoritative human-approval record when the control repo holds it (a workspace member). */
  approvalRecord?: unknown;
  /** Re-reads the approval record on every load, so a revoked approval is never served from a stale copy. */
  approvalRecordProvider?: () => unknown;
  io?: ContextResolverIo;
  references?: ReferenceSource;
}

/** Why approved labels are, or are not, trusted. Approval itself stays a human-only action. */
export interface KnowledgeApprovalReport {
  state: "matches-approved" | "changed-since-approval" | "not-approved" | "unknown" | "not-checked";
  hint: string;
}

const APPROVAL_HINTS: Record<KnowledgeApprovalReport["state"], string> = {
  "matches-approved": "Approved documents match the recorded human approval.",
  "changed-since-approval": "Knowledge changed after it was approved; approved labels were demoted to draft. A human must re-approve (knowledge-approve).",
  "not-approved": "Documents claim approval but no human approval record exists; labels were demoted to draft. A human must approve (knowledge-approve).",
  unknown: "The approval record could not be verified; approved labels were demoted to draft. Run poimen knowledge validate.",
  "not-checked": "No document claims approval, so no approval check was needed.",
};

export type MinTrust = "any" | "draft" | "approved";

export interface KnowledgeDocumentInfo {
  /** `verified`: claims approval and a matching human approval backs it; `demoted`: claims approval but is treated as draft; `none`: claims none. */
  approval: "verified" | "demoted" | "none";
  id: string;
  /** Relative to the knowledge root, `/`-separated. */
  path: string;
  status: KnowledgeStatus;
  trust: KnowledgeTrust;
  classification: string;
  provenance?: "adopted";
  source_path?: string;
  last_validated_commit: string | null;
}

interface StoreDocument extends KnowledgeDocumentInfo {
  absolutePath: string;
  metadata: Record<string, unknown>;
  topicTriggers: string[];
  pathTriggers: string[];
  candidate: RankedCandidate;
  directories?: string[];
  referenceRevision?: string;
}

export interface KnowledgeStore {
  source: KnowledgeSource;
  indexRevision: string;
  indexMetadata: Record<string, unknown> | null;
  documents: StoreDocument[];
  diagnostics: ContextDiagnostic[];
  approval: KnowledgeApprovalReport;
}

/** Resolves the knowledge root for the configured repository (or a registered member by id). */
export function resolveKnowledgeSource(cwd: string, repositoryId?: string): KnowledgeSource {
  const target = resolveKnowledgeValidationTarget(cwd, repositoryId);
  // Anchor the jail to the configured knowledge directory itself, never to wherever index.md resolves.
  const knowledgeRoot = target.targetKnowledgeRoot;
  let approvalRecordProvider: (() => unknown) | undefined;
  if (target.selectedByRepositoryId) {
    const discovery = discoverNamespace(path.resolve(cwd));
    if (discovery.status === "configured") {
      const projectFile = path.join(target.controlRoot, projectPath(discovery.ns, "project.yaml"));
      approvalRecordProvider = () => approvalRecordFor(readBoundedYaml(projectFile) as any, target.targetRepositoryId) ?? null;
    }
  }
  const location = { knowledgeRoot, repoRoot: target.targetRepositoryPath, repoId: target.targetRepositoryId };
  return { ...location, approvalRecordProvider, references: { ...location, controlRoot: target.controlRoot, projectDir: target.projectDir } };
}

/** Index-first selection. Verify adopted approvals against the original bytes before exposing them. */
export function loadKnowledgeStore(source: KnowledgeSource, options: { allowEmpty?: boolean } = {}): KnowledgeStore {
  const io = source.io ?? defaultContextResolverIo();
  const root = source.knowledgeRoot;
  const diagnostics: ContextDiagnostic[] = [];
  const documents: StoreDocument[] = [];
  const referenceBudget = createReadBudget(64 * 1024 * 1024, "Adopted reference verification");
  for (const { entry, file, approved, approval, directories } of source.references ? adoptedReferences(source.references, diagnostics) : []) {
    const relativePath = `adopted/${entry.path}`;
    const status = approved ? "approved" : "draft";
    // A separate human approval is meaningful only while the indexed bytes still match.
    const hash = sha256(readBoundedText(file, 1024 * 1024, entry.path, { noFollow: true, budget: referenceBudget }));
    if (hash !== entry.sha256) {
      diagnostics.push({ state: "stale", repo_id: source.repoId, relative_path: relativePath, reasons: ["Adopted reference changed. Re-index before use."] });
      continue;
    }
    documents.push({
      id: relativePath, path: relativePath, status, trust: status, approval: approved ? "verified" : "none",
      provenance: "adopted", source_path: entry.path, classification: "adopted-reference", last_validated_commit: null,
      absolutePath: file, metadata: {}, topicTriggers: entry.topic_triggers, pathTriggers: [], directories,
      referenceRevision: sha256(JSON.stringify([source.repoId, entry.path, hash, status, approval, entry.topic_triggers])),
      candidate: { repoId: source.repoId, knowledgeId: relativePath, category: entry.category, relativePath, absolutePath: file,
        indexRevision: `adopted:${entry.sha256}`, status, trust: status, reasons: [], metadataBytes: 0, adoptedSha: entry.sha256 },
    });
  }
  if ((documents.length || options.allowEmpty) && !io.exists(path.join(root, "index.md"))) {
    return { source, indexRevision: `adopted:${sha256(JSON.stringify(documents.map(doc => doc.candidate.indexRevision)))}`, indexMetadata: null,
      documents, diagnostics, approval: { state: "not-checked", hint: documents.length ? "Only independently indexed references are available." : "No repository knowledge." } };
  }
  let indexFile: string;
  try { indexFile = assertKnowledgeDocumentFile(root, "index.md"); }
  catch (error) { throw new CliError(`Knowledge index is not usable: ${error instanceof Error ? error.message : String(error)}`); }
  if (!io.exists(indexFile)) throw new CliError("The knowledge index (index.md) is missing.");
  const indexText = io.readIndex(indexFile);
  const indexRevision = `sha256:${sha256(indexText)}`;
  let indexMetadata: Record<string, unknown> | null = null;
  try { indexMetadata = io.readFrontmatter(indexFile).metadata; } catch { indexMetadata = null; }

  let approvalChecked = false;
  let drifted = false;
  let approvalState: KnowledgeApprovalReport["state"] = "not-checked";
  const approvalDrift = (): boolean => {
    if (approvalChecked) return drifted;
    approvalChecked = true;
    // Only a verified match can retain approved trust.
    try {
      const state = io.approvalState?.(source.repoRoot, root, source.repoId, source.approvalRecordProvider ? source.approvalRecordProvider() : source.approvalRecord);
      approvalState = state ?? "unknown";
      drifted = state !== "matches-approved";
    } catch { drifted = true; approvalState = "unknown"; }
    if (drifted) diagnostics.push({ state: "stale", repo_id: source.repoId, reasons: ["approved labels are treated as draft: no matching human approval record for the current knowledge content"] });
    return drifted;
  };

  if (indexMetadata?.status === "approved" && approvalDrift()) indexMetadata = { ...indexMetadata, status: "draft", trust: "draft" };
  for (const reference of parseIndexReferences(indexText)) {
    let absolutePath: string;
    try {
      absolutePath = assertKnowledgeDocumentFile(root, reference);
      if (!io.exists(absolutePath)) { diagnostics.push({ state: "unavailable", repo_id: source.repoId, relative_path: reference, reasons: ["indexed knowledge document is missing"] }); continue; }
    } catch (error) {
      diagnostics.push({ state: "blocked", repo_id: source.repoId, relative_path: reference, reasons: [error instanceof Error ? error.message : String(error)] });
      continue;
    }
    let metadata: Record<string, unknown>;
    let metadataBytes: number;
    try {
      const frontmatter = io.readFrontmatter(absolutePath);
      metadata = frontmatter.metadata && typeof frontmatter.metadata === "object" ? frontmatter.metadata : {};
      metadataBytes = frontmatter.bytesRead;
    } catch (error) {
      diagnostics.push({ state: "blocked", repo_id: source.repoId, relative_path: reference, reasons: [`unreadable frontmatter: ${error instanceof Error ? error.message : String(error)}`] });
      continue;
    }
    const claimedStatus = normalizeStatus(metadata.status);
    const claimedTrust = normalizeTrust(metadata.trust, claimedStatus);
    const claimsApproval = claimedStatus === "approved" || claimedTrust === "approved" || claimedTrust === "verified";
    const demote = claimsApproval && approvalDrift();
    const approval: KnowledgeDocumentInfo["approval"] = !claimsApproval ? "none" : demote ? "demoted" : "verified";
    const status = demote && claimedStatus === "approved" ? "draft" : claimedStatus;
    const trust = demote && (claimedTrust === "approved" || claimedTrust === "verified") ? "draft" : claimedTrust;
    const id = stringValue(metadata.feature) ?? stringValue(metadata.id) ?? path.basename(reference, ".md");
    const topicTriggers = stringArray(metadata.topic_triggers ?? metadata.context_triggers);
    const pathTriggers = stringArray(metadata.path_triggers);
    const category = reference.split("/")[0] ?? "system";
    documents.push({
      id, path: reference, status, trust, approval,
      classification: stringValue(metadata.classification) ?? stringValue(metadata.category) ?? category,
      last_validated_commit: stringValue(metadata.last_validated_commit) ?? null,
      absolutePath, metadata: { ...metadata, status, trust }, topicTriggers, pathTriggers,
      candidate: { repoId: source.repoId, knowledgeId: id, category, relativePath: reference, absolutePath, indexRevision, status, trust, reasons: [], metadataBytes },
    });
  }
  return { source, indexRevision, indexMetadata, documents, diagnostics, approval: { state: approvalState, hint: APPROVAL_HINTS[approvalState] } };
}

function publicInfo(doc: StoreDocument): KnowledgeDocumentInfo {
  return { ...(doc.provenance ? { provenance: doc.provenance, source_path: doc.source_path } : {}), id: doc.id, path: doc.path, status: doc.status, trust: doc.trust, approval: doc.approval, classification: doc.classification, last_validated_commit: doc.last_validated_commit };
}

function checkList(name: string, values: string[], maxItems: number): string[] {
  if (values.length > maxItems) throw new CliError(`Too many ${name}: ${values.length} (limit ${maxItems}).`);
  for (const value of values) {
    if (typeof value !== "string" || !value.trim()) throw new CliError(`Each ${name} entry must be a non-empty string.`);
    if (value.length > KNOWLEDGE_QUERY_LIMITS.maxArgumentChars || value.includes("\0")) throw new CliError(`A ${name} entry is too long or contains a NUL byte.`);
  }
  return values;
}

/** Truncates to a byte budget on a character boundary. */
function truncateUtf8(text: string, maxBytes: number): { text: string; truncated: boolean } {
  const buffer = Buffer.from(text, "utf8");
  if (buffer.length <= maxBytes) return { text, truncated: false };
  let end = maxBytes;
  while (end > 0 && (buffer[end]! & 0xc0) === 0x80) end -= 1;
  return { text: buffer.subarray(0, end).toString("utf8"), truncated: true };
}

interface LoadedBody { lines: string[]; sections: KnowledgeSection[]; }

function loadBody(store: KnowledgeStore, doc: StoreDocument): LoadedBody {
  if (!doc.provenance && [store.indexMetadata?.status, store.indexMetadata?.trust].some(value => value === "stale" || value === "conflicted" || value === "contradicted")) {
    throw new CliError("Stale or conflicted knowledge must be reconciled before use.");
  }
  if (doc.status === "stale" || doc.status === "conflicted" || doc.trust === "conflicted" || doc.trust === "stale") throw new CliError("Stale or conflicted knowledge must be reconciled before use.");
  if (doc.provenance === "adopted") {
    const file = referenceFile(store.source.references!, doc.source_path!, doc.directories!);
    const text = readBoundedText(file, 1024 * 1024, doc.path, { noFollow: true });
    if (sha256(text) !== doc.candidate.adoptedSha) throw new CliError("Adopted reference changed. Re-index before use.");
    const lines = bodyLines(text);
    return { lines, sections: parseSections(lines) };
  }
  const errors: string[] = [];
  const parsed = parseKnowledgeFile(store.source.knowledgeRoot, doc.absolutePath, errors, createReadBudget(16 * 1024 * 1024, "Knowledge read"));
  if (errors.length) throw new CliError(errors.join("; "));
  const lines = bodyLines(parsed.body);
  return { lines, sections: parseSections(lines) };
}

export interface ResolvedSection { id: string; title: string; level: number; text?: string; truncated?: boolean; omitted?: boolean }
export interface ResolvedDocument extends KnowledgeDocumentInfo {
  reasons: string[];
  /** Sections whose heading mentions a topic or whose own text names a changed path. */
  sections: ResolvedSection[];
  /** Every section id and title, only when no section matched (so callers can pull one). */
  outline?: Array<{ id: string; title: string; level: number }>;
}
export interface KnowledgeResolveResult {
  status: "resolved";
  repo_id: string;
  index_revision: string;
  approval: KnowledgeApprovalReport;
  min_trust: MinTrust;
  /** Documents that matched but were left out by min_trust (pull them with knowledge_read if needed). */
  excluded_by_min_trust: number;
  documents: ResolvedDocument[];
  diagnostics: ContextDiagnostic[];
  truncated: boolean;
  limits: { max_documents: number; max_text_bytes: number };
}

export interface KnowledgeResolveInput { paths?: string[]; topics?: string[]; withSections?: boolean; minTrust?: MinTrust }

/** approved: status approved and trust approved/verified; draft: also drafts; any: all selectable references. */
function meetsMinTrust(doc: KnowledgeDocumentInfo, minTrust: MinTrust): boolean {
  if (minTrust === "any") return true;
  const approved = doc.status === "approved" && (doc.trust === "approved" || doc.trust === "verified");
  if (minTrust === "approved") return approved;
  return approved || (doc.status === "draft" && doc.trust === "draft");
}

/** True when `text` names `file` as a complete path reference (not a prefix of a longer name). */
function namesPath(text: string, file: string): boolean {
  const escaped = file.replace(/[\\^$+?.()|{}\[\]*]/g, "\\$&");
  return new RegExp(`(?<![\\w./-])${escaped}(?![\\w-])(?!\\.\\w)`).test(text);
}

const normalizePathText = (value: string): string => value.trim().replaceAll("\\", "/").replace(/^\.\//, "");

/** Task-less resolve: path/topic triggers -> ranked docs -> matching sections. */
export function resolveKnowledge(store: KnowledgeStore, input: KnowledgeResolveInput): KnowledgeResolveResult {
  const paths = checkList("path", input.paths ?? [], KNOWLEDGE_QUERY_LIMITS.maxPaths);
  const topics = checkList("topic", input.topics ?? [], KNOWLEDGE_QUERY_LIMITS.maxTopics);
  if (!paths.length && !topics.length) throw new CliError("Provide at least one path or topic to resolve.");
  const candidates = store.documents.map((doc) => ({
    ...doc.candidate,
    reasons: matchTriggers({ topics, changedPaths: paths, topicTriggers: doc.topicTriggers, pathTriggers: doc.pathTriggers }),
  }));
  const decision = selectCandidates(candidates, "knowledge-aware");
  const byPath = new Map(store.documents.map((doc) => [doc.path, doc]));
  const diagnostics = [...store.diagnostics];
  for (const { candidate, reason } of decision.rejected) {
    if (reason.startsWith("no topic")) continue; // not a finding: the document simply does not apply
    diagnostics.push({ state: candidate.status === "conflicted" || candidate.trust === "conflicted" ? "conflicted" : "rejected", repo_id: candidate.repoId, knowledge_id: candidate.knowledgeId, relative_path: candidate.relativePath, reasons: [reason, ...candidate.reasons] });
  }
  const minTrust: MinTrust = input.minTrust ?? "any";
  if (!["any", "draft", "approved"].includes(minTrust)) throw new CliError(`Invalid min trust "${String(minTrust)}"; use approved, draft or any.`);
  const eligible = decision.selected.filter((candidate) => meetsMinTrust(publicInfo(byPath.get(candidate.relativePath)!), minTrust));
  const excludedByMinTrust = decision.selected.length - eligible.length;
  const chosen = eligible.slice(0, KNOWLEDGE_QUERY_LIMITS.maxDocuments);
  let truncated = eligible.length > chosen.length;
  let remaining: number = KNOWLEDGE_QUERY_LIMITS.maxResolveTextBytes;
  const changed = paths.map(normalizePathText).filter(Boolean);
  const documents: ResolvedDocument[] = [];
  for (const candidate of chosen) {
    const doc = byPath.get(candidate.relativePath)!;
    const matchedTopics = candidate.reasons.filter((reason) => reason.startsWith("topic:")).map((reason) => reason.slice(6));
    const queryTopics = [...topics.map((topic) => topic.trim().toLocaleLowerCase("en-US").replace(/\s+/g, " ")), ...matchedTopics].filter(Boolean);
    let body: LoadedBody;
    try { body = loadBody(store, doc); }
    catch (error) {
      diagnostics.push({ state: "blocked", repo_id: candidate.repoId, knowledge_id: doc.id, relative_path: doc.path, reasons: [error instanceof Error ? error.message : String(error)] });
      continue;
    }
    const matched = body.sections.filter((section) => {
      const heading = section.title.toLocaleLowerCase("en-US");
      const headingSlug = slugifyHeading(section.title);
      if (queryTopics.some((topic) => heading.includes(topic) || headingSlug === slugifyHeading(topic))) return true;
      const own = sectionOwnText(body.lines, section).replaceAll("\\", "/");
      return changed.some((file) => namesPath(own, file));
    });
    // Sections nest: when an ancestor is already selected its text covers the descendant.
    const outer: KnowledgeSection[] = [];
    let coveredUntil = -1;
    for (const section of matched) { // document order; sections nest, so a start inside the covered range is a descendant
      if (section.startLine < coveredUntil) continue;
      outer.push(section);
      coveredUntil = section.endLine;
    }
    const sections: ResolvedSection[] = outer.map((section) => {
      const entry: ResolvedSection = { id: section.id, title: section.title, level: section.level };
      if (input.withSections) {
        if (remaining <= 0) { entry.omitted = true; truncated = true; }
        else {
          const cut = truncateUtf8(sectionText(body.lines, section), remaining);
          entry.text = cut.text;
          remaining -= Buffer.byteLength(cut.text, "utf8");
          if (cut.truncated) { entry.truncated = true; truncated = true; }
        }
      }
      return entry;
    });
    documents.push({
      ...publicInfo(doc), reasons: candidate.reasons, sections,
      ...(sections.length ? {} : { outline: body.sections.map((section) => ({ id: section.id, title: section.title, level: section.level })) }),
    });
  }
  return {
    status: "resolved", repo_id: store.source.repoId, index_revision: store.indexRevision, approval: store.approval, min_trust: minTrust, excluded_by_min_trust: excludedByMinTrust, documents, diagnostics, truncated,
    limits: { max_documents: KNOWLEDGE_QUERY_LIMITS.maxDocuments, max_text_bytes: KNOWLEDGE_QUERY_LIMITS.maxResolveTextBytes },
  };
}

export interface KnowledgeReadResult extends KnowledgeDocumentInfo {
  frontmatter: Record<string, unknown>;
  section: { id: string; title: string; level: number } | null;
  /** Section ids of the document, so a truncated or whole read can be followed by a section read. */
  outline: Array<{ id: string; title: string; level: number }>;
  content: string;
  truncated: boolean;
  total_bytes: number;
}

function findDocument(store: KnowledgeStore, reference: string): StoreDocument {
  const text = reference.trim();
  if (!text || text.length > KNOWLEDGE_QUERY_LIMITS.maxArgumentChars || text.includes("\0")) throw new CliError("Provide a document id or a knowledge-relative path (at most 1024 characters).");
  const exact = store.documents.filter((doc) => doc.id === text);
  if (exact.length === 1) return exact[0]!;
  if (!exact.length && (text.includes("/") || text.includes("\\") || text.endsWith(".md"))) {
    const relative = normalizePathText(text);
    if (/^[A-Za-z]:/.test(relative)) throw new CliError(`Absolute paths are not allowed: ${reference}`);
    // The jail: absolute paths, `..`, symlinks leaving the root and non-regular files are refused here.
    try { assertKnowledgeDocumentFile(store.source.knowledgeRoot, relative); }
    catch (error) { throw new CliError(`Path refused: ${error instanceof Error ? error.message : String(error)}`); }
    const found = store.documents.find((doc) => doc.path === relative);
    if (!found) throw new CliError(`Not an indexed knowledge document: ${reference}`);
    return found;
  }
  const matches = exact;
  if (!matches.length) throw new CliError(`No indexed knowledge document has id "${text}".`);
  if (matches.length > 1) throw new CliError(`Document id "${text}" is ambiguous; use one of the paths: ${matches.map((doc) => doc.path).join(", ")}`);
  return matches[0]!;
}

/** Frontmatter plus the whole body or one section (by slug id), bounded by `maxReadBytes`. */
export function readKnowledge(store: KnowledgeStore, reference: string, sectionId?: string): KnowledgeReadResult {
  const doc = findDocument(store, reference);
  const body = loadBody(store, doc);
  const outline = body.sections.map((section) => ({ id: section.id, title: section.title, level: section.level }));
  let content: string;
  let section: KnowledgeReadResult["section"] = null;
  if (sectionId !== undefined) {
    const found = body.sections.find((candidate) => candidate.id === sectionId);
    if (!found) throw new CliError(`No section "${sectionId}" in ${doc.path}. Available: ${outline.map((entry) => entry.id).join(", ") || "(no headings)"}`);
    content = sectionText(body.lines, found);
    section = { id: found.id, title: found.title, level: found.level };
  } else content = body.lines.join("\n");
  const cut = truncateUtf8(content, KNOWLEDGE_QUERY_LIMITS.maxReadBytes);
  return { ...publicInfo(doc), frontmatter: doc.metadata, section, outline, content: cut.text, truncated: cut.truncated, total_bytes: Buffer.byteLength(content, "utf8") };
}

export interface KnowledgeIndexResult {
  repo_id: string;
  index_revision: string;
  index_frontmatter: Record<string, unknown> | null;
  approval: KnowledgeApprovalReport;
  document_count: number;
  documents: Array<KnowledgeDocumentInfo & { topic_triggers: string[]; path_triggers: string[] }>;
  diagnostics: ContextDiagnostic[];
  truncated: boolean;
}

/** Index summary: frontmatter-derived fields only, never bodies. */
export function summarizeKnowledgeIndex(store: KnowledgeStore): KnowledgeIndexResult {
  const shown = store.documents.slice(0, KNOWLEDGE_QUERY_LIMITS.maxIndexEntries);
  return {
    repo_id: store.source.repoId, index_revision: store.indexRevision, index_frontmatter: store.indexMetadata, approval: store.approval,
    document_count: store.documents.length,
    documents: shown.map((doc) => ({ ...publicInfo(doc), topic_triggers: doc.topicTriggers, path_triggers: doc.pathTriggers })),
    diagnostics: store.diagnostics, truncated: store.documents.length > shown.length,
  };
}
