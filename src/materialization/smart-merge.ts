import { spawnSync } from "node:child_process";
import * as path from "node:path";
import { Plan, PlanEntry, TargetRepoContext } from "../types/index.js";
import { NamespaceContext } from "../framework/namespace.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { diffOps, splitLines } from "../utils/text-diff.js";
import { contentHash, readVerifiedBaseline } from "./generation-ledger.js";
import { mergeGeneratedFile, mergeSyntax } from "./merge/structured.js";
import { checkInvariants } from "./merge/invariants.js";

/**
 * Smart Merge planning (D-089): for every generated-file CONFLICT, compute a
 * proposal and decide whether it may be approved as part of the safe group.
 *
 * Only a clean three-way merge against a VERIFIED baseline (content-addressed
 * store or git history, each checked against the ledger hash) that passes the
 * guardrail invariants and has a syntax-validated format is group-safe.
 * Legacy files without provenance get conservative two-way proposals that are
 * never group-safe. Interactive bulk approval (`bulkSafe`) additionally covers
 * one legacy shape: the local file only lacks lines the current render adds,
 * so accepting restores Poimen content and drops nothing local. Nothing here
 * writes to disk.
 */

export type ProposalCategory =
  | "clean-merge"
  | "review-merge"
  | "overlap"
  | "legacy-poimen-only"
  | "legacy-local-only"
  | "legacy-divergent"
  | "invalid-local";

export type BaselineSource = "baseline-store" | "git-history" | "unavailable" | "none";

export interface SmartProposal {
  path: string;
  owner: string;
  category: ProposalCategory;
  /** True only for verified, clean, invariant-respecting merges in validated formats (`--strategy smart`). */
  groupSafe: boolean;
  /**
   * Eligible for the interactive "Accept All Safe Merges" bulk approval:
   * every group-safe merge, plus legacy files whose only difference is lines
   * the current render adds. Never set for overlaps, heuristic proposals,
   * adoptions, unvalidated formats, malformed files, or guardrail findings.
   */
  bulkSafe: boolean;
  /** Proposed final content; absent when no safe candidate exists. */
  content?: string;
  /** Keep the local file and record it as adopted (legacy local-only), instead of writing content. */
  adoptLocal?: boolean;
  baselineSource: BaselineSource;
  explanation: string[];
  violations: string[];
  local: string;
  render: string;
}

export const CATEGORY_LABEL: Record<ProposalCategory, string> = {
  "clean-merge": "clean merge (verified baseline)",
  "review-merge": "merge needs review",
  "overlap": "overlapping changes",
  "legacy-poimen-only": "no provenance, Poimen additions only",
  "legacy-local-only": "no provenance, local additions only",
  "legacy-divergent": "no provenance, both sides differ",
  "invalid-local": "local file is malformed",
};

/** Find a verified merge base: the content-addressed store first, then git history. Never reconstructed. */
export function resolveBaseline(root: string, ns: NamespaceContext, relPath: string, sha: string): { content?: string; source: BaselineSource } {
  const stored = readVerifiedBaseline(root, ns, sha);
  if (stored !== undefined) return { content: stored, source: "baseline-store" };
  const fromGit = gitBaseline(root, relPath, sha);
  return fromGit !== undefined ? { content: fromGit, source: "git-history" } : { source: "unavailable" };
}

const GIT_HISTORY_LIMIT = 50;

function git(root: string, args: string[]): string | undefined {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", shell: false, timeout: 10_000, maxBuffer: 16 * 1024 * 1024 });
  return result.status === 0 ? result.stdout : undefined;
}

function gitBaseline(root: string, relPath: string, sha: string): string | undefined {
  if (git(root, ["rev-parse", "--is-inside-work-tree"])?.trim() !== "true") return undefined;
  const candidates = [":" + relPath, "HEAD:" + relPath];
  const revisions = git(root, ["log", `-n${GIT_HISTORY_LIMIT}`, "--format=%H", "--", relPath])?.split("\n").filter(Boolean) ?? [];
  candidates.push(...revisions.map((rev) => `${rev}:${relPath}`));
  for (const spec of candidates) {
    const text = git(root, ["show", spec]);
    if (text !== undefined && contentHash(text) === sha) return text;
  }
  return undefined;
}

function twoWay(local: string, render: string): "poimen-only" | "local-only" | "divergent" {
  const ops = diffOps(splitLines(local), splitLines(render));
  if (!ops) return "divergent";
  const removes = ops.some((op) => op.kind === "-"), adds = ops.some((op) => op.kind === "+");
  if (!removes) return "poimen-only";
  if (!adds) return "local-only";
  return "divergent";
}

function legacyProposal(entry: PlanEntry, local: string, render: string, source: BaselineSource): SmartProposal {
  const shape = twoWay(local, render);
  const why = source === "unavailable"
    ? "the ledger baseline could not be found in the baseline store or git history, so changes cannot be attributed"
    : "no ledger record proves which side changed this file, so changes cannot be attributed";
  const common = { path: entry.path, owner: entry.owner, groupSafe: false, bulkSafe: false, baselineSource: source, local, render };
  if (shape === "poimen-only") {
    // An empty local file "only lacks lines" too, but emptying it may be deliberate: keep it individual.
    const validated = mergeSyntax(entry.path, local) === "valid" && mergeSyntax(entry.path, render) === "valid";
    const violations = validated ? checkInvariants(entry.path, render, render) : [];
    const explanation = [why, "the current render only adds lines to the local file; the proposal is the current render (confirm you did not delete those lines on purpose)"];
    if (!validated) explanation.push("the local file or proposed result lacks valid syntax for bulk approval");
    return { ...common, category: "legacy-poimen-only", content: render, violations, bulkSafe: validated && !violations.length && local.trim() !== "", explanation };
  }
  if (shape === "local-only") {
    return { ...common, category: "legacy-local-only", adoptLocal: true, violations: checkInvariants(entry.path, render, local),
      explanation: [why, "the local file only adds lines to the current render; the proposal keeps the local file and records the current render as its baseline"] };
  }
  return { ...common, category: "legacy-divergent", violations: [],
    explanation: [why, "both sides have lines the other lacks; choose the Poimen version or keep the local file"] };
}

export function planSmartMerge(plan: Plan, target: TargetRepoContext, ns: NamespaceContext): SmartProposal[] {
  return plan.entries
    .filter((entry) => entry.action === "CONFLICT" && entry.proposedContent !== undefined)
    .map((entry) => proposalFor(entry, target, ns));
}

function proposalFor(entry: PlanEntry, target: TargetRepoContext, ns: NamespaceContext): SmartProposal {
  const local = readTextIfExists(path.join(target.root, entry.path)) ?? "";
  const render = entry.proposedContent!;
  if (entry.classification !== "local-modification" || !entry.baselineSha256) return legacyProposal(entry, local, render, "none");
  const baseline = resolveBaseline(target.root, ns, entry.path, entry.baselineSha256);
  if (baseline.content === undefined) return legacyProposal(entry, local, render, baseline.source);

  const result = mergeGeneratedFile(entry.path, baseline.content, local, render);
  const common = { path: entry.path, owner: entry.owner, bulkSafe: false, baselineSource: baseline.source, local, render };
  const source = `verified baseline from the ${baseline.source === "baseline-store" ? "baseline store" : "git history"}`;
  if (result.kind === "invalid-input") {
    return { ...common, category: "invalid-local", groupSafe: false, violations: [], explanation: [`${result.problem}; it cannot be merged automatically`] };
  }
  if (result.kind === "clean" || result.kind === "review" || result.kind === "invalid-result") {
    if (result.kind === "invalid-result") {
      return { ...common, category: "overlap", groupSafe: false, violations: [], explanation: [source, `the merged result is invalid (${result.problem}); choose a version instead`] };
    }
    const violations = checkInvariants(entry.path, render, result.content!);
    const review = result.kind === "review" || violations.length > 0 || result.unvalidatedFormat;
    const explanation = [source, `local changes and Poimen updates touch separate regions (${result.strategy} merge)`];
    if (result.unvalidatedFormat) explanation.push("this format or its frontmatter cannot be syntax-validated, so it needs an individual decision");
    if (result.problem) explanation.push(result.problem);
    return { ...common, category: review ? "review-merge" : "clean-merge", groupSafe: !review, bulkSafe: !review, content: result.content, violations, explanation };
  }
  const explanation = [source, "local changes and Poimen updates modify the same region"];
  for (const region of result.overlaps.slice(0, 5)) explanation.push(`overlap at base line ${region.baseLine}: local ${region.local.length} line(s) vs Poimen ${region.theirs.length} line(s)`);
  for (const conflict of result.keyConflicts.slice(0, 5)) explanation.push(`key "${conflict.key}" changed on both sides`);
  if (result.problem) explanation.push(result.problem);
  const proposal = result.proposal;
  if (proposal !== undefined) explanation.push("both sides insert at the same point; the proposal places Poimen lines first, then local lines");
  return { ...common, category: "overlap", groupSafe: false, ...(proposal !== undefined ? { content: proposal } : {}),
    violations: proposal !== undefined ? checkInvariants(entry.path, render, proposal) : [], explanation };
}
