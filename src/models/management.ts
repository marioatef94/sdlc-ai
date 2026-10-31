import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import type { Deps, FrameworkContext, Plan } from "../types/index.js";
import { CliError } from "../types/index.js";
import { loadFramework, loadAdapterDescriptor } from "../config/framework-loader.js";
import { serializeLocalConfig } from "../config/local-config.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath } from "../framework/paths.js";
import { applyPlanWithValidation } from "../materialization/executor.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { validateLocalMembership } from "../validation/semantic-validator.js";
import { renderModelsTable, safeModelDisplay } from "../ui/views/models.js";
import { promptWithNavigation } from "../ui/navigation.js";
import { promptNavigationInstructions } from "../ui/prompt-theme.js";
import { CUSTOM_MODEL, CANCEL_MODEL, type ModelMappingPrompts } from "../ui/model-prompts.js";
import { capabilityProfiles, assertModelIdentifier, composeModelMappings, removeLocalModelMapping, type CapabilityProfile } from "./configuration.js";
import { discoverModelsForAdapter, includeConfiguredModels, type ModelDiscoveryReport } from "./discovery.js";
import { containsCredentialMaterial } from "./metadata.js";
import { withProjectIntegrationCatalog } from "../integrations/project-catalog.js";

export async function runModelMappingSession(cwd: string, opts: { dryRun: boolean; yes: boolean }, deps: Deps, ctxOverride: FrameworkContext | undefined, prompts: ModelMappingPrompts): Promise<number> {
  if (!deps.isInteractive()) { deps.out("Model mapping management requires an interactive terminal."); return 1; }
  const root = path.resolve(cwd);
  const discovery = discoverNamespace(root);
  if (discovery.status !== "configured") { deps.out("Poimen is not configured here."); return 1; }
  const ns = discovery.ns;
  const ctx = withProjectIntegrationCatalog(ctxOverride ?? loadFramework(), root, ns);
  const projectRel = projectPath(ns, "project.yaml");
  const localRel = localPath(ns, "config.yaml");
  const project = parseYaml(fs.readFileSync(path.join(root, projectRel), "utf8"));
  let local = parseYaml(fs.readFileSync(path.join(root, localRel), "utf8"));
  const agents = Object.entries<any>(project.ai_agents ?? {}).filter(([id, state]) => state?.enabled && ctx.adapterCatalog[id]?.release_support === "beta").map(([id]) => id);
  deps.out("Poimen configuration — model mappings");
  deps.out(promptNavigationInstructions());
  renderModelsTable(ctx, project, local, deps.out);
  if (!agents.length) { deps.out("No supported AI coding agent is enabled. Configure an agent before setting mappings."); return 1; }
  const validator = new SchemaValidator(ctx);
  let saved = 0;
  let agent: string | undefined;
  let capability: CapabilityProfile = capabilityProfiles[0];
  let stage: "agent" | "capability" | "action" | "model" | "verify" | "continue" = "agent";
  let report: ModelDiscoveryReport | undefined;
  const ask = <T>(fn: () => Promise<T>) => promptWithNavigation(fn, { allowBack: true, interactiveKeypress: prompts.navigation === true });
  const cancel = () => { deps.out(saved ? "Model configuration cancelled. Previously saved mappings were retained; no pending changes were written." : "Model configuration cancelled. No files were changed."); return 1; };
  async function save(next: any): Promise<boolean | "back" | "cancel"> {
    validator.assertValid("local-config.schema.json", next, "Model configuration");
    validateLocalMembership(ctx, next);
    if (!opts.yes && !opts.dryRun) {
      const confirmation = await ask(() => deps.confirm("Save this machine-local mapping change? [Y/n]"));
      if (confirmation.type === "cancel") return "cancel";
      if (confirmation.type === "back") return "back";
      if (!confirmation.value) return false;
    }
    const plan: Plan = { entries: [{ path: localRel, action: "UPDATE", owner: "core", reason: "machine-local model mapping", desiredContent: serializeLocalConfig(next) }] };
    if (opts.dryRun) deps.out("Dry run: no files were changed.");
    else {
      applyPlanWithValidation({ root }, plan, () => { const persisted = parseYaml(fs.readFileSync(path.join(root, localRel), "utf8")); validator.assertValid("local-config.schema.json", persisted, "Saved model configuration"); validateLocalMembership(ctx, persisted); });
      saved += 1;
    }
    local = next;
    renderModelsTable(ctx, project, local, deps.out);
    return true;
  }
  async function mapping(model: string, verified: boolean, preserveEvidence = false) {
    const base: Plan = { entries: [
      { path: projectRel, action: "NO_CHANGE", owner: "core", reason: "tracked policy" },
      { path: localRel, action: "NO_CHANGE", owner: "core", reason: "local models", desiredContent: serializeLocalConfig(local) },
    ] };
    const next = composeModelMappings({ root }, ns, base, [{ agent: agent!, capability, model, verified }], deps.now()).local;
    if (preserveEvidence && local.agents?.[agent!]?.model_mapping_verification?.[capability]) {
      next.agents[agent!].model_mapping_verification[capability] = structuredClone(local.agents[agent!].model_mapping_verification[capability]);
    }
    return save(next);
  }
  while (true) {
    if (stage === "agent") {
      const answer = await ask(() => prompts.agent(agents, agent));
      if (answer.type !== "submit") return cancel();
      if (answer.value === "__back__") { deps.out("Already at the first configuration step."); continue; }
      if (!agents.includes(answer.value)) throw new CliError("Choose an enabled coding agent.");
      agent = answer.value; report = undefined; stage = "capability";
    } else if (stage === "capability") {
      const answer = await ask(() => prompts.capability(capabilityProfiles, capability));
      if (answer.type === "cancel") return cancel();
      if (answer.type === "back" || answer.value === "__back__") { stage = "agent"; continue; }
      if (!capabilityProfiles.includes(answer.value)) throw new CliError("Choose a supported capability.");
      capability = answer.value;
      stage = local.agents?.[agent!]?.model_mapping?.[capability] && prompts.existing ? "action" : "model";
    } else if (stage === "action") {
      const answer = await ask(() => prompts.existing!(safeModelDisplay(local.agents[agent!].model_mapping[capability])));
      if (answer.type === "cancel") return cancel();
      if (answer.type === "back" || answer.value === "back") { stage = "capability"; continue; }
      if (answer.value === "remove") {
        const next = structuredClone(local);
        removeLocalModelMapping(next, agent!, capability);
        const outcome = await save(next);
        if (outcome === "cancel") return cancel();
        stage = outcome === true ? "continue" : "action";
      } else stage = answer.value === "verify" ? "verify" : "model";
    } else if (stage === "verify") {
      deps.out("Verification records your attestation of local execution, not an automatic account or inference probe.");
      const answer = await ask(() => prompts.verified(false));
      if (answer.type === "cancel") return cancel();
      if (answer.type === "back") { stage = "action"; continue; }
      const outcome = await mapping(local.agents[agent!].model_mapping[capability], answer.value);
      if (outcome === "cancel") return cancel();
      stage = outcome === true ? "continue" : "action";
    } else if (stage === "model") {
      if (!report) {
        deps.out("Discovering the selected agent's model catalog…");
        try { report = await (deps.discoverModels ?? discoverModelsForAdapter)(loadAdapterDescriptor(ctx, agent!), local.agents?.[agent!] ?? {}, root); }
        catch { report = { status: "discovery-failed", candidates: [], reason: "Native model discovery could not be completed." }; }
      }
      if (report.status === "cancelled") { deps.out("Model discovery was interrupted. Returning to capability selection."); report = undefined; stage = "capability"; continue; }
      if (!report.candidates.length) deps.out("Available models could not be discovered automatically.");
      deps.out(containsCredentialMaterial(report.reason) ? "Native discovery did not establish execution access." : report.reason);
      const candidates = includeConfiguredModels(report, local.agents?.[agent!]);
      const current = local.agents?.[agent!]?.model_mapping?.[capability];
      let model: string;
      if (prompts.chooseModel) {
        const answer = await ask(() => prompts.chooseModel!(candidates, current));
        if (answer.type === "cancel") return cancel();
        if (answer.type === "back" || answer.value === "__back__") { stage = "capability"; continue; }
        if (answer.value === CANCEL_MODEL) return cancel();
        if (answer.value !== CUSTOM_MODEL && !candidates.some(candidate => candidate.id === answer.value)) { deps.out("Select a listed model or Custom."); continue; }
        model = answer.value;
      } else model = CUSTOM_MODEL;
      if (model === CUSTOM_MODEL) {
        const answer = await ask(() => prompts.model(undefined));
        if (answer.type === "cancel") return cancel();
        if (answer.type === "back") { stage = "capability"; continue; }
        model = answer.value.trim();
      }
      if (!model) { deps.out("Model ID cannot be blank."); continue; }
      try { assertModelIdentifier(model); } catch { deps.out("Enter a valid non-secret model ID without whitespace."); continue; }
      const verification = local.agents?.[agent!]?.model_mapping_verification?.[capability];
      const verified = model === current && verification?.status === "passed" && Boolean(verification.verified_at);
      const outcome = await mapping(model, verified, model === current);
      if (outcome === "cancel") return cancel();
      if (outcome === true) { deps.out(`${opts.dryRun ? "Preview" : "Saved"}: ${capability} → ${model}${verified ? " (verified, attested)" : " (execution unverified)"}`); stage = "continue"; }
      else stage = "capability";
    } else {
      const answer = await ask(() => prompts.addAnother(false));
      if (answer.type === "cancel") return cancel();
      if (answer.type === "back" || answer.value) { stage = "capability"; continue; }
      if (agents.length > 1 && prompts.switchAgent) {
        const next = await ask(() => prompts.switchAgent!());
        if (next.type === "cancel") return cancel();
        if (next.type === "back") { stage = "capability"; continue; }
        if (next.value) { stage = "agent"; continue; }
      }
      return 0;
    }
  }
}
