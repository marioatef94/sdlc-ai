import * as fs from "node:fs";
import * as path from "node:path";
import { CliError, type Deps, type FrameworkContext } from "../types/index.js";
import { capabilityProfiles, type CapabilityProfile } from "../models/configuration.js";
import { emitDataTable } from "../ui/data-table.js";
import { applyResourceMutation, readState, runProfileStateCommand, runIntegrationStateCommand } from "./resource-commands.js";
import { recommendProfiles } from "../discovery/profile-detection.js";
import { readTextIfExists } from "../utils/filesystem.js";
import { listSkillIds, readSkill } from "../skills/store.js";
import { DELIVERY_PHASES, readMappings, writeMappings, validateMapping, mappingFile, SKILL_ACTIVATION_LABELS, type SkillMapping } from "../skills/mapping.js";
import type { CanonicalSkill, SkillScope } from "../skills/types.js";
import {
  addModelRoute, CAPABILITY_LABELS, capabilitySummary, confirmMigratedRoutes, describeModelRoute, editModelRoute,
  effectiveModelRouting, knownModelsForAgent, moveModelRoute, removeModelRoute, withModelRoutes, type CapabilityRoutes,
} from "../routing/model-routes.js";
import { describeSkillRouting, skillRoutingRow, suggestSkillRouting, suggestionToMapping, type SkillRoutingSuggestion } from "../routing/skill-routing.js";
import { guardrailRoutingRows, integrationRoutingRows, profileRoutingRows } from "../routing/assets.js";
import { renderResolvedRouting, resolveRouting, ROUTABLE_PHASES, type RiskLevel, type RoutingContext } from "../routing/resolver.js";
import { readManifest } from "./route-task.js";
import { createTerminalPresentation } from "../ui/terminal.js";

/**
 * Unified Routing (`poimen route` and the `<asset> route` shortcuts).
 *
 *   route    — interactive configuration (this module)
 *   set      — direct, scripted mutation (existing `poimen model set`, `skill map set`, …)
 *   resolve  — read-only explanation (`poimen route resolve`)
 *
 * All three share the same routing modules under src/routing; nothing here
 * re-implements resolution or validation.
 */

export interface Choice<T> { value: T; name: string; disabled?: boolean | string }

export interface RoutePrompts {
  choose<T>(message: string, choices: Choice<T>[]): Promise<T>;
  checkbox<T>(message: string, choices: Choice<T>[], selected: T[]): Promise<T[]>;
  text(message: string, initial?: string): Promise<string>;
}

type RouteDeps = Pick<Deps, "out" | "confirm" | "isInteractive" | "now">;
type Area = "models" | "skills" | "profiles" | "guardrails" | "integrations" | "resolve" | "exit";

// ------------------------------------------------------------------ state helpers

interface RoutingState { root: string; ctx: FrameworkContext; project: any; local: any; ns: any }

function loadRoutingState(cwd: string): RoutingState {
  const root = path.resolve(cwd);
  return { root, ...readState(root) };
}

function enabledAgents(state: RoutingState): string[] {
  return Object.entries<any>(state.project.ai_agents ?? {})
    .filter(([id, policy]) => policy?.enabled && state.ctx.adapterCatalog[id]?.release_support === "beta")
    .map(([id]) => id);
}

function agentLabel(state: RoutingState, id: string): string {
  return String(state.ctx.adapterCatalog[id]?.product ?? id);
}

interface InstalledSkill { skill: CanonicalSkill; mapping?: SkillMapping }

function installedSkills(state: RoutingState): InstalledSkill[] {
  const mappings = readMappings(state.root);
  const result: InstalledSkill[] = [];
  for (const scope of ["global", "project"] as const) {
    const ns = scope === "project" ? state.ns : undefined;
    for (const id of listSkillIds(scope, state.root, ns)) {
      const skill = readSkill(scope, id, state.root, ns);
      if (skill) result.push({ skill, mapping: mappings.find((item) => item.skill_id === id && item.scope === scope) });
    }
  }
  return result;
}

function detectProfiles(state: RoutingState) {
  let packageJson: any;
  try { packageJson = JSON.parse(readTextIfExists(path.join(state.root, "package.json")) ?? "null"); } catch { packageJson = undefined; }
  const depsMap = { ...(packageJson?.dependencies ?? {}), ...(packageJson?.devDependencies ?? {}) };
  return recommendProfiles(state.ctx, {
    facts: [], packageJson, hasTsconfig: fs.existsSync(path.join(state.root, "tsconfig.json")), hasCdkJson: fs.existsSync(path.join(state.root, "cdk.json")),
    hasAwsCdkDependency: Object.keys(depsMap).some((id) => id === "aws-cdk-lib" || id.startsWith("@aws-cdk/")),
    sourceDirs: [], testSignals: [], infraSignals: [], docsSignals: [], ciSignals: [], hasGit: fs.existsSync(path.join(state.root, ".git")), entryPoints: [],
  } as any);
}

// ------------------------------------------------------------------ migration

export interface MigrationSummary { available: boolean; lines: string[]; skillsNeedingReview: string[]; modelsToImport: number }

/** Read-only, idempotent: computing the summary never writes. */
export function routingMigrationSummary(state: RoutingState): MigrationSummary {
  const term = createTerminalPresentation(false);
  const ok = term.symbol("success");
  const warn = term.symbol("warning");
  const routing = effectiveModelRouting(state.project, state.local);
  const migratedRoutes = Object.values(routing.capabilities).flat().filter((route) => route?.origin === "migrated").length;
  const skills = installedSkills(state).filter((entry) => entry.skill.meta.status === "active" && !entry.mapping);
  const lines = [
    "Models",
    migratedRoutes
      ? `${ok} Existing mappings imported as ${migratedRoutes} priority route${migratedRoutes === 1 ? "" : "s"} (Migrated; behavior unchanged)`
      : routing.source === "none" ? `${ok} No existing model mappings` : `${ok} Model routes confirmed`,
    "Skills",
    skills.length ? `${warn} ${skills.length} skill${skills.length === 1 ? "" : "s"} need${skills.length === 1 ? "s" : ""} routing confirmation (existing on-demand behavior kept)` : `${ok} No skills need routing confirmation`,
    "Profiles",
    `${ok} Existing profiles preserved`,
    "Guardrails",
    `${ok} Existing configuration preserved (routing cannot weaken guardrails)`,
    "Integrations",
    `${ok} Existing activation rules preserved`,
  ];
  return { available: migratedRoutes > 0 || skills.length > 0, lines, skillsNeedingReview: skills.map((entry) => `${entry.skill.meta.scope}:${entry.skill.meta.id}`), modelsToImport: migratedRoutes };
}

// ------------------------------------------------------------------ tables

function renderCapabilityTable(state: RoutingState, out: (line: string) => void): void {
  const routing = effectiveModelRouting(state.project, state.local);
  emitDataTable(capabilityProfiles.map((capability) => ({ capability, ...capabilitySummary(capability, routing, state.project, state.local) })), [
    { header: "CAPABILITY", value: (row) => CAPABILITY_LABELS[row.capability].title },
    { header: "ROUTES", value: (row) => String(row.routes) },
    { header: "STATUS", value: (row) => row.status },
  ], out);
}

/** Routing details stay untruncated: status and evidence must always be readable. */
function emitBlocks(items: Array<{ title: string; fields: Array<[string, string]> }>, out: (line: string) => void): void {
  for (const item of items) {
    out(item.title);
    for (const [label, value] of item.fields) out(`  ${label}: ${value}`);
  }
}

function renderCapabilityRoutes(state: RoutingState, capability: CapabilityProfile, routes: CapabilityRoutes, out: (line: string) => void): void {
  out(`${CAPABILITY_LABELS[capability].title} — ${CAPABILITY_LABELS[capability].summary}`);
  const list = routes[capability] ?? [];
  if (!list.length) { out("No routes. The coding agent's native model selection applies."); return; }
  const rows = list.map((route, index) => ({ priority: index + 1, route, info: describeModelRoute(capability, route, state.project, state.local) }));
  emitDataTable(rows, [
    { header: "PRIORITY", value: (row) => String(row.priority) },
    { header: "AGENT", value: (row) => agentLabel(state, row.route.agent) },
    { header: "MODEL", value: (row) => row.route.model },
    { header: "STATUS", value: (row) => row.info.status },
    { header: "AVAILABILITY", value: (row) => row.info.availability },
  ], out, { maxCellWidth: 40 });
  for (const row of rows) out(`  ${row.priority}. Evidence: ${row.info.evidence}`);
  for (const row of rows.filter((item) => item.info.availability === "Unavailable")) {
    out(`  Needs attention (priority ${row.priority}): ${row.info.availabilityReason}. The route is kept; fallback skips it at runtime.`);
  }
}

function renderSkillTable(state: RoutingState, out: (line: string) => void): void {
  const rows = installedSkills(state).map((entry) => skillRoutingRow(entry.skill, entry.mapping));
  if (!rows.length) { out("No custom skills installed. Add one:  poimen skill add"); return; }
  emitBlocks(rows.map((row) => ({ title: `${row.id} (${row.scope})`, fields: [
    ["Activation", row.activation], ["Lifecycle", row.lifecycle], ["Relevant when", row.conditions],
    ["Status", row.status], ["Evidence", row.evidence],
  ] })), out);
}

function renderProfileTable(state: RoutingState, out: (line: string) => void): void {
  emitBlocks(profileRoutingRows(state.ctx, state.project, detectProfiles(state)).map((row) => ({ title: `Profile: ${row.id}`, fields: [
    ["Detected when", row.detectedWhen.join("; ") || "—"],
    ["Detected here", row.detected.join("; ") || "no"],
    ["Applicable phases", row.phases.join(", ") || "—"],
    ["Activation", row.activation], ["Status", row.status], ["Evidence", row.evidence],
  ] })), out);
}

function renderGuardrailTable(state: RoutingState, out: (line: string) => void): void {
  emitBlocks(guardrailRoutingRows(state.ctx, state.project, state.root, state.ns.projectDir).map((row) => ({ title: `Guardrail: ${row.title}`, fields: [
    ["Scope", row.scope], ["Applies", row.applies], ["Status", row.status],
    ...(row.rules.length ? [["Rules", row.rules.join(", ")] as [string, string]] : []),
    ["Minimum enforcement", row.minimumEnforcement.join(", ") || "see source"],
    ["Recommended enforcement", row.recommendedEnforcement.join(", ") || "see source"],
    ["Actual enforcement", row.actualEnforcement],
  ] })), out);
  out("Precedence: the most restrictive applicable guardrail wins. Routing can add guardrails, never disable or weaken one.");
}

function renderIntegrationTable(state: RoutingState, out: (line: string) => void): void {
  const rows = integrationRoutingRows(state.ctx, state.project, state.local);
  if (!rows.length) { out("No integrations selected. Add one:  poimen integration add"); return; }
  emitBlocks(rows.map((row) => ({ title: `Integration: ${row.id} (provider ${row.provider})`, fields: [
    ["Capabilities", row.capabilities.join(", ")],
    ["Activation", row.activation],
    ["Relevant phases", row.phases.join(", ")],
    ["Configured", row.configured ? "Yes" : "No"],
    ["Enabled", row.enabled ? "Yes" : "No"],
    ["Allowed agents", row.allowedAgents.join(", ") || "—"],
    ...Object.entries(row.readiness).map(([agent, value]) => [`Readiness (${agent})`, value] as [string, string]),
    ...Object.entries(row.bindingStates).map(([key, value]) => [`Binding (${key})`, value] as [string, string]),
    ["Invocation", row.invocation],
    ["Status", row.status], ["Evidence", row.evidence],
  ] })), out);
}

// ------------------------------------------------------------------ models

async function saveModelRoutes(state: RoutingState, routes: CapabilityRoutes, label: string, deps: RouteDeps): Promise<boolean> {
  const code = await applyResourceMutation(state.root, label, state.project, withModelRoutes(state.local, routes), { dryRun: false, yes: false }, deps);
  return code === 0;
}

export async function runModelRouteCommand(cwd: string, deps: RouteDeps, prompts: RoutePrompts): Promise<number> {
  let state = loadRoutingState(cwd);
  if (!deps.isInteractive()) {
    renderCapabilityTable(state, deps.out);
    for (const capability of capabilityProfiles) renderCapabilityRoutes(state, capability, effectiveModelRouting(state.project, state.local).capabilities, deps.out);
    deps.out("Interactive editing requires a terminal. Scripted changes:  poimen model set <agent> <capability> <model>");
    return 0;
  }
  const agents = enabledAgents(state);
  deps.out(`Configured AI coding agents: ${agents.map((id) => agentLabel(state, id)).join(", ") || "none (run poimen agent add)"}`);
  for (;;) {
    renderCapabilityTable(state, deps.out);
    const capability = await prompts.choose<CapabilityProfile | "back">("Select a capability", [
      ...capabilityProfiles.map((value) => ({ value, name: `${CAPABILITY_LABELS[value].title} — ${CAPABILITY_LABELS[value].summary}` })),
      { value: "back" as const, name: "Back" },
    ]);
    if (capability === "back") return 0;
    for (;;) {
      const routes = effectiveModelRouting(state.project, state.local).capabilities;
      const list = routes[capability] ?? [];
      renderCapabilityRoutes(state, capability, routes, deps.out);
      const action = await prompts.choose<"add" | "priority" | "edit" | "remove" | "back">("Choose an action", [
        { value: "add", name: "Add model", disabled: agents.length ? false : "no configured AI coding agent" },
        { value: "priority", name: "Change priority", disabled: list.length > 1 ? false : "needs two routes" },
        { value: "edit", name: "Edit route", disabled: list.length ? false : "no routes" },
        { value: "remove", name: "Remove route", disabled: list.length ? false : "no routes" },
        { value: "back", name: "Back" },
      ]);
      if (action === "back") break;
      let next: CapabilityRoutes;
      let label: string;
      if (action === "add") {
        const agent = await prompts.choose("Select a configured AI coding agent", agents.map((id) => ({ value: id, name: agentLabel(state, id) })));
        const model = await chooseModel(state, agent, prompts);
        const verified = await deps.confirm(`Has ${agentLabel(state, agent)} → ${model} been verified to run on this machine?`);
        next = addModelRoute(routes, capability, { agent, model, verified }, agents, undefined, deps.now());
        label = `Add ${capability} route ${list.length + 1}: ${agent} → ${model}`;
      } else {
        const priority = await prompts.choose("Select a route", list.map((route, index) => ({ value: index + 1, name: `${index + 1}. ${agentLabel(state, route.agent)} → ${route.model}` })));
        if (action === "priority") {
          const to = await prompts.choose("Move to priority", list.map((_, index) => ({ value: index + 1, name: String(index + 1) })));
          next = moveModelRoute(routes, capability, priority, to);
          label = `Move ${capability} route ${priority} → priority ${to}`;
        } else if (action === "edit") {
          const current = list[priority - 1]!;
          const agent = await prompts.choose("Select a configured AI coding agent", agents.map((id) => ({ value: id, name: agentLabel(state, id) })));
          const model = await chooseModel(state, agent, prompts, current.model);
          const verified = await deps.confirm(`Has ${agentLabel(state, agent)} → ${model} been verified to run on this machine?`);
          next = editModelRoute(routes, capability, priority, { agent, model, verified }, agents, deps.now());
          label = `Edit ${capability} route ${priority}: ${agent} → ${model}`;
        } else {
          next = removeModelRoute(routes, capability, priority);
          label = `Remove ${capability} route ${priority}`;
        }
      }
      deps.out("Proposed routes:");
      renderCapabilityRoutes(state, capability, next, deps.out);
      if (await saveModelRoutes(state, next, label, deps)) state = loadRoutingState(cwd);
    }
  }
}

async function chooseModel(state: RoutingState, agent: string, prompts: RoutePrompts, initial?: string): Promise<string> {
  const known = knownModelsForAgent(agent, effectiveModelRouting(state.project, state.local), state.local);
  const ENTER = "\u0000enter";
  const choice = known.length
    ? await prompts.choose(`Models configured for ${agentLabel(state, agent)} on this machine`, [
      ...known.map((model) => ({ value: model, name: model })),
      { value: ENTER, name: "Enter another model ID available to this agent" },
    ])
    : ENTER;
  const model = choice === ENTER ? (await prompts.text(`Model ID available to ${agentLabel(state, agent)} (checked by the agent at runtime)`, initial)).trim() : choice;
  if (!model) throw new CliError("Model identifier is required.");
  return model;
}

// ------------------------------------------------------------------ skills

export async function customizeSkillMapping(prompts: RoutePrompts, skillId: string, scope: SkillScope, base: Omit<SkillMapping, "skill_id" | "scope">): Promise<SkillMapping> {
  const policy = await prompts.choose("Activation", [
    { value: "manual" as const, name: SKILL_ACTIVATION_LABELS.manual },
    { value: "suggest" as const, name: `${SKILL_ACTIVATION_LABELS.suggest} (recommended)` },
    { value: "required" as const, name: `${SKILL_ACTIVATION_LABELS.required} (invocation not attested)` },
  ]);
  if (policy === "manual") return validateMapping({ skill_id: skillId, scope, policy, phases: [], path_prefixes: [], topics: [] });
  const phases = await prompts.checkbox("Lifecycle phases (select none for a lifecycle-independent skill)", DELIVERY_PHASES.map((phase) => ({ value: phase, name: phase })), base.phases);
  const split = (value: string) => value.split(",").map((item) => item.trim()).filter(Boolean);
  const topics = split(await prompts.text("Topics (comma-separated, e.g. frontend, security)", base.topics.join(", ")));
  const paths = split(await prompts.text("Repository path prefixes (comma-separated; blank for none)", base.path_prefixes.join(", ")));
  const contexts = split(await prompts.text("Relevant when (comma-separated contexts, e.g. sprint planning)", (base.relevant_when ?? []).join(", ")));
  return validateMapping({ skill_id: skillId, scope, policy, phases, path_prefixes: paths, topics, relevant_when: contexts });
}

/** Persist one confirmed mapping (shared by skill add and skill route). */
export async function saveSkillMapping(root: string, mapping: SkillMapping, deps: Pick<Deps, "out" | "confirm">, alreadyConfirmed = false): Promise<boolean> {
  const previous = readMappings(root);
  const others = previous.filter((item) => item.skill_id !== mapping.skill_id || item.scope !== mapping.scope);
  const existing = previous.find((item) => item.skill_id === mapping.skill_id && item.scope === mapping.scope);
  if (existing && JSON.stringify(existing) === JSON.stringify(mapping)) { deps.out("Routing already in the requested state."); return true; }
  for (const line of describeSkillRouting(mapping)) deps.out(`  ${line}`);
  deps.out(`  UPDATE ${path.relative(root, mappingFile(root))}`);
  if (!alreadyConfirmed && !await deps.confirm(`Save routing for ${mapping.skill_id}?`)) { deps.out("Cancelled. No files were changed."); return false; }
  writeMappings(root, [...others, mapping]);
  deps.out(`Saved routing for ${mapping.skill_id}.`);
  return true;
}

export async function reviewSkillRouting(root: string, entry: InstalledSkill, deps: RouteDeps, prompts: RoutePrompts): Promise<void> {
  const { skill } = entry;
  deps.out(`Skill: ${skill.meta.name} (${skill.meta.id}, ${skill.meta.scope})`);
  if (entry.mapping) { deps.out("Current routing:"); for (const line of describeSkillRouting(entry.mapping)) deps.out(`  ${line}`); }
  else deps.out("Current routing: none confirmed (Needs Review; available on explicit invocation only)");
  const suggestion = suggestSkillRouting(skill);
  deps.out("Recommended routing:");
  const suggested = validateMapping(suggestionToMapping(skill.meta.id, skill.meta.scope, suggestion));
  for (const line of describeSkillRouting(suggested)) deps.out(`  ${line}`);
  for (const note of suggestion.notes) deps.out(`  Note: ${note}`);
  const decision = await prompts.choose<"accept" | "customize" | "manual" | "back">("Routing", [
    { value: "accept", name: "Accept" },
    { value: "customize", name: "Customize" },
    { value: "manual", name: "Manual only" },
    { value: "back", name: "Back" },
  ]);
  if (decision === "back") return;
  const mapping = decision === "accept" ? suggested
    : decision === "manual" ? validateMapping({ skill_id: skill.meta.id, scope: skill.meta.scope, policy: "manual", phases: [], path_prefixes: [], topics: [] })
      : await customizeSkillMapping(prompts, skill.meta.id, skill.meta.scope, entry.mapping ?? suggested);
  await saveSkillMapping(root, mapping, deps);
}

export async function runSkillRouteCommand(cwd: string, deps: RouteDeps, prompts: RoutePrompts): Promise<number> {
  const state = loadRoutingState(cwd);
  if (!deps.isInteractive()) { renderSkillTable(state, deps.out); deps.out("Scripted changes:  poimen skill map set <skill-id> --scope <scope> ..."); return 0; }
  for (;;) {
    renderSkillTable(state, deps.out);
    const skills = installedSkills(state);
    const choice = await prompts.choose<string>("Select a skill", [
      ...skills.map((entry) => ({ value: `${entry.skill.meta.scope}:${entry.skill.meta.id}`, name: `${entry.skill.meta.id} (${entry.skill.meta.scope})${entry.mapping ? "" : " — Needs Review"}` })),
      { value: "back", name: "Back" },
    ]);
    if (choice === "back") return 0;
    const entry = skills.find((item) => `${item.skill.meta.scope}:${item.skill.meta.id}` === choice)!;
    await reviewSkillRouting(state.root, entry, deps, prompts);
  }
}

// ------------------------------------------------------------------ profiles / guardrails / integrations

export async function runProfileRouteCommand(cwd: string, deps: RouteDeps, prompts: RoutePrompts): Promise<number> {
  for (;;) {
    const state = loadRoutingState(cwd);
    renderProfileTable(state, deps.out);
    if (!deps.isInteractive()) { deps.out("Profiles are activated by a human; detection only recommends. Scripted:  poimen profile enable <id>"); return 0; }
    const enabled = new Set<string>(state.project.profiles?.enabled ?? []);
    const choice = await prompts.choose<string>("Select a profile", [
      ...Object.keys(state.ctx.profileCatalog).map((id) => ({ value: id, name: `${id} — ${enabled.has(id) ? "active" : "inactive"}` })),
      { value: "back", name: "Back" },
    ]);
    if (choice === "back") return 0;
    const action = await prompts.choose<"toggle" | "back">("Choose an action", [
      { value: "toggle", name: enabled.has(choice) ? "Deactivate for this project" : "Activate for this project" },
      { value: "back", name: "Back" },
    ]);
    if (action === "toggle") await runProfileStateCommand(cwd, choice, !enabled.has(choice), { dryRun: false, yes: false }, deps);
  }
}

export async function runGuardrailRouteCommand(cwd: string, deps: RouteDeps, prompts: RoutePrompts): Promise<number> {
  const state = loadRoutingState(cwd);
  renderGuardrailTable(state, deps.out);
  if (!deps.isInteractive()) return 0;
  const rows = guardrailRoutingRows(state.ctx, state.project, state.root, state.ns.projectDir);
  for (;;) {
    const choice = await prompts.choose<string>("Select a guardrail group (read-only)", [
      ...rows.map((row) => ({ value: row.id, name: `${row.title} — ${row.scope}` })),
      { value: "back", name: "Back" },
    ]);
    if (choice === "back") return 0;
    const row = rows.find((item) => item.id === choice)!;
    deps.out(`Guardrail: ${row.title}`);
    deps.out(`Scope: ${row.scope}`);
    deps.out(`Applies: ${row.applies}`);
    deps.out(`Status: ${row.status}`);
    for (const id of row.rules) {
      const rule = state.ctx.guardrailCatalog.rules.get(id);
      if (rule) deps.out(`  ${rule.id} ${rule.title} — minimum: ${rule.minimum_enforcement.join(", ")}; recommended: ${rule.recommended_enforcement.join(", ")}`);
    }
    deps.out(`Actual enforcement: ${row.actualEnforcement}`);
    deps.out("Mandatory guardrails cannot be disabled or weakened from routing. Tighten them in project guardrails instead.");
  }
}

export async function runIntegrationRouteCommand(cwd: string, deps: RouteDeps, prompts: RoutePrompts): Promise<number> {
  for (;;) {
    const state = loadRoutingState(cwd);
    renderIntegrationTable(state, deps.out);
    if (!deps.isInteractive()) return 0;
    const rows = integrationRoutingRows(state.ctx, state.project, state.local);
    const choice = await prompts.choose<string>("Select an integration", [
      ...rows.map((row) => ({ value: row.id, name: `${row.id} — ${row.enabled ? row.activation : "disabled"}` })),
      { value: "back", name: "Back" },
    ]);
    if (choice === "back") return 0;
    const row = rows.find((item) => item.id === choice)!;
    const action = await prompts.choose<"toggle" | "back">("Choose an action", [
      { value: "toggle", name: row.enabled ? "Disable (activation: disabled)" : "Enable (activation: on-demand)" },
      { value: "back", name: "Back" },
    ]);
    if (action === "toggle") await runIntegrationStateCommand(cwd, choice, !row.enabled, { dryRun: false, yes: false }, deps);
  }
}

// ------------------------------------------------------------------ resolve

export interface RouteResolveOptions { task?: string; phase?: string; risk?: string; topic?: string[]; path?: string[]; technology?: string[]; skill?: string[]; role?: string[]; agent?: string; failed?: string[]; json?: boolean }

export function buildRoutingContext(state: RoutingState, opts: RouteResolveOptions): RoutingContext {
  const manifest = opts.task ? readManifest(state.root, state.ns, opts.task) : undefined;
  const phase = opts.phase ?? manifest?.currentPhase;
  if (!phase) throw new CliError("Specify --phase (or --task for a task with a current phase).");
  const risk = (opts.risk ?? manifest?.risk) as RiskLevel | undefined;
  if (risk && !["low", "medium", "high", "critical"].includes(risk)) throw new CliError(`Invalid --risk "${risk}". Valid: low, medium, high, critical.`);
  return {
    phase, taskId: opts.task, risk, selectedPhases: manifest?.selectedPhases,
    topics: opts.topic ?? [], paths: opts.path ?? [], technology: opts.technology ?? [],
    explicitSkills: opts.skill ?? [], explicitRoles: opts.role ?? [], agent: opts.agent,
    failures: (opts.failed ?? []).map(parseFailure),
  };
}

/** `--failed <agent>:<model>:<reason>` — an observed objective failure of one route. */
function parseFailure(value: string) {
  const parts = value.split(":");
  if (parts.length < 3 || parts.some((part) => !part.trim())) throw new CliError(`Invalid --failed "${value}". Use <agent>:<model>:<reason>.`);
  const reason = parts.pop()!.trim();
  const agent = parts.shift()!.trim();
  return { agent, model: parts.join(":").trim(), reason };
}

export function resolveForState(state: RoutingState, context: RoutingContext, now: string) {
  const skills = installedSkills(state);
  return resolveRouting(context, {
    ctx: state.ctx, project: state.project, local: state.local,
    mappings: skills.flatMap((entry) => entry.mapping ? [entry.mapping] : []),
    installedSkills: skills.map((entry) => ({ id: entry.skill.meta.id, scope: entry.skill.meta.scope, active: entry.skill.meta.status === "active" })),
    projectGuardrails: fs.existsSync(path.join(state.root, state.ns.projectDir, "guardrails.md")),
    now,
  });
}

export function runRouteResolveCommand(cwd: string, opts: RouteResolveOptions, deps: Pick<Deps, "out" | "now">): number {
  const state = loadRoutingState(cwd);
  const result = resolveForState(state, buildRoutingContext(state, opts), deps.now());
  if (opts.json) { deps.out(JSON.stringify(result, null, 2)); return 0; }
  renderResolvedRouting(result, (id) => agentLabel(state, id), deps.out);
  return 0;
}

async function interactiveResolve(cwd: string, deps: RouteDeps, prompts: RoutePrompts): Promise<void> {
  const state = loadRoutingState(cwd);
  const phase = await prompts.choose("Phase", ROUTABLE_PHASES.map((value) => ({ value, name: value })));
  const risk = await prompts.choose("Risk", (["low", "medium", "high", "critical"] as const).map((value) => ({ value, name: value })));
  const split = (value: string) => value.split(",").map((item) => item.trim()).filter(Boolean);
  const topics = split(await prompts.text("Topics (comma-separated; blank for none)", ""));
  const paths = split(await prompts.text("Affected paths (comma-separated; blank for none)", ""));
  const result = resolveForState(state, { phase, risk, topics, paths }, deps.now());
  renderResolvedRouting(result, (id) => agentLabel(state, id), deps.out);
}

// ------------------------------------------------------------------ umbrella

export function renderRoutingOverview(cwd: string, out: (line: string) => void): void {
  const state = loadRoutingState(cwd);
  out("Routing");
  out("");
  out("Models"); renderCapabilityTable(state, out); out("");
  out("Skills"); renderSkillTable(state, out); out("");
  out("Profiles"); renderProfileTable(state, out); out("");
  out("Guardrails"); renderGuardrailTable(state, out); out("");
  out("Integrations"); renderIntegrationTable(state, out);
}

async function reviewMigration(cwd: string, deps: RouteDeps, prompts: RoutePrompts): Promise<void> {
  let state = loadRoutingState(cwd);
  const routing = effectiveModelRouting(state.project, state.local);
  const migrated = Object.values(routing.capabilities).flat().some((route) => route?.origin === "migrated");
  if (migrated) {
    for (const capability of capabilityProfiles) if (routing.capabilities[capability]?.length) renderCapabilityRoutes(state, capability, routing.capabilities, deps.out);
    deps.out("Confirming saves these routes in priority order. Runtime behavior is unchanged.");
    if (await saveModelRoutes(state, confirmMigratedRoutes(routing.capabilities), "Confirm migrated model routes", deps)) state = loadRoutingState(cwd);
  }
  for (const entry of installedSkills(state).filter((item) => item.skill.meta.status === "active" && !item.mapping)) {
    await reviewSkillRouting(state.root, entry, deps, prompts);
  }
}

export async function runRouteCommand(cwd: string, deps: RouteDeps, prompts: RoutePrompts): Promise<number> {
  const state = loadRoutingState(cwd);
  const migration = routingMigrationSummary(state);
  if (!deps.isInteractive()) {
    if (migration.available) { deps.out("Routing Configuration — migration available"); for (const line of migration.lines) deps.out(`  ${line}`); deps.out(""); }
    renderRoutingOverview(cwd, deps.out);
    deps.out("");
    deps.out("Run poimen route in a terminal to change routing, or poimen route resolve --phase <phase> to explain it.");
    return 0;
  }
  if (migration.available) {
    deps.out("Routing Configuration");
    deps.out("");
    deps.out("Migration available");
    for (const line of migration.lines) deps.out(`  ${line}`);
    const choice = await prompts.choose<"review" | "continue">("Migration", [
      { value: "review", name: "Review migration" },
      { value: "continue", name: "Continue with existing behavior" },
    ]);
    if (choice === "review") await reviewMigration(cwd, deps, prompts);
  }
  for (;;) {
    const area = await prompts.choose<Area>("Routing", [
      { value: "models", name: "Models" },
      { value: "skills", name: "Skills" },
      { value: "profiles", name: "Profiles" },
      { value: "guardrails", name: "Guardrails" },
      { value: "integrations", name: "Integrations" },
      { value: "resolve", name: "View resolved routing" },
      { value: "exit", name: "Exit" },
    ]);
    if (area === "exit") return 0;
    if (area === "models") await runModelRouteCommand(cwd, deps, prompts);
    else if (area === "skills") await runSkillRouteCommand(cwd, deps, prompts);
    else if (area === "profiles") await runProfileRouteCommand(cwd, deps, prompts);
    else if (area === "guardrails") await runGuardrailRouteCommand(cwd, deps, prompts);
    else if (area === "integrations") await runIntegrationRouteCommand(cwd, deps, prompts);
    else await interactiveResolve(cwd, deps, prompts);
  }
}
