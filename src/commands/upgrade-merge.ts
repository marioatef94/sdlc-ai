import * as path from "node:path";
import type { Deps, PlanEntry } from "../types/index.js";
import type { PreparedConfiguration } from "./config-command.js";
import { localPath } from "../framework/paths.js";
import { validatePlannedContent } from "../materialization/planner.js";
import { CLASSIFICATION_LABEL, ledgerPath, withLedgerEntry } from "../materialization/generation-ledger.js";
import { CATEGORY_LABEL, planSmartMerge, type SmartProposal } from "../materialization/smart-merge.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { diffStats, unifiedDiff } from "../utils/text-diff.js";
import { sameText } from "../utils/eol.js";
import type { UpgradePrompts } from "../ui/upgrade-prompts.js";

/**
 * Upgrade decisions for generated-file conflicts (D-088 `--resolve`, extended
 * by D-089 Smart Merge). Decisions only ever change the in-memory plan; the
 * caller previews, confirms, and applies it through the journaled executor.
 */

export type Resolution = "generated" | "keep" | "merge";

/** Parse repeatable `--resolve <path>=generated|keep|merge` values into a per-file decision map. */
export function parseResolutions(values: readonly string[] = []): { resolutions: Map<string, Resolution>; errors: string[] } {
  const resolutions = new Map<string, Resolution>();
  const errors: string[] = [];
  for (const value of values) {
    const match = /^(.+)=(generated|keep|merge)$/.exec(value.trim());
    if (!match) { errors.push(`Invalid --resolve "${value}": expected <path>=generated, <path>=keep, or <path>=merge.`); continue; }
    const relPath = match[1]!.trim().replace(/\\/g, "/").replace(/^\.\//, "");
    if (path.posix.isAbsolute(relPath) || /^[A-Za-z]:/.test(relPath) || relPath.split("/").includes("..")) { errors.push(`Invalid --resolve path "${match[1]}": use a workspace-relative path.`); continue; }
    if (resolutions.has(relPath) && resolutions.get(relPath) !== match[2]) { errors.push(`Contradictory --resolve decisions for ${relPath}.`); continue; }
    resolutions.set(relPath, match[2] as Resolution);
  }
  return { resolutions, errors };
}

export function canMerge(proposal: SmartProposal | undefined): boolean {
  return Boolean(proposal && (proposal.content !== undefined || proposal.adoptLocal));
}

/**
 * Apply decisions to generated-file conflicts. Only a CONFLICT that carries a
 * fresh render is decidable; `merge` additionally needs a Smart Merge
 * proposal. Returns problems; on any problem the plan must not be used.
 */
export function applyDecisions(configuration: PreparedConfiguration, proposals: Map<string, SmartProposal>, decisions: Map<string, Resolution>, origin: string): string[] {
  const { plan, target, ns } = configuration;
  const problems: string[] = [];
  const backups = localPath(ns, "upgrade-backups/");
  const resolved: PlanEntry[] = [];
  for (const [relPath, decision] of decisions) {
    const entry = plan.entries.find(candidate => candidate.path === relPath);
    if (!entry || entry.action !== "CONFLICT") {
      problems.push(`--resolve ${relPath}: not a current upgrade conflict (rerun --dry-run to see current conflicts).`);
      continue;
    }
    if (entry.proposedContent === undefined) {
      problems.push(`--resolve ${relPath}: this blocker is not a generated-file conflict and must be repaired manually (${entry.reason}).`);
      continue;
    }
    if (decision === "keep") {
      entry.action = "PRESERVE";
      entry.upgradeDecision = "keep";
      entry.reason = `${origin} keep: local file left unchanged for this run only; it is reported again on the next upgrade`;
      continue;
    }
    if (decision === "generated") {
      entry.action = "UPDATE";
      entry.upgradeDecision = "generated";
      entry.desiredContent = entry.proposedContent;
      entry.reason = `${origin} generated: replace with the current render; the original is saved under ${backups} before applying`;
      resolved.push(entry);
      continue;
    }
    const proposal = proposals.get(relPath);
    if (!canMerge(proposal)) {
      problems.push(`--resolve ${relPath}=merge: no merge proposal is available (${proposal ? CATEGORY_LABEL[proposal.category] : "not a generated-file conflict"}); choose generated or keep.`);
      continue;
    }
    if (proposal!.adoptLocal) {
      entry.action = "PRESERVE";
      entry.upgradeDecision = "adopt";
      entry.provenance = "adopted";
      entry.recordedContent = proposal!.local;
      entry.reason = `${origin} merge: keep the local file and record the current render as its verified baseline (human-adopted)`;
      continue;
    }
    entry.action = "UPDATE";
    // A proposal identical to the render (legacy Poimen-only additions) is a replacement, not a merge.
    const isRender = sameText(proposal!.content!, entry.proposedContent);
    entry.upgradeDecision = isRender ? "generated" : "merge";
    entry.provenance = isRender ? "render" : "merge";
    entry.desiredContent = proposal!.content!;
    entry.reason = `${origin} merge: ${CATEGORY_LABEL[proposal!.category]}; the original is saved under ${backups} before applying`;
    resolved.push(entry);
  }
  if (problems.length) return problems;
  configuration.plan = withLedgerEntry(plan, target, ns);
  const ledgerEntries = configuration.plan.entries.filter(entry => entry.path === ledgerPath(ns) && (entry.action === "CREATE" || entry.action === "UPDATE"));
  validatePlannedContent(configuration.ctx, ns, { entries: [...resolved, ...ledgerEntries] }, new SchemaValidator(configuration.ctx));
  return [];
}

export function smartProposals(configuration: PreparedConfiguration): Map<string, SmartProposal> {
  return new Map(planSmartMerge(configuration.plan, configuration.target, configuration.ns).map(proposal => [proposal.path, proposal]));
}

function printProposal(proposal: SmartProposal | undefined, write: (line: string) => void): void {
  if (!proposal) return;
  write(`      Smart Merge: ${CATEGORY_LABEL[proposal.category]}${proposal.groupSafe ? " (safe to approve with --strategy smart)" : canMerge(proposal) ? " (proposal needs an individual decision: --resolve <path>=merge)" : ""}`);
  for (const line of proposal.explanation) write(`        - ${line}`);
  for (const violation of proposal.violations) write(`        ! guardrail check: ${violation}`);
}

export function printDiff(proposal: SmartProposal, write: (line: string) => void): void {
  const target = proposal.adoptLocal ? proposal.render : proposal.content ?? proposal.render;
  const label = proposal.content !== undefined && !proposal.adoptLocal ? "proposal" : "render";
  for (const line of unifiedDiff(proposal.local, target, `local/${proposal.path}`, `${label}/${proposal.path}`)) write(`      ${line}`);
}

export function reportConflict(entry: PlanEntry, root: string, proposal: SmartProposal | undefined, opts: { diff?: boolean }, deps: Deps): void {
  const label = entry.classification ? ` (${CLASSIFICATION_LABEL[entry.classification]})` : "";
  deps.err(`    ${entry.action} ${entry.path} [${entry.owner}]${label}: ${entry.reason}`);
  if (entry.proposedContent === undefined) return;
  const local = readTextIfExists(path.join(root, entry.path)) ?? "";
  const stats = diffStats(local, entry.proposedContent);
  deps.err(stats.lineEndingsOnly
    ? "      current render differs only in line endings"
    : `      current render vs local file: +${stats.added} -${stats.removed} line(s)${opts.diff ? "" : " (use --diff to show)"}`);
  printProposal(proposal, line => deps.err(line));
  if (opts.diff) {
    if (proposal) printDiff(proposal, line => deps.err(line));
    else for (const line of unifiedDiff(local, entry.proposedContent, `local/${entry.path}`, `render/${entry.path}`)) deps.err(`      ${line}`);
  }
}

/**
 * Interactive reconciliation for one workspace. Returns the decisions, or
 * "cancelled". Only group-safe proposals can be approved together; every
 * other file is decided individually.
 */
export async function interactiveDecisions(
  root: string,
  pending: SmartProposal[],
  prompts: UpgradePrompts,
  deps: Deps,
): Promise<Map<string, Resolution> | "cancelled"> {
  const decisions = new Map<string, Resolution>();
  const safe = pending.filter(item => item.groupSafe);
  for (;;) {
    const choice = await prompts.workspaceAction({ root, safe: safe.length, individual: pending.length - safe.length });
    if (choice === "cancel") return "cancelled";
    if (choice === "review") {
      for (const proposal of pending) {
        deps.out(`    ${proposal.path} [${proposal.owner}]`);
        printProposal(proposal, line => deps.out(line));
        printDiff(proposal, line => deps.out(line));
      }
      continue;
    }
    if (choice === "generated" || choice === "keep") {
      for (const proposal of pending) decisions.set(proposal.path, choice);
      return decisions;
    }
    if (safe.length) {
      deps.out(`  Verified safe merges (${safe.length}):`);
      for (const proposal of safe) deps.out(`    MERGE ${proposal.path} — ${proposal.explanation.join("; ")}`);
      if (await prompts.approveSafeGroup({ root, paths: safe.map(item => item.path) })) {
        for (const proposal of safe) decisions.set(proposal.path, "merge");
      }
    }
    for (const proposal of pending.filter(item => !decisions.has(item.path))) {
      deps.out(`  ${proposal.path} [${proposal.owner}]`);
      printProposal(proposal, line => deps.out(line));
      for (;;) {
        const fileChoice = await prompts.fileDecision({ proposal, canMerge: canMerge(proposal) });
        if (fileChoice === "diff") { printDiff(proposal, line => deps.out(line)); continue; }
        decisions.set(proposal.path, fileChoice);
        break;
      }
    }
    return decisions;
  }
}

/** Human-readable per-workspace outcome summary of the final plan. */
export function summarizeOutcome(entries: PlanEntry[]): string[] {
  const count = (predicate: (entry: PlanEntry) => boolean): number => entries.filter(predicate).length;
  const rows: Array<[string, number]> = [
    ["known generated changes updated", count(e => e.action === "UPDATE" && e.classification === "generated-update")],
    ["merged (local changes kept, Poimen updates applied)", count(e => e.upgradeDecision === "merge")],
    ["replaced with the Poimen version", count(e => e.upgradeDecision === "generated")],
    ["kept local for this run", count(e => e.upgradeDecision === "keep")],
    ["adopted local legacy files", count(e => e.upgradeDecision === "adopt")],
    ["local customizations retained (no Poimen update)", count(e => e.classification === "local-customization")],
  ];
  return rows.filter(([, n]) => n > 0).map(([label, n]) => `${n} ${label}`);
}
