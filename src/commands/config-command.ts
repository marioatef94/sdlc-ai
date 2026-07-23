import { parse as parseYaml } from "yaml";
import * as path from "node:path";
import * as fs from "node:fs";
import { CliError, Deps, FrameworkContext, Plan, TargetRepositoryContext } from "../types/index.js";
import { loadAdapterDescriptor, loadFramework } from "../config/framework-loader.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import {
  validateAdapterReferences,
  validateLocalMembership,
  validateProjectMembership,
} from "../validation/semantic-validator.js";
import { buildConfigPlan, planHasConflicts, planWrites, validatePlannedContent } from "../materialization/planner.js";
import { planRuntimeSnapshot } from "../materialization/runtime-snapshot.js";
import { applyPlan } from "../materialization/executor.js";
import { renderPreview } from "../ui/preview.js";
import { AgentDetection } from "../config/local-config.js";
import { DEFAULT_NAMESPACE_ID, NamespaceContext, buildNamespaceContext, validateNamespaceId } from "../framework/namespace.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath, runtimePath } from "../framework/paths.js";
import { buildRuntimeManifest, serializeRuntimeManifest } from "../config/manifest.js";
import { loadCliPackageInfo } from "../utils/cli-package.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { ScopeIdentity, assertRepositoryId, assertWorkspaceId, readCompleteCurrentIdentity, inferRepositoryId, inferWorkspaceId, readNormalizedOperatingIdentity, validateIdentity, workspaceInference } from "../config/scope.js";

export interface ConfigOptions {
  agent: string;
  dryRun: boolean;
  /** Documented automation flag: skip the interactive apply confirmation. */
  yes: boolean;
  /** Project namespace id; omitted means "poimen" on first configuration, or the locked value thereafter. */
  namespace?: string;
  mode?: "standalone" | "workspace";
  workspaceRole?: "root" | "member";
  repositoryId?: string;
  workspaceId?: string;
}

export interface ConfigurationOptions extends Omit<ConfigOptions, "agent"> {
  agents: readonly string[];
  presentation?: "config" | "setup";
}

export interface PreparedConfiguration {
  ctx: FrameworkContext;
  target: TargetRepositoryContext;
  ns: NamespaceContext;
  scope: ScopeIdentity;
  descriptors: readonly ReturnType<typeof loadAdapterDescriptor>[];
  detections: Record<string, AgentDetection>;
  plan: Plan;
}

export async function runConfigCommand(
  cwd: string,
  opts: ConfigOptions,
  deps: Deps,
  ctxOverride?: FrameworkContext,
): Promise<number> {
  return runConfigurationCommand(cwd, { ...opts, agents: [opts.agent], presentation: "config" }, deps, ctxOverride);
}

export async function runConfigurationCommand(
  cwd: string,
  opts: ConfigurationOptions,
  deps: Deps,
  ctxOverride?: FrameworkContext,
): Promise<number> {
  const prepared = prepareConfigurationCommand(cwd, opts, deps, ctxOverride);
  if (!prepared) return 1;
  const { ctx, target, ns, descriptors, detections, plan } = prepared;

  let planHeading = "Planned file changes\n--------------------";
  if (opts.presentation !== "setup") {
    const agentIds = descriptors.map((current) => current.adapter.id).join(", ");
    const plural = descriptors.length === 1 ? "" : "s";
    planHeading = `Poimen configuration plan for agent${plural} "${agentIds}" (framework ${ctx.frameworkVersion}, namespace "${ns.id}"):`;
  }
  deps.out(planHeading);
  deps.out("");
  renderPreview(plan, deps.out);
  deps.out("");

  if (opts.dryRun) {
    deps.out("Dry run: no files were changed.");
    return 0;
  }
  if (planHasConflicts(plan)) {
    deps.err("Unresolved conflicts exist. Nothing was applied (atomic apply requires a conflict-free plan).");
    return 1;
  }
  const writes = planWrites(plan);
  if (writes.length === 0) {
    deps.out("Configuration is already up to date. No changes required.");
    if (opts.presentation === "setup") deps.out("✓ Poimen setup completed");
    if (opts.presentation === "setup") deps.out("Next: poimen init --here");
    return 0;
  }

  let approved: boolean;
  if (opts.yes) {
    approved = true;
    deps.out("Confirmation skipped via --yes (documented automation flag).");
  } else if (!deps.isInteractive()) {
    deps.err("This terminal is not interactive; approval cannot be assumed.");
    deps.err("Re-run in an interactive terminal, or pass --yes to approve explicitly.");
    deps.err("No files were changed.");
    return 1;
  } else {
    approved = await deps.confirm("Apply these Poimen configuration changes? [y/N]");
  }
  if (!approved) {
    deps.out(opts.presentation === "setup" ? "Setup cancelled." : "Configuration cancelled.");
    deps.out("No files were changed.");
    return 1;
  }

  const written = applyPreparedConfiguration(prepared, deps);
  deps.out("");
  if (opts.presentation === "setup") deps.out("✓ Poimen setup completed");
  else deps.out(`Applied ${written} file change(s).`);
  for (const current of descriptors) {
    if (!detections[current.adapter.id]!.installed) deps.out(`${current.adapter.product} runtime was not detected (verification_status: pending); materialization does not require it.`);
  }
  deps.out("Next: poimen init --here");
  return 0;
}

export function prepareConfigurationCommand(
  cwd: string,
  opts: ConfigurationOptions,
  deps: Deps,
  ctxOverride?: FrameworkContext,
  detectionOverrides?: Record<string, AgentDetection>,
): PreparedConfiguration | undefined {
  const ctx = ctxOverride ?? loadFramework();
  const target: TargetRepositoryContext = { root: path.resolve(cwd) };
  const agents = [...new Set(opts.agents)];
  if (agents.length === 0) throw new CliError("Select at least one AI coding agent.");

  if (agents.includes("antigravity")) {
    deps.err('The legacy "antigravity" adapter combined two different Google coding agents.');
    deps.err("");
    deps.err("Select one explicitly:");
    deps.err("");
    deps.err("  poimen config --agent gemini-cli");
    deps.err("  poimen config --agent antigravity-cli");
    deps.err("");
    deps.err("No files were changed.");
    return undefined;
  }

  const nsResult = resolveNamespace(target, opts, deps);
  if (nsResult === undefined) return undefined; // resolveNamespace already reported the error
  const ns = nsResult;
  if (blockLegacyConfiguration(target, ns, deps)) return undefined;
  const scope = resolveIdentity(target, ns, opts, deps);

  const descriptors = agents.map((agent) => loadAdapterDescriptor(ctx, agent));
  const descriptor = descriptors[0]!;
  for (const current of descriptors) validateAdapterReferences(ctx, current);
  validateAdapterReferences(ctx, descriptor); // semantic layer — fails before any write

  const detections = Object.fromEntries(descriptors.map((descriptor) => [
    descriptor.adapter.id,
    detectionOverrides?.[descriptor.adapter.id] ?? detectAdapterRuntime(descriptor, deps),
  ]));
  const now = deps.now();
  const plan = buildConfigPlan(ctx, target, ns, descriptors, agents, detections, now, scope);
  plan.entries.push(...buildRuntimeSnapshotEntries(ctx, target, ns, scope));
  const prepared = { ctx, target, ns, scope, descriptors, detections, plan };
  validatePreparedConfiguration(prepared);
  return prepared;
}

export function validatePreparedConfiguration(prepared: PreparedConfiguration): void {
  const schemas = new SchemaValidator(prepared.ctx);
  validatePlannedContent(prepared.ctx, prepared.ns, prepared.plan, schemas);
  semanticallyValidatePlannedDocs(prepared.ctx, prepared.ns, prepared.plan);
}

export function applyPreparedConfiguration(prepared: PreparedConfiguration, deps: Deps): number {
  const written = applyPreparedPlan(prepared);
  postValidateConfiguration(prepared, deps);
  return written;
}

export function applyPreparedPlan(prepared: PreparedConfiguration): number {
  return applyPlan(prepared.target, prepared.plan);
}

export function postValidateConfiguration(prepared: PreparedConfiguration, deps: Deps): void {
  postValidate(prepared.ctx, prepared.ns, prepared.target, deps);
}

/**
 * Resolve and lock the project namespace. Returns undefined (having already
 * reported the error via deps.err) when resolution fails; the caller must
 * treat that as exit code 1 with zero writes.
 */
function resolveNamespace(target: TargetRepositoryContext, opts: Pick<ConfigurationOptions, "namespace">, deps: Deps): NamespaceContext | undefined {
  const discovery = discoverNamespace(target.root);

  if (discovery.status === "conflict") {
    deps.err(`Namespace conflict: ${discovery.reason}`);
    deps.err("No files were changed.");
    return undefined;
  }

  if (discovery.status === "configured") {
    if (opts.namespace !== undefined) {
      validateNamespaceId(opts.namespace); // surfaces invalid input even if it would also be rejected as a change
      if (opts.namespace !== discovery.ns.id) {
        deps.err(`This repository is configured with namespace "${discovery.ns.id}".`);
        deps.err("Changing the namespace after first configuration is not supported.");
        deps.err("A dedicated namespace migration workflow is required.");
        deps.err("No files were changed.");
        return undefined;
      }
    }
    return discovery.ns;
  }

  // Not configured: first configuration creates and locks the namespace.
  const id = opts.namespace ?? DEFAULT_NAMESPACE_ID;
  validateNamespaceId(id); // throws CliError (invalid shape / reserved) before any write
  const ns = buildNamespaceContext(id);
  assertNoNamespaceCollision(target, ns);
  return ns;
}

/**
 * Reject a fresh namespace whose runtime directory already exists for an
 * unrelated reason. The project/local directories are not checked here:
 * their per-file materializers already reconcile pre-existing content
 * (deep-merge / schema validation), including repositories migrating from
 * before the namespace runtime manifest existed.
 */
function assertNoNamespaceCollision(target: TargetRepositoryContext, ns: NamespaceContext): void {
  if (fs.existsSync(path.join(target.root, ns.runtimeDir))) {
    throw new CliError(`Namespace "${ns.id}" collides with an existing path: ${ns.runtimeDir} already exists in this repository. No files were changed.`);
  }
}

function buildRuntimeSnapshotEntries(ctx: FrameworkContext, target: TargetRepositoryContext, ns: NamespaceContext, scope?: ScopeIdentity) {
  const cli = loadCliPackageInfo();
  const manifestRelPath = runtimePath(ns, "manifest.yaml");
  const existingManifest = readTextIfExists(path.join(target.root, manifestRelPath));
  // Preserve an old manifest when reconciling an old project without an explicit
  // scope. This is compatibility interpretation, not an implicit migration.
  const manifestContent = scope === undefined && existingManifest !== undefined
    ? existingManifest
    : serializeRuntimeManifest(buildRuntimeManifest(ns, cli, ctx.frameworkVersion, scope!));

  const existingProjectText = readTextIfExists(path.join(target.root, projectPath(ns, "project.yaml")));
  let enabledProfiles: string[] = [];
  if (existingProjectText !== undefined) {
    try {
      const parsed = parseYaml(existingProjectText) as Record<string, any>;
      enabledProfiles = parsed?.profiles?.enabled ?? [];
    } catch {
      enabledProfiles = [];
    }
  }
  return planRuntimeSnapshot(ctx, target, ns, manifestRelPath, manifestContent, enabledProfiles);
}

export function detectAdapterRuntime(descriptor: ReturnType<typeof loadAdapterDescriptor>, deps: Deps): AgentDetection {
  const runtime = descriptor.runtime;
  if (!runtime) return { installed: false, available: false, verificationStatus: "pending" };
  const expectedPrefix = `${runtime.command} `;
  if (!runtime.verification.startsWith(expectedPrefix)) {
    return { installed: false, available: false, verificationStatus: "pending" };
  }
  const args = runtime.verification.slice(expectedPrefix.length).split(/\s+/).filter(Boolean);
  if (args.length === 0) return { installed: false, available: false, verificationStatus: "pending" };

  const probe = deps.probeVersion(runtime.command, args);
  if (probe.ok) {
    try {
      const match = new RegExp(runtime.version_pattern, "i").exec(probe.output);
      if (match?.[1]) {
        return {
          installed: true,
          available: true,
          verificationStatus: "passed",
          version: match[1],
        };
      }
    } catch {
      // Invalid adapter contracts fail closed and remain non-blocking for config.
    }
  }
  return { installed: false, available: false, verificationStatus: "pending" };
}

/** Semantic (layer 3) validation of the documents about to be written. */
function semanticallyValidatePlannedDocs(ctx: FrameworkContext, ns: NamespaceContext, plan: ReturnType<typeof buildConfigPlan>): void {
  const projectConfigPath = projectPath(ns, "project.yaml");
  const localConfigPath = localPath(ns, "config.yaml");
  let project: any;
  let local: any;
  for (const e of plan.entries) {
    if (!e.desiredContent) continue;
    if (e.path === projectConfigPath) { project = parseYaml(e.desiredContent); validateProjectMembership(ctx, project); }
    if (e.path === localConfigPath) { local = parseYaml(e.desiredContent); validateLocalMembership(ctx, local); }
  }
  if (project) validateIdentity(project, local);
}

/** Validate the resulting on-disk files after apply. */
function postValidate(ctx: FrameworkContext, ns: NamespaceContext, target: TargetRepositoryContext, deps: Deps): void {
  const schemas = new SchemaValidator(ctx);
  const projRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  schemas.assertValid("project.schema.json", parseYaml(fs.readFileSync(path.join(target.root, projRel), "utf8")), projRel);
  schemas.assertValid("local-config.schema.json", parseYaml(fs.readFileSync(path.join(target.root, localRel), "utf8")), localRel);
  validateIdentity(parseYaml(fs.readFileSync(path.join(target.root, projRel), "utf8")), parseYaml(fs.readFileSync(path.join(target.root, localRel), "utf8")), parseYaml(fs.readFileSync(path.join(target.root, runtimePath(ns, "manifest.yaml")), "utf8")));
  deps.out("Post-apply validation: project and local configuration match their schemas.");
}

function resolveIdentity(target: TargetRepositoryContext, ns: NamespaceContext, opts: ConfigurationOptions, deps: Deps): ScopeIdentity {
  const existingText = readTextIfExists(path.join(target.root, projectPath(ns, "project.yaml")));
  const existingProject = existingText ? parseYaml(existingText) : undefined;
  const normalized = readNormalizedOperatingIdentity(existingProject);
  const mode = opts.mode ?? normalized?.mode ?? "standalone";
  if (!["standalone", "workspace"].includes(mode)) throw new CliError(`Invalid mode "${mode}". Use standalone or workspace.`);
  const role = mode === "workspace" ? (opts.workspaceRole ?? normalized?.workspaceRole ?? "root") : undefined;
  if (role && !["root", "member"].includes(role)) throw new CliError(`Invalid workspace role "${role}". Use root or member.`);
  if (mode === "standalone" && (opts.workspaceId || opts.workspaceRole)) throw new CliError("Workspace options are valid only with --mode workspace.");
  const current = readCompleteCurrentIdentity(existingProject);
  const inferredRepo = opts.repositoryId === undefined;
  const repository = opts.repositoryId ? { value: opts.repositoryId, evidence: "explicit --repository-id", confidence: "high" as const } : inferRepositoryId(target.root, existingProject);
  if (!repository) throw new CliError("Repository ID could not be inferred safely. Pass --repository-id <id>.");
  assertRepositoryId(repository.value);
  const localText = readTextIfExists(path.join(target.root, localPath(ns, "config.yaml")));
  let existingLocal: any;
  try { existingLocal = localText ? parseYaml(localText) : undefined; } catch { existingLocal = undefined; }
  const memberResult = role === "member" && !opts.workspaceId ? workspaceInference(existingLocal) : undefined;
  if (memberResult?.status === "ambiguous") throw new CliError(`Workspace ID could not be inferred unambiguously.\nCandidates:\n${memberResult.candidates.map((c) => `- ${c.value} — ${c.evidence}`).join("\n")}\nPass --workspace-id <id>.\nNo files were changed.`);
  const workspace = mode === "workspace" ? (opts.workspaceId ? { value: opts.workspaceId, evidence: "explicit --workspace-id", confidence: "high" as const } : memberResult?.status === "resolved" ? memberResult.candidate : inferWorkspaceId(target.root, role!, repository.value, existingProject, existingLocal)) : undefined;
  if (mode === "workspace" && !workspace) throw new CliError("Workspace ID is ambiguous for a workspace member. Pass --workspace-id <id>.");
  if (workspace) assertWorkspaceId(workspace.value);
  if (opts.yes && !deps.isInteractive() && ((inferredRepo && repository.confidence !== "high") || (!!workspace && opts.workspaceId === undefined && workspace.confidence !== "high"))) {
    throw new CliError(`Non-interactive configuration cannot approve a medium-confidence inferred identity. Re-run with an explicit --repository-id or --workspace-id. No files were changed.`);
  }
  const desired: ScopeIdentity = { mode, repositoryId: repository.value, ...(mode === "workspace" ? { workspaceId: workspace!.value, workspaceRole: role! } : {}) };
  if (current && (current.mode !== desired.mode || current.repositoryId !== desired.repositoryId || current.workspaceId !== desired.workspaceId || current.workspaceRole !== desired.workspaceRole)) throw new CliError("Changing operating identity after first configuration is not supported. A dedicated migration workflow is required. No files were changed.");
  deps.out("Operating identity preview:");
  deps.out(`  Repository ID: ${repository.value}`); deps.out(`  Evidence: ${repository.evidence}`); deps.out(`  Confidence: ${repository.confidence}` + (repository.fallback ? " (fallback)" : ""));
  if (workspace) {
    deps.out(`  Workspace ID: ${workspace.value}`);
    deps.out(`  Evidence: ${workspace.evidence}`);
    deps.out(`  Confidence: ${workspace.confidence}` + (workspace.fallback ? " (fallback)" : ""));
    deps.out(`  Workspace role: ${role === "root" ? "Control repository" : "Workspace member"}`);
  }
  return desired;
}

function blockLegacyConfiguration(target: TargetRepositoryContext, ns: NamespaceContext, deps: Deps): boolean {
  const text = readTextIfExists(path.join(target.root, projectPath(ns, "project.yaml")));
  if (text === undefined) return false;
  let project: unknown;
  try { project = parseYaml(text); } catch { return false; }
  if (readNormalizedOperatingIdentity(project)?.source !== "legacy") return false;
  deps.err("Legacy Poimen structural configuration was detected.");
  deps.err("");
  deps.err("The configuration was read for compatibility, but this command will not");
  deps.err("silently migrate it to the current operating model.");
  deps.err("");
  deps.err("An explicit migration workflow is required.");
  deps.err("");
  deps.err("No files were changed.");
  return true;
}
