import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { CliError, Deps, FrameworkContext, Plan, PlanEntry, TargetRepositoryContext } from "../types/index.js";
import { loadAdapterDescriptor, loadFramework } from "../config/framework-loader.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { validateProjectMembership } from "../validation/semantic-validator.js";
import { findBrokenKnowledgeTree } from "../validation/reference-validator.js";
import { discoverRepository } from "../discovery/repository-discovery.js";
import { recommendProfiles } from "../discovery/profile-detection.js";
import { detectKnowledgeLayout, knowledgeDocs, renderKnowledgeDoc } from "../rendering/knowledge-renderer.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { applyPlan } from "../materialization/executor.js";
import { planHasConflicts, planWrites } from "../materialization/planner.js";
import { planRuntimeSnapshot } from "../materialization/runtime-snapshot.js";
import { renderPreview } from "../ui/preview.js";
import { Json, jsonEquals } from "../materialization/merge-engine.js";
import { NamespaceContext } from "../framework/namespace.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath, renderTokens, runtimePath } from "../framework/paths.js";
import { buildRuntimeManifest, serializeRuntimeManifest } from "../config/manifest.js";
import { loadCliPackageInfo } from "../utils/cli-package.js";
import { portableSkillPath, portableWorkflowContracts } from "../rendering/portable-skill-renderer.js";
import { identityFromProject, validateIdentity } from "../config/scope.js";

export interface InitOptions {
  here: boolean;
  dryRun: boolean;
  refresh: boolean;
  /** Documented automation flag: skip the interactive apply confirmation. */
  yes: boolean;
}

const NOT_CONFIGURED_MSG = [
  "Poimen is not configured for this repository.",
  "Run: poimen config --agent <claude-code|codex|gemini-cli|antigravity-cli|github-copilot>",
  "No files were changed.",
];

const PORTABLE_SKILL_ADAPTERS = new Set(["codex", "gemini-cli", "antigravity-cli", "github-copilot"]);

export async function runInitCommand(
  cwd: string,
  opts: InitOptions,
  deps: Deps,
  ctxOverride?: FrameworkContext,
): Promise<number> {
  if (!opts.here) throw new CliError("poimen init requires --here in this pilot (operate on the current repository).");
  const ctx = ctxOverride ?? loadFramework();
  const target: TargetRepositoryContext = { root: path.resolve(cwd) };

  // ---- Namespace: init never selects, creates, or changes it — read-only. ----
  const discovery = discoverNamespace(target.root);
  if (discovery.status === "conflict") {
    deps.err(`Namespace conflict: ${discovery.reason}`);
    deps.err("No files were changed.");
    return 1;
  }
  if (discovery.status === "not-configured") {
    for (const l of NOT_CONFIGURED_MSG) deps.err(l);
    return 1;
  }
  const ns = discovery.ns;

  // ---- Preconditions: configured, enabled agent, materialization present ----
  const projText = readTextIfExists(path.join(target.root, projectPath(ns, "project.yaml")));
  const localText = readTextIfExists(path.join(target.root, localPath(ns, "config.yaml")));
  if (projText === undefined || localText === undefined) {
    for (const l of NOT_CONFIGURED_MSG) deps.err(l);
    return 1;
  }
  const project = parseYaml(projText) as Record<string, any>;
  const local = parseYaml(localText) as Record<string, any>;
  validateIdentity(project, local, discovery.manifest);
  const scope = identityFromProject(project);
  const enabledAgents = Object.entries<any>(project?.ai_agents ?? {})
    .filter(([, a]) => a?.enabled === true)
    .map(([id]) => id);
  if (enabledAgents.length === 0) {
    for (const l of NOT_CONFIGURED_MSG) deps.err(l);
    return 1;
  }
  // Init never selects agents and never performs first-time materialization:
  // missing selected-adapter files are reported and directed back to config.
  const missingNative: string[] = [];
  for (const agentId of enabledAgents) {
    if (!ctx.adapterCatalog[agentId]) continue;
    const descriptor = loadAdapterDescriptor(ctx, agentId);
    for (const decl of descriptor.generated_files) {
      const resolvedDeclPath = renderTokens(decl.path, ns, `adapter descriptor entry ${decl.path}`);
      if (!fs.existsSync(path.join(target.root, resolvedDeclPath))) missingNative.push(resolvedDeclPath);
    }
    if (PORTABLE_SKILL_ADAPTERS.has(agentId)) {
      for (const sourceContract of portableWorkflowContracts(ctx)) {
        const skillPath = portableSkillPath(ctx, ns, sourceContract);
        if (!fs.existsSync(path.join(target.root, skillPath))) missingNative.push(skillPath);
      }
    }
  }
  if (missingNative.length > 0) {
    deps.err(`Selected adapter materialization is missing (${missingNative.length} file(s)), e.g.: ${missingNative.slice(0, 3).join(", ")}`);
    deps.err(`Init never performs first-time materialization. Run: poimen config --agent ${enabledAgents[0]}`);
    deps.err("No files were changed.");
    return 1;
  }

  // ---- Deterministic, scope-aware discovery (never recursively scans children) ----
  if (scope?.mode === "workspace" && scope.workspaceRole === "root") {
    const registry = project.workspace?.repositories ?? [];
    deps.out(`Workspace discovery — ${registry.length} registered child repository reference(s); child contents were not loaded.`);
    for (const child of registry) {
      const connection = local.repository_connections?.[child.id];
      const status = connection ? (fs.existsSync(path.resolve(target.root, connection.path)) ? "locally resolvable (not verified)" : "unavailable") : "registered";
      deps.out(`  ${child.id}: ${status}`);
    }
    deps.out("");
  }
  if (scope?.mode === "workspace" && scope.workspaceRole === "member") {
    const connection = local.workspace_connections?.[scope.workspaceId ?? ""];
    if (connection) {
      const status = fs.existsSync(path.resolve(target.root, connection.path)) ? "locally resolvable (not verified)" : "unavailable";
      deps.out(`Parent workspace ${scope.workspaceId}: ${status}.`);
    } else deps.out(`Parent workspace ${scope.workspaceId}: no local connection configured.`);
    deps.out("");
  }
  const repoDiscovery = discoverRepository(target.root);
  const recommendations = recommendProfiles(ctx, repoDiscovery).filter(
    (r) => !(project?.profiles?.enabled ?? []).includes(r.profileId),
  );

  deps.out(`Repository discovery (deterministic, local only) — ${repoDiscovery.facts.length} facts:`);
  for (const f of repoDiscovery.facts.slice(0, 12)) {
    deps.out(`  ${f.classification}: ${f.fact}${f.evidence ? ` (evidence: ${f.evidence})` : ""}`);
  }
  if (repoDiscovery.facts.length > 12) deps.out(`  … ${repoDiscovery.facts.length - 12} more`);
  deps.out("");

  // ---- Profile confirmation (recommendations only; declining never blocks) ----
  const confirmedProfiles: string[] = [];
  for (const rec of recommendations) {
    deps.out(`Recommended technology profile: ${rec.profileId}`);
    for (const h of rec.matchedHints) deps.out(`  hint: ${h}`);
    if (opts.dryRun) {
      deps.out("  (dry run: profile activation requires interactive confirmation on a normal run)");
    } else if (!deps.isInteractive()) {
      deps.out("  Non-interactive terminal: profile NOT enabled (activation requires explicit human confirmation).");
    } else {
      const yes = await deps.confirm(`Enable technology profile "${rec.profileId}"? [y/N]`);
      if (yes) confirmedProfiles.push(rec.profileId);
      else deps.out(`  Profile "${rec.profileId}" not enabled (declining does not block initialization).`);
    }
  }
  deps.out("");

  // ---- Plan ----
  const now = deps.now();
  const plan = buildInitPlan(ctx, target, ns, project, repoDiscovery, confirmedProfiles, now, opts.refresh);
  const allEnabledProfiles = [...new Set([...(project?.profiles?.enabled ?? []), ...confirmedProfiles])];
  plan.entries.push(...buildRuntimeSnapshotEntries(ctx, target, ns, allEnabledProfiles, scope!));
  const brokenRefs = [
    ...findBrokenKnowledgeRefs(target, ns, plan),
    ...findBrokenKnowledgeTree(target.root, ns.projectDir),
  ];
  if (brokenRefs.length) {
    for (const b of brokenRefs) deps.err(`Broken reference: ${b}`);
    deps.err("Initialization aborted before any write.");
    return 1;
  }

  deps.out("Initialization plan:");
  deps.out("");
  renderPreview(plan, deps.out);
  deps.out("");

  if (opts.dryRun) {
    deps.out("Dry run: no files were changed.");
    return 0;
  }
  if (planHasConflicts(plan)) {
    deps.err("Unresolved conflicts exist. Nothing was applied.");
    return 1;
  }
  const writes = planWrites(plan);
  if (writes.length === 0) {
    deps.out("Repository is already initialized. No changes required.");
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
    approved = await deps.confirm("Apply this Poimen initialization? [y/N]");
  }
  if (!approved) {
    deps.out("Initialization cancelled.");
    deps.out("No files were changed.");
    return 1;
  }

  applyPlan(target, plan);
  const schemas = new SchemaValidator(ctx);
  const projectConfigPath = projectPath(ns, "project.yaml");
  const updated = parseYaml(fs.readFileSync(path.join(target.root, projectConfigPath), "utf8"));
  schemas.assertValid("project.schema.json", updated, projectConfigPath);
  validateProjectMembership(ctx, updated);
  const updatedLocal = parseYaml(fs.readFileSync(path.join(target.root, localPath(ns, "config.yaml")), "utf8"));
  const updatedManifest = parseYaml(fs.readFileSync(path.join(target.root, runtimePath(ns, "manifest.yaml")), "utf8"));
  schemas.assertValid("local-config.schema.json", updatedLocal, localPath(ns, "config.yaml"));
  validateIdentity(updated, updatedLocal, updatedManifest);

  deps.out("");
  deps.out(`Applied ${writes.length} file change(s). Draft knowledge generated under ${projectPath(ns, "knowledge")}/.`);
  deps.out("All generated knowledge has status: draft. STOP: a human must review and approve it.");
  deps.out("No lifecycle task was created; init never starts a delivery phase.");
  return 0;
}

function buildRuntimeSnapshotEntries(ctx: FrameworkContext, target: TargetRepositoryContext, ns: NamespaceContext, enabledProfiles: string[], scope: NonNullable<ReturnType<typeof identityFromProject>>): PlanEntry[] {
  const cli = loadCliPackageInfo();
  const manifestDoc = buildRuntimeManifest(ns, cli, ctx.frameworkVersion, scope);
  const manifestContent = serializeRuntimeManifest(manifestDoc);
  const manifestRelPath = runtimePath(ns, "manifest.yaml");
  return planRuntimeSnapshot(ctx, target, ns, manifestRelPath, manifestContent, enabledProfiles);
}

function buildInitPlan(
  ctx: FrameworkContext,
  target: TargetRepositoryContext,
  ns: NamespaceContext,
  project: Record<string, any>,
  discovery: ReturnType<typeof discoverRepository>,
  confirmedProfiles: string[],
  now: string,
  refresh: boolean,
): Plan {
  const entries: PlanEntry[] = [];
  const projectName = path.basename(target.root);

  // Layout detection: a repository initialized with the legacy flat layout
  // keeps it (its index is preserved, its concern documents reconcile);
  // absent knowledge gets the feature-oriented default.
  const existingIndex = readTextIfExists(path.join(target.root, projectPath(ns, "knowledge/index.md")));
  const layout = detectKnowledgeLayout(existingIndex);
  if (layout === "flat") {
    entries.push({
      path: projectPath(ns, "knowledge/index.md"),
      owner: "core",
      action: "PRESERVE",
      reason: "legacy flat knowledge index preserved (migration is human-approved: onboarding/existing-project-migration.md)",
    });
  }

  for (const doc of knowledgeDocs(layout)) {
    const rel = projectPath(ns, `knowledge/${doc}`);
    const existing = readTextIfExists(path.join(target.root, rel));
    const base = { path: rel, owner: "core" };
    if (existing === undefined) {
      entries.push({ ...base, action: "CREATE", reason: "draft knowledge from template + deterministic discovery (status: draft)", desiredContent: renderKnowledgeDoc(ctx, ns, doc, { projectName, timestamp: now, discovery }) });
      continue;
    }
    const isApproved = /^Status:\s*approved/m.test(existing);
    if (isApproved) {
      entries.push({ ...base, action: "PRESERVE", reason: "approved knowledge is never silently replaced; discovery differences must be raised as findings" });
      continue;
    }
    if (!refresh) {
      entries.push({ ...base, action: "PRESERVE", reason: "existing knowledge preserved (re-run without --refresh)" });
      continue;
    }
    const rendered = renderKnowledgeDoc(ctx, ns, doc, { projectName, timestamp: now, discovery });
    if (rendered === existing) entries.push({ ...base, action: "NO_CHANGE", reason: "draft already matches discovery" });
    else entries.push({ ...base, action: "UPDATE", reason: "--refresh: reconcile draft knowledge with current discovery", desiredContent: rendered });
  }

  // Project onboarding state — never downgrade, never auto-approve knowledge,
  // never touch namespace (immutable once set).
  const desired = structuredClone(project) as Record<string, any>;
  const onboarding = (desired.onboarding ??= {});
  if (onboarding.status === "configured" || onboarding.status === "not-configured") onboarding.status = "initialized-draft";
  if (onboarding.initialized_at == null) onboarding.initialized_at = now;
  if (onboarding.knowledge_status === "absent" || onboarding.knowledge_status == null) onboarding.knowledge_status = "draft";
  const enabled: string[] = (desired.profiles ??= { enabled: [] }).enabled ?? [];
  for (const p of confirmedProfiles) if (!enabled.includes(p)) enabled.push(p);
  desired.profiles.enabled = enabled;

  const projectConfigPath = projectPath(ns, "project.yaml");
  if (jsonEquals(project as Json, desired as Json)) {
    entries.push({ path: projectConfigPath, owner: "core", action: "NO_CHANGE", reason: "onboarding state already initialized" });
  } else {
    entries.push({
      path: projectConfigPath,
      owner: "core",
      action: "UPDATE",
      reason: "onboarding → initialized-draft, knowledge_status → draft" + (confirmedProfiles.length ? `, enable profile(s): ${confirmedProfiles.join(", ")}` : ""),
      desiredContent:
        "# Poimen tracked project configuration — updated by poimen init.\n" +
        stringifyYaml(desired, { lineWidth: 100 }),
    });
  }
  return { entries };
}

/** Knowledge index references must resolve on disk or within this plan. */
function findBrokenKnowledgeRefs(target: TargetRepositoryContext, ns: NamespaceContext, plan: Plan): string[] {
  const planned = new Set(plan.entries.filter((e) => e.desiredContent !== undefined || e.action === "PRESERVE" || e.action === "NO_CHANGE").map((e) => e.path));
  const index = plan.entries.find((e) => e.path.endsWith("knowledge/index.md"));
  const indexText = index?.desiredContent ?? readTextIfExists(path.join(target.root, projectPath(ns, "knowledge/index.md")));
  if (!indexText) return [];
  const escapedProjectDir = ns.projectDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const refPattern = new RegExp("`(" + escapedProjectDir + "/knowledge/[^`]+?\\.md)`", "g");
  const broken: string[] = [];
  for (const m of indexText.matchAll(refPattern)) {
    const rel = m[1]!;
    if (!planned.has(rel) && !fs.existsSync(path.join(target.root, rel))) broken.push(rel);
  }
  return broken;
}
