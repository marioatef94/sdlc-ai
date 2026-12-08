import { readAdoptionIndex, type AdoptedEntry } from "../knowledge/adoption.js";
import {
  adoptedRevision, adoptionApprovalRelative, currentDocumentHash, readAdoptionApprovals, renderAdoptionApprovals,
  resolveAdoptionTarget, verifyAdoptedApprovals, type AdoptedApprovalFile, type AdoptedApprovalRecord,
} from "../knowledge/adoption-approval.js";
import { isAiIdentity } from "../lifecycle/task-closure.js";
import { CliError, type Deps } from "../types/index.js";
import { applyStaged } from "../utils/filesystem.js";
import { assertHumanDecisionContext } from "./approve-command.js";

interface Selection { repositoryId?: string; paths: string[]; all: boolean; dryRun: boolean; json: boolean; }
export interface ApproveAdoptedOptions extends Selection {
  /** The human identity making the decision; never an AI identity. Required unless --dry-run. */
  decidedBy?: string;
  /** Where the decision was recorded (conversation, PR, ticket). Required unless --dry-run. */
  sourceReference?: string;
  /** Revision printed by the dry run the human reviewed; required with --agent-session. */
  revision?: string;
  /** The human chose Approve in their coding agent's choice menu; the agent records it (D-093). */
  agentSession: boolean;
}
export interface RevokeAdoptedOptions extends Selection { yes: boolean; }

const normalize = (value: string) => value.trim().replaceAll("\\", "/").replace(/^\.\//, "");

function requireSelection(options: Selection): void {
  if (options.all && options.paths.length) throw new CliError("Use either --path <path> (repeatable) or --all, not both.");
  if (!options.all && !options.paths.length) throw new CliError("Name the documents with --path <path> (repeatable), or use --all.");
}

function emit(deps: Pick<Deps, "out">, json: boolean, value: Record<string, unknown>, lines: string[]): void {
  deps.out(json ? JSON.stringify(value, null, 2) : lines.join("\n"));
}

/**
 * `poimen knowledge approve-adopted` — record a human approval of adopted documents, bound to each
 * document's exact content hash. It uses the same human-decision gate as `poimen approve` (interactive
 * terminal outside a coding-agent session, or `--agent-session` for a choice the human made in the
 * agent's menu) and refuses AI identities. Nothing is approved that differs from what the index and the
 * human's review describe: a document that changed since it was indexed is refused, and with
 * `--revision` the approval is refused unless it covers exactly the reviewed set.
 */
export async function runKnowledgeApproveAdoptedCommand(cwd: string, options: ApproveAdoptedOptions, deps: Pick<Deps, "out" | "err" | "now" | "isInteractive" | "confirm">, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  requireSelection(options);
  if (!options.dryRun) {
    if (!options.decidedBy?.trim()) throw new CliError("--decided-by <name> is required: the human identity making the decision. Nothing was recorded.");
    if (!options.sourceReference?.trim()) throw new CliError("--source-reference <ref> is required: where the decision was recorded. Nothing was recorded.");
    if (isAiIdentity(options.decidedBy)) throw new CliError(`decided_by "${options.decidedBy}" matches a known AI-identity sentinel; approval requires a real human identity. Nothing was recorded.`);
    if (options.agentSession && !options.revision) throw new CliError("--agent-session requires --revision <revision>: the revision from the dry run the human reviewed. Nothing was recorded.");
  }
  const target = resolveAdoptionTarget(cwd, options.repositoryId);
  const index = readAdoptionIndex(target.controlRoot, target.projectDir, target.repoId);
  if (!index) throw new CliError(`No adopted documentation is indexed for "${target.repoId}". Run "poimen knowledge adopt" first.`);
  const existing = readAdoptionApprovals(target.controlRoot, target.projectDir, target.repoId);

  const byPath = new Map(index.entries.map((entry) => [entry.path, entry]));
  const reasons: string[] = [];
  let selected: AdoptedEntry[];
  if (options.all) selected = index.entries.filter((entry) => !entry.duplicate_of);
  else {
    selected = [];
    for (const requested of [...new Set(options.paths.map(normalize))]) {
      const entry = byPath.get(requested);
      if (!entry) reasons.push(`${requested}: not in the adoption index; re-run "poimen knowledge adopt" if it is new or moved`);
      else if (entry.duplicate_of) reasons.push(`${requested}: duplicate of ${entry.duplicate_of}; approve that document instead`);
      else selected.push(entry);
    }
  }
  // The approval covers what the index recorded and what the human reviews; both must be the file on disk now.
  for (const entry of selected) {
    const current = currentDocumentHash(target.root, entry.path);
    if (current === undefined) reasons.push(`${entry.path}: deleted, moved or unreadable since it was indexed; re-run "poimen knowledge adopt"`);
    else if (current !== entry.sha256) reasons.push(`${entry.path}: changed since it was indexed; re-run "poimen knowledge adopt" and review it again`);
  }
  if (reasons.length) {
    emit(deps, options.json, { repository_id: target.repoId, ok: false, approved: [], reasons }, [`Adopted-document approval blocked for ${target.repoId}. Nothing was recorded.`, ...reasons.map((reason) => `  ${reason}`)]);
    return 1;
  }

  const still = new Set(verifyAdoptedApprovals(index, existing, target.root).approved);
  const pending = selected.filter((entry) => !still.has(entry.path));
  const revision = adoptedRevision(pending);
  const already = selected.filter((entry) => still.has(entry.path)).map((entry) => entry.path);
  if (!pending.length) {
    emit(deps, options.json, { repository_id: target.repoId, ok: true, approved: [], already_approved: already, revision: null }, [`Every selected adopted document of ${target.repoId} is already approved for its current content. Nothing to do.`]);
    return 0;
  }
  const summary = [
    `Adopted documents to approve for ${target.repoId} (exact current content):`,
    ...pending.map((entry) => `  ${entry.path}  "${entry.title}"  sha256:${entry.sha256.slice(0, 12)}`),
    ...(already.length ? [`Already approved and unchanged: ${already.length}`] : []),
    `Revision: ${revision}`,
    "Approval covers only this content. Any later change, move or deletion makes a document an unverified draft again.",
  ];
  const documents = pending.map((entry) => ({ path: entry.path, title: entry.title, sha256: entry.sha256 }));
  if (options.dryRun) {
    emit(deps, options.json, { repository_id: target.repoId, ok: true, dry_run: true, revision, documents, already_approved: already },
      [...summary, `Dry run: nothing was recorded. A coding agent records the human's choice with --agent-session --revision ${revision}.`]);
    return 0;
  }
  if (options.revision && options.revision !== revision) {
    throw new CliError(`The selected documents are no longer revision ${options.revision} (now ${revision}): they changed, or the selection differs. Review them again. Nothing was recorded.`);
  }

  // The human sees exactly what is approved before the gate (stderr keeps --json output a single document).
  if (!options.agentSession) for (const line of summary) (options.json ? deps.err : deps.out)(line);
  await assertHumanDecisionContext({
    command: "poimen knowledge approve-adopted",
    decision: "approve the adopted documents",
    question: `Approve ${pending.length} adopted document(s) of "${target.repoId}" for their exact current content?`,
  }, deps, env, options.agentSession);

  // Recompute immediately before writing: the approved revision must still be the one shown.
  const recheck = pending.map((entry) => ({ path: entry.path, sha256: currentDocumentHash(target.root, entry.path) ?? "" }));
  if (adoptedRevision(recheck) !== revision) throw new CliError("An adopted document changed while waiting for the decision. Nothing was recorded; review it again.");

  const decidedAt = deps.now();
  const records: AdoptedApprovalRecord[] = pending.map((entry) => ({
    path: entry.path, sha256: entry.sha256, approved_at: decidedAt, actor_type: "human",
    decided_by: options.decidedBy!.trim(), source_reference: options.sourceReference!.trim(), channel: options.agentSession ? "agent-session" : "terminal",
  }));
  const replaced = new Set(records.map((record) => record.path));
  const next: AdoptedApprovalFile = {
    schema_version: 1, repo_id: target.repoId,
    approvals: [...(existing?.approvals ?? []).filter((record) => !replaced.has(record.path)), ...records].sort((a, b) => a.path.localeCompare(b.path)),
  };
  const rel = adoptionApprovalRelative(target.projectDir, target.repoId);
  applyStaged(target.controlRoot, [{ relPath: rel, content: renderAdoptionApprovals(next) }]);

  // Postcondition: the persisted record verifies for every approved document.
  const persisted = new Set(verifyAdoptedApprovals(index, readAdoptionApprovals(target.controlRoot, target.projectDir, target.repoId), target.root).approved);
  const missing = pending.filter((entry) => !persisted.has(entry.path)).map((entry) => entry.path);
  if (missing.length) throw new CliError(`The approval was written to ${rel} but does not verify for: ${missing.join(", ")}. Treat these documents as unverified and review them again.`);

  emit(deps, options.json, { repository_id: target.repoId, ok: true, approved: pending.map((entry) => entry.path), already_approved: already, revision, record: rel, channel: records[0]!.channel },
    [`Recorded the human approval of ${pending.length} adopted document(s) for ${target.repoId} in ${rel} (revision ${revision}).`]);
  return 0;
}

/**
 * `poimen knowledge revoke-adopted` — withdraw recorded approvals so the documents are unverified drafts
 * again. Lowering trust needs no human gate (like a refresh demotion), but it writes, so it needs --yes or
 * an interactive confirmation.
 */
export async function runKnowledgeRevokeAdoptedCommand(cwd: string, options: RevokeAdoptedOptions, deps: Pick<Deps, "out" | "err" | "isInteractive" | "confirm">): Promise<number> {
  requireSelection(options);
  const target = resolveAdoptionTarget(cwd, options.repositoryId);
  const rel = adoptionApprovalRelative(target.projectDir, target.repoId);
  let existing: AdoptedApprovalFile | undefined;
  try { existing = readAdoptionApprovals(target.controlRoot, target.projectDir, target.repoId); }
  catch (error) { throw new CliError(`${error instanceof Error ? error.message : String(error)} To revoke everything, delete ${rel}.`); }
  const records = existing?.approvals ?? [];
  const requested = [...new Set(options.paths.map(normalize))];
  const unknown = requested.filter((file) => !records.some((record) => record.path === file));
  if (unknown.length) throw new CliError(`No recorded approval for: ${unknown.join(", ")}. Nothing was changed.`);
  const revoked = records.filter((record) => options.all || requested.includes(record.path)).map((record) => record.path);
  if (!revoked.length) {
    emit(deps, options.json, { repository_id: target.repoId, revoked: [] }, [`No adopted-document approvals are recorded for ${target.repoId}. Nothing to do.`]);
    return 0;
  }
  const lines = [`Revoke the human approval of ${revoked.length} adopted document(s) for ${target.repoId}; they become unverified drafts:`, ...revoked.map((file) => `  ${file}`)];
  if (options.dryRun) { emit(deps, options.json, { repository_id: target.repoId, dry_run: true, revoked }, [...lines, "Dry run: nothing was changed."]); return 0; }
  if (!options.yes) {
    if (!deps.isInteractive()) throw new CliError("Revoking writes the approval record. Re-run with --yes to confirm, or --dry-run to preview. Nothing was changed.");
    (options.json ? deps.err : deps.out)(lines.join("\n"));
    if (!(await deps.confirm(`Revoke ${revoked.length} approval(s)?`))) {
      emit(deps, options.json, { repository_id: target.repoId, revoked: [], cancelled: true }, ["Cancelled. Nothing was changed."]);
      return 0;
    }
  }
  applyStaged(target.controlRoot, [{ relPath: rel, content: renderAdoptionApprovals({ schema_version: 1, repo_id: target.repoId, approvals: records.filter((record) => !revoked.includes(record.path)) }) }]);
  emit(deps, options.json, { repository_id: target.repoId, revoked, record: rel }, [...lines, `Updated ${rel}.`]);
  return 0;
}
