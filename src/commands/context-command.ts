import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { loadFramework } from "../config/framework-loader.js";
import { resolveTaskContext } from "../context/resolver.js";
import { selectRoles, recordRoleSelection } from "../context/role-selector.js";
import { recordContextSelection, serializeManifestUpdate } from "../context/selection-recorder.js";
import { serializeContextTelemetry } from "../context/telemetry.js";
import type { AgentReportedContextEntry, SelectedContextEntry } from "../context/types.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath } from "../framework/paths.js";
import { validateKnowledgeReconciliation, type KnowledgeReconciliationCheck } from "../lifecycle/knowledge-reconciliation.js";
import type { Deps } from "../types/index.js";
import { CliError } from "../types/index.js";
import { applyStaged, writeContainedFile } from "../utils/filesystem.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { generateWorkerEnvelope, validateEnvelopePersistence } from "../workers/envelope-generator.js";
import { matchMappings } from "../skills/mapping.js";
import { selectExternalSources } from "../knowledge/external-sources.js";
import { resolveTaskRouting } from "../models/runtime.js";
import { parseHostCapabilities } from "../adapters/registry.js";
import { canonicalPhase } from "../models/routing.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { MAX_REPOSITORY_TEXT_BYTES, readBoundedText } from "../utils/filesystem.js";

export interface ContextResolveOptions {
  task: string;
  phase?: string;
  topic: string[];
  changedPath: string[];
  worker?: string;
  objective?: string;
  artifact?: string;
  read: string[];
  write: string[];
  role?: string[];
  agentContext?: string[];
  json: boolean;
  activeAgent?: string;
  acceptRoutingEscalation?: boolean;
  /** Host spawn-tool capabilities, e.g. `agent-type=false,effort=true`. */
  hostCapability?: string;
  sourceInput?: "file" | "pasted" | "external";
}

/** Parses repeatable `--agent-context repo_id:relative_path:reason` flags. */
function parseAgentReportedContext(raw: string[] | undefined): AgentReportedContextEntry[] {
  return (raw ?? []).map((entry) => {
    const [repoId, relativePath, ...reasonParts] = entry.split(":");
    const reason = reasonParts.join(":");
    if (!repoId?.trim() || !relativePath?.trim() || !reason.trim()) {
      throw new CliError(`Invalid --agent-context entry (expected repo_id:relative_path:reason): ${entry}`);
    }
    return { repo_id: repoId.trim(), relative_path: relativePath.trim(), reason: reason.trim() };
  });
}

/** Runtime preflight only: resolve/persist context; never executes or chains a lifecycle phase. */
export function runContextResolveCommand(cwd: string, opts: ContextResolveOptions, deps: Pick<Deps, "out" | "now">): number {
  const root = path.resolve(cwd);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(opts.task)) throw new CliError("Invalid task ID for context resolution.");
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") throw new CliError("Poimen context resolution requires a configured repository.");
  const { ns } = discovery;
  if (discovery.manifest.identity?.mode === "workspace" && discovery.manifest.identity.workspace?.role === "member") {
    throw new CliError("Workspace members cannot own lifecycle task context. Run this command from the workspace control repo.");
  }
  const taskManifestRel = `${ns.tasksDir}/${opts.task}/manifest.yaml`;
  const taskManifestFile = path.join(root, taskManifestRel);
  if (!fs.existsSync(taskManifestFile)) throw new CliError(`Task manifest not found: ${taskManifestRel}`);
  const project = readBoundedYaml(path.join(root, projectPath(ns, "project.yaml"))) as any;
  const localFile = path.join(root, localPath(ns, "config.yaml"));
  const local = fs.existsSync(localFile) ? readBoundedYaml(localFile) as any : {};
  const manifestSource = readBoundedText(taskManifestFile, MAX_REPOSITORY_TEXT_BYTES, "context-command.ts input");
  const manifest = parseYaml(manifestSource) as any;
  const runtimeFile = path.join(root, localPath(ns, `tasks/${opts.task}/runtime.yaml`));
  const taskRuntime = fs.existsSync(runtimeFile) ? readBoundedYaml(runtimeFile) as any : undefined;
  const ctx = loadFramework();
  if (taskRuntime) {
    new SchemaValidator(ctx).assertValid("task-runtime.schema.json", taskRuntime, `${ns.localDir}/tasks/${opts.task}/runtime.yaml`);
    for (const mapping of taskRuntime.worktrees ?? []) {
      const committed = manifest.source_control?.repositories?.find((entry: any) => entry?.repo_id === mapping.repo_id);
      if (!committed || committed.branch !== mapping.branch || committed.dirty_resolution !== "isolated-worktree") {
        throw new CliError(`Task runtime worktree mapping for "${mapping.repo_id}" does not match the committed source-control record.`);
      }
    }
  }
  const logicalPhase = canonicalPhase(opts.phase ?? manifest.lifecycle?.current_phase ?? "");
  const phase = logicalPhase === "reviewer" ? "review" : logicalPhase;
  if (!phase || phase === "done" || phase === "human-review") throw new CliError("Context resolution requires an active semantic lifecycle phase.");
  const supporting = manifest.repos?.supporting ?? (manifest.repos?.affected ?? []).map((repo: any) => repo.name).filter((id: string) => id !== manifest.repos?.primary);
  const now = deps.now();
  const routing = resolveTaskRouting(root, opts.task, phase, opts.worker, opts.activeAgent, opts.acceptRoutingEscalation, opts.sourceInput, parseHostCapabilities(opts.hostCapability));
  if (routing.status === "blocked") {
    deps.out(JSON.stringify({ status: "blocked", task_id: opts.task, phase, model_routing: routing }, null, 2));
    return 1;
  }
  const mandatoryContext = [
    { kind: "lifecycle" as const, id: "lifecycle", relative_path: `${ns.runtimeDir}/governance/lifecycle.md` },
    { kind: "lifecycle" as const, id: logicalPhase, relative_path: `${ns.runtimeDir}/workflows/${logicalPhase}.md` },
    { kind: "guardrail" as const, id: "core", relative_path: `${ns.runtimeDir}/guardrails/core.yaml` },
  ];
  const result = resolveTaskContext({
    controlRoot: root, namespace: ns.id, project, local, taskRuntime, taskId: opts.task, phase,
    repositories: { primary: manifest.repos?.primary, supporting }, contextMode: project.context?.mode ?? "knowledge-aware",
    changedPaths: opts.changedPath, topics: opts.topic, mandatoryContext,
    agentReportedContext: parseAgentReportedContext(opts.agentContext),
    priorSelection: manifest.context?.selected_context as SelectedContextEntry[] | undefined, now,
  });
  const knowledgeCheck = lifecycleKnowledgeCheck(manifest, phase);
  const lifecycleBlocked = phase === "implementation" && knowledgeCheck?.status === "invalid";
  const roleSelection = selectRoles(ctx, logicalPhase, opts.topic, opts.changedPath, opts.role ?? [], now);
  const skillSuggestions = matchMappings(root, logicalPhase, opts.topic, opts.changedPath);
  // A call with no topic or changed path (typically a worker envelope) has nothing to select by;
  // its empty result must not erase the selection the task already recorded.
  const keepPrior = !opts.topic.length && !opts.changedPath.length && !result.selected_context.length
    && Boolean(manifest.context?.selected_context?.length);
  const recorded = recordContextSelection(manifest, result);
  // Status, diagnostics and agent-reported context are still recorded; only the selection is kept.
  if (keepPrior) recorded.context.selected_context = manifest.context.selected_context;
  const persisted = recordRoleSelection(recorded, roleSelection);
  new SchemaValidator(ctx).assertValid("task-manifest.schema.json", persisted, taskManifestRel);
  const telemetryRel = `${ns.localDir}/tasks/${opts.task}/context-telemetry.jsonl`;
  const telemetryFile = path.join(root, telemetryRel);
  const writes = [
    { relPath: taskManifestRel, content: serializeManifestUpdate(manifestSource, persisted) },
    { relPath: telemetryRel, content: (fs.existsSync(telemetryFile) ? readBoundedText(telemetryFile, MAX_REPOSITORY_TEXT_BYTES, "context-command.ts input") : "") + serializeContextTelemetry(result.telemetry) },
  ];
  let envelopePath: string | undefined;
  const routedWorker = opts.worker ?? (routing.status === "configured" ? "lifecycle-phase-executor" : undefined);
  if (routedWorker && result.status === "resolved" && !lifecycleBlocked) {
    if (!opts.objective?.trim() || !opts.artifact?.trim()) throw new CliError("Configured phase/worker routing requires a bounded --objective and --artifact plus approved --read/--write scope.");
    const envelopeDir = path.join(root, ns.localDir, "tasks", opts.task, "envelopes");
    const sequence = fs.existsSync(envelopeDir) ? fs.readdirSync(envelopeDir).filter((entry) => entry.endsWith(".yaml")).length + 1 : 1;
    const envelope = generateWorkerEnvelope(ctx, {
      worker: routedWorker, taskId: opts.task, phase: logicalPhase, objective: opts.objective,
      approvedRepositoryIds: [manifest.repos.primary, ...supporting], selectedContext: result.selected_context,
      allowedReadPaths: opts.read, allowedWritePaths: [...new Set([...opts.write, opts.artifact])], requiredOutputArtifact: opts.artifact,
      guardrailRuleIds: manifest.guardrails?.selected_rules ?? [], contextMode: result.telemetry.context_mode,
      generatedAt: now, sequence,
    });
    envelopePath = `${ns.localDir}/tasks/${opts.task}/envelopes/${routedWorker}-${sequence}.yaml`;
    if (routing.decision) Object.assign(envelope, { model_routing: routing.decision });
    validateEnvelopePersistence(root, envelopePath, envelope);
    if (routing.native_dispatch?.status === "ready") {
      const parameters = routing.native_dispatch.parameters;
      const boundedPrompt = `Read CONTEXT ENVELOPE ${envelopePath}. ${opts.objective}. Use only the envelope's approved read/write boundaries. Return STATUS / SUMMARY / DETAILS and required artifacts. Parent alone owns approvals, lifecycle state and next-phase selection.`;
      if (routing.native_dispatch.tool === "spawn_agent") parameters.message = boundedPrompt;
      else parameters.prompt = boundedPrompt;
    }
    writes.push({ relPath: envelopePath, content: stringifyYaml(envelope, { lineWidth: 120 }) });
  }
  applyStaged(root, writes);
  if (skillSuggestions.length) {
    const evidenceFile = path.join(root, localPath(ns, `tasks/${opts.task}/skill-routing.jsonl`));
    try {
      for (const suggestion of skillSuggestions) {
        writeContainedFile(root, evidenceFile, JSON.stringify({ at: now, phase, skill_id: suggestion.mapping.skill_id, scope: suggestion.mapping.scope, content_identity: suggestion.content_identity, matched_rule: suggestion.reason, selection: "suggested", invocation: "unverified", outcome: "candidate" }) + "\n", { append: true });
      }
    } catch (error) {
      // The manifest, telemetry and any envelope were already committed above; say so honestly.
      const failure = error instanceof CliError ? error : new CliError(String(error));
      failure.state = "Task manifest and context telemetry were updated; skill-routing evidence was not recorded.";
      throw failure;
    }
  }
  const output = {
    status: lifecycleBlocked ? "blocked" : result.status, task_id: opts.task, phase, context_strategy: result.telemetry.context_mode,
    selected_context: result.selected_context.map((entry) => ({ repo_id: entry.repo_id, path: entry.relative_path, reasons: entry.selection_reasons })),
    mandatory_context: result.mandatory_context, diagnostics: result.diagnostics,
    external_sources: selectExternalSources(project, [manifest.repos?.primary, ...supporting].filter(Boolean)).selected,
    knowledge_reconciliation_check: knowledgeCheck ?? null, envelope: envelopePath ?? null,
    selected_roles: roleSelection, skill_suggestions: skillSuggestions.map(({ mapping, reason, content_identity }) => ({ skill_id: mapping.skill_id, scope: mapping.scope, reason, content_identity, status: "suggested; invocation unverified" })), agent_reported_context: result.agent_reported_context,
    model_routing: routing,
    prior_selection_kept: keepPrior,
    guardrail_catalog: { catalog_version: ctx.guardrailCatalog.catalogVersion, catalog_hash: ctx.guardrailCatalog.catalogHash },
  };
  if (opts.json) deps.out(JSON.stringify(output, null, 2));
  else {
    deps.out(`Context resolution: ${result.status}`);
    for (const diagnostic of routing.diagnostics) deps.out(`Model routing: ${diagnostic}`);
    for (const entry of output.selected_context) deps.out(`  ${entry.repo_id}:${entry.path} <- ${entry.reasons.join(", ")}`);
    for (const source of output.external_sources) deps.out(`  external ${source.authority} ${source.id} -> ${source.locator} (${source.freshness})`);
    for (const role of roleSelection) deps.out(`  role ${role.role_id} (${role.binding}) <- ${role.selection_reasons.join(", ")}`);
    for (const suggestion of output.skill_suggestions) deps.out(`  suggest skill ${suggestion.skill_id} (${suggestion.scope}) <- ${suggestion.reason}; invocation unverified`);
    if (envelopePath) deps.out(`Worker envelope: ${envelopePath}`);
    if (keepPrior) deps.out("No topic or changed path given: the task's recorded context selection was kept.");
    deps.out(`Guardrail catalog: version ${ctx.guardrailCatalog.catalogVersion}, hash ${ctx.guardrailCatalog.catalogHash}`);
  }
  return result.status === "resolved" && !lifecycleBlocked ? 0 : 1;
}

function lifecycleKnowledgeCheck(manifest: any, phase: string): KnowledgeReconciliationCheck | undefined {
  if (phase === "implementation") return validateKnowledgeReconciliation(manifest, "plan");
  if (phase === "testing") return validateKnowledgeReconciliation(manifest, "testing");
  if (phase === "review") return validateKnowledgeReconciliation(manifest, "review");
  return undefined;
}
