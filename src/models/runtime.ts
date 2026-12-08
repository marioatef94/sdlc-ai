import { forcedModelPresent, nativeWorkerDefinitionCandidates, resolveHostCapabilities, type HostCapabilities } from "../adapters/registry.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse, stringify } from "yaml";
import { loadFramework } from "../config/framework-loader.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath } from "../framework/paths.js";
import { applyStaged } from "../utils/filesystem.js";
import { CliError } from "../types/index.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { canonicalPhase, finishRouting, resolveRouting, type RoutingDecision } from "./routing.js";
import { prepareNativeDispatch } from "./native-dispatch.js";
import { assertModelIdentifier } from "./configuration.js";
import { readGlobalModels, effectiveModelConfig } from "./global-mappings.js";
import { containsCredentialMaterial } from "./metadata.js";
import { assertLocalRoutingStorage } from "./local-storage.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { MAX_REPOSITORY_TEXT_BYTES, readBoundedText } from "../utils/filesystem.js";

export function resolveTaskRouting(root: string, task: string, phaseInput: string, workerId?: string, activeAgent?: string, acceptEscalation = false, sourceInput?: "file" | "pasted" | "external", hostCapabilities?: HostCapabilities) {
  if (sourceInput && !["file", "pasted", "external"].includes(sourceInput)) throw new CliError("Source input must be file, pasted or external.");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(task)) throw new CliError("Invalid task ID.");
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") throw new CliError("Routing requires a configured repository.");
  const { ns } = discovery;
  if (discovery.manifest.identity?.workspace?.role === "member") throw new CliError("Routing belongs to the workspace control repository.");
  const read = (rel: string) => readBoundedYaml(path.join(root, rel));
  const manifest = read(`${ns.tasksDir}/${task}/manifest.yaml`);
  const project = read(projectPath(ns, "project.yaml"));
  const local = effectiveModelConfig(read(localPath(ns, "config.yaml")), readGlobalModels());
  const phase = canonicalPhase(phaseInput);
  const selected = manifest.lifecycle?.workflow_selection?.selected?.map(canonicalPhase);
  if (selected && !selected.includes(phase)) throw new CliError("Cannot route an omitted lifecycle phase.");
  if (canonicalPhase(manifest.lifecycle?.current_phase ?? "") !== phase) throw new CliError("Routing requires the active task phase.");
  const enabled = Object.keys(project.ai_agents ?? {}).filter(id => project.ai_agents[id]?.enabled);
  const configured = enabled.filter(id => Object.keys(local.agents?.[id]?.model_mapping ?? {}).length);
  const agent = activeAgent ?? process.env.POIMEN_ACTIVE_AGENT ?? (enabled.length === 1 ? enabled[0] : undefined);
  // Ambiguous unconfigured installs retain legacy behavior without choosing an agent.
  if (!agent) return { status: configured.length ? "blocked" : "compatibility", diagnostics: [configured.length ? "Identify the active coding agent explicitly; automatic cross-agent selection is prohibited." : "Unconfigured model routing: active agent/model inherit from the native host."], decision: null, native_dispatch: null };
  const ctx = loadFramework();
  const runtimeRel = localPath(ns, `tasks/${task}/runtime.yaml`);
  assertLocalRoutingStorage(root, runtimeRel, ns.localDir, task);
  const runtimeFile = path.join(root, runtimeRel);
  const runtime = fs.existsSync(runtimeFile) ? read(runtimeRel) : { schema_version: 1, task_id: task, phase_executions: [] };
  new SchemaValidator(ctx).assertValid("task-runtime.schema.json", runtime, runtimeRel);
  if (sourceInput && phase !== "requirements") throw new CliError("Source input can be resolved only during Requirements.");
  if (sourceInput && runtime.requirements_input && sourceInput !== runtime.requirements_input) throw new CliError("Requirements input evidence conflicts with the existing task intake.");
  if (sourceInput) runtime.requirements_input = sourceInput;
  const repeatedFailure = (runtime.routing_decisions ?? []).filter((r: any) => r.phase === phase && r.completion_status === "failed").length > 1;
  const retained = [...(runtime.routing_decisions ?? [])].reverse().find((r: any) => r.phase === phase && r.worker === (workerId ?? null) && r.agent === agent && r.status !== "blocked" && r.reason.includes("+accepted-escalation"));
  const decision = resolveRouting({ agent, phase, worker: workerId, ...(retained ? { capability: retained.capability } : {}), signals: { highRisk: ["high", "critical"].includes(manifest.risk?.classification), criticalRisk: manifest.risk?.classification === "critical", repeatedFailure, crossRepository: (manifest.repos?.affected ?? []).filter((r: any) => r.change_expected).length > 1, escalationAccepted: acceptEscalation } }, project, local, ctx.workerCatalog);
  if (retained) decision.reason += "+retained-task-escalation";
  const preflight: string[] = [];
  if (decision.status === "configured") {
    for (const next of selected ?? [phase]) {
      if (next === "human_review" || next === "human-review") continue;
      const route = resolveRouting({ agent, phase: next }, project, local, ctx.workerCatalog);
      if (route.status === "blocked") preflight.push(`${next}: ${route.diagnostics.join(" ")}`);
      for (const [id, worker] of Object.entries(ctx.workerCatalog)) {
        const activation = (worker as any).activation?.[next];
        if (activation?.mode !== "mandatory") continue;
        if (activation.when) {
          if (id === "requirements-source-reader") {
            const input = workerId === id ? "file" : runtime.requirements_input;
            const completed = manifest.lifecycle?.workflow_selection?.status?.requirements === "completed";
            if (!input && !completed) { preflight.push("Requirements input is unresolved; identify --source-input file, pasted or external before routing."); continue; }
            if (input !== "file") continue;
          } else if (!["readiness-validator", "independent-reviewer", "evidence-runner", "task-structure-validator"].includes(id)) { preflight.push(`${next}/${id}: conditional mandatory activation is unresolved.`); continue; }
        }
        const required = resolveRouting({ agent, phase: next, worker: id }, project, local, ctx.workerCatalog);
        if (required.status === "blocked") preflight.push(`${next}/${id}: ${required.diagnostics.join(" ")}`);
      }
    }
    if (preflight.length) { decision.status = "blocked"; decision.diagnostics.push(...preflight); }
  }
  // Unverified configured completion is a task-local stop, even for another worker.
  if (decision.status === "configured" && (runtime.routing_decisions ?? []).some((r: any) => r.status === "configured" && ["unverified", "mismatch", "failed", "blocked"].includes(r.completion_status))) {
    decision.status = "blocked"; decision.diagnostics.push("An earlier configured invocation remains unresolved. Preserve work and verify its execution evidence before further dispatch.");
  }
  const executor = workerId ?? "lifecycle-phase-executor";
  const candidates = nativeWorkerDefinitionCandidates(agent, executor);
  const definition = candidates.find((candidate) => fs.existsSync(path.join(root, candidate))) ?? "";
  const content = definition && fs.existsSync(path.join(root, definition)) ? readBoundedText(path.join(root, definition), MAX_REPOSITORY_TEXT_BYTES, "runtime.ts input") : "";
  if (decision.status === "configured" && !content) { decision.status = "blocked"; decision.diagnostics.push("Selected native worker definition is missing. Materialize and reload the neutral managed definition before dispatch."); }
  const pin = content.match(/^model\s*[:=]\s*(.+)$/m)?.[1];
  const effort = content.match(/^model_reasoning_effort\s*=\s*(.+)$/m)?.[1];
  const forced = forcedModelPresent(agent);
  const prompt = `Read the invocation-local CONTEXT ENVELOPE returned by context resolve for task ${task}, phase ${phase}, worker ${executor}. Execute only its bounded approved work. You do not own approvals, lifecycle transitions, readiness validation of your own plan, or independent review of your own changes. Return STATUS / SUMMARY / DETAILS and designated artifacts.`;
  const host = resolveHostCapabilities(agent, hostCapabilities);
  const dispatch = prepareNativeDispatch(decision, prompt, { toolAvailable: true, modelParameterSupported: true, canNest: true, versionSupported: true, agentTypeParameterSupported: host.agentType, effortParameterSupported: host.effort, definitionModel: pin, definitionEffort: effort, forcedModelPresent: forced, ...(definition ? { workerDefinitionPath: definition } : {}) });
  if (dispatch?.status === "blocked") { decision.status = "blocked"; decision.diagnostics.push(dispatch.recovery); }
  runtime.routing_decisions ??= [];
  runtime.routing_decisions.push({ ...decision, observed_model: null, observed_provider: null, completion_status: "pending", evidence_reference: null });
  new SchemaValidator(ctx).assertValid("task-runtime.schema.json", runtime, runtimeRel);
  applyStaged(root, [{ relPath: runtimeRel, content: stringify(runtime) }]);
  return { status: decision.status, decision, diagnostics: decision.diagnostics,
    native_dispatch: dispatch ? { ...dispatch, prerequisites: "Parent must verify actual native tool model/full-ID support, version support, nesting and managed definition reload before invoking. Preparation is not execution." } : null };
}

export function recordTaskRouting(root: string, task: string, invocation: string, observation: Parameters<typeof finishRouting>[1], now: string) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(task)) throw new CliError("Invalid task ID.");
  if (observation.model) assertModelIdentifier(observation.model);
  if ([observation.provider, observation.evidenceReference, observation.failure].some(value => value && containsCredentialMaterial(value))) throw new CliError("Routing evidence must contain non-secret metadata only.");
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured" || discovery.manifest.identity?.workspace?.role === "member") throw new CliError("Routing evidence requires the task owner.");
  const rel = localPath(discovery.ns, `tasks/${task}/runtime.yaml`);
  assertLocalRoutingStorage(root, rel, discovery.ns.localDir, task);
  const runtime = readBoundedYaml(path.join(root, rel));
  new SchemaValidator(loadFramework()).assertValid("task-runtime.schema.json", runtime, rel);
  const record = runtime.routing_decisions?.find((r: any) => r.invocation_id === invocation);
  if (!record || record.status === "blocked") throw new CliError("No dispatchable invocation with this ID.");
  if (record.completion_status === "verified") throw new CliError("Verified execution evidence is immutable.");
  const result = finishRouting(record as RoutingDecision, observation);
  Object.assign(record, result);
  if (result.completion_status === "verified") {
    runtime.phase_executions ??= [];
    runtime.phase_executions.push({ phase: record.worker === "readiness-validator" ? "readiness-validation" : record.phase === "reviewer" ? "review" : record.phase, agent_id: record.agent, provider: observation.provider, model: observation.model, started_at: null, completed_at: now, evidence_reference: observation.evidenceReference });
  }
  new SchemaValidator(loadFramework()).assertValid("task-runtime.schema.json", runtime, rel);
  applyStaged(root, [{ relPath: rel, content: stringify(runtime) }]);
  return result;
}
