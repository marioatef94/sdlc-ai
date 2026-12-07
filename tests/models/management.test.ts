import { afterEach, describe, expect, it } from "../test-api.js";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { parse as parseYaml, stringify as yaml } from "yaml";
import { cleanup, makeDeps, makeRepo, snapshot, snapshotsEqual } from "../helpers.js";
import { runConfigCommand, runFocusedModelManagement } from "../../src/commands/config-command.js";
import { runModelListCommand, runModelSetCommand } from "../../src/commands/resource-commands.js";
import { CUSTOM_MODEL, CANCEL_MODEL, type ModelMappingPrompts } from "../../src/ui/model-prompts.js";
import { requestBack } from "../../src/ui/navigation.js";
import { normalizeModelCandidates } from "../../src/models/discovery.js";
import { serializeLocalConfig } from "../../src/config/local-config.js";
import { capabilityProfiles } from "../../src/models/configuration.js";
import { readGlobalModels, effectiveModelConfig } from "../../src/models/global-mappings.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });
async function configured() { const root = makeRepo(); dirs.push(root); await runConfigCommand(root, { agent: ["codex", "claude-code"], yes: true, dryRun: false }, makeDeps().deps); return root; }
const localFile = (root: string) => path.join(root, ".poimen-local/config.yaml");
const read = (root: string): any => parseYaml(fs.readFileSync(localFile(root), "utf8"));
const cancelPrompt = (): never => { const error = new Error("mock Ctrl+C"); error.name = "ExitPromptError"; throw error; };
function prompts(overrides: Partial<ModelMappingPrompts> = {}): ModelMappingPrompts { return {
  agent: async () => "codex", capability: async () => "deep-reasoning", model: async () => "manual-model", verified: async () => false,
  addAnother: async () => false, chooseModel: async () => "mock-a", existing: async () => "change", switchAgent: async () => false, ...overrides,
}; }
function deps(overrides: Parameters<typeof makeDeps>[0] = {}) { return makeDeps({ discoverModels: async () => ({ status: "completed", candidates: normalizeModelCandidates([{ model: "mock-a" }, { model: "mock-b" }]), reason: "Mocked catalog; execution unverified." }), ...overrides }); }
const opts = { yes: true, dryRun: false };
describe("guided model management (mocked discovery)", () => {
  it("sets one global default for all configured projects and retains project overrides", async () => {
    const previousHome = process.env.POIMEN_HOME;
    const testHome = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-model-wizard-"));
    process.env.POIMEN_HOME = testHome;
    try {
      const first = await configured();
      const second = await configured();
      const firstBefore = fs.readFileSync(localFile(first), "utf8");
      const wizard = prompts({ scope: async () => "global" });
      expect(await runFocusedModelManagement(first, opts, deps().deps, undefined, wizard)).toBe(0);
      expect(fs.readFileSync(localFile(first), "utf8")).toBe(firstBefore);
      expect(readGlobalModels().agents.codex?.model_mapping["deep-reasoning"]).toBe("mock-a");
      const inherited = effectiveModelConfig(read(second), readGlobalModels());
      expect(inherited.agents.codex.model_mapping["deep-reasoning"]).toBe("mock-a");
      await runModelSetCommand(second, "codex", "deep-reasoning", "project-overrides-global", opts, makeDeps().deps);
      const overridden = effectiveModelConfig(read(second), readGlobalModels());
      expect(overridden.agents.codex.model_mapping["deep-reasoning"]).toBe("project-overrides-global");
      expect(overridden.agents.codex.model_mapping_verification["deep-reasoning"].status).toBe("pending");
    } finally {
      if (previousHome === undefined) delete process.env.POIMEN_HOME;
      else process.env.POIMEN_HOME = previousHome;
      fs.rmSync(testHome, { recursive: true, force: true });
    }
  });

  it("preserves project custom provider bindings through save, verify and remove", async () => {
    const root = await configured(); const file = path.join(root, ".poimen-project/integrations/catalog.yaml");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, yaml({ providers: { "source-control": [{ id: "gitea", supported_transports: ["mcp"], supported_bindings: { codex: ["mcp"] } }] } }));
    const local = read(root);
    local.integrations ??= {};
    local.integrations["source-control"] = { bindings: { codex: { provider: "gitea", transport: "mcp", connection_reference: null, connected: false, authenticated: false, available: false, verification_status: "pending", verification_source: "none", verification_evidence: null, verified_at: null } } };
    fs.writeFileSync(localFile(root), serializeLocalConfig(local));
    for (const action of ["change", "verify", "remove"] as const) {
      expect(await runFocusedModelManagement(root, opts, deps().deps, undefined, prompts({ existing: async () => action, verified: async () => true }))).toBe(0);
      expect(read(root).integrations["source-control"]).toEqual(local.integrations["source-control"]);
    }
    expect(read(root).agents.codex.model_mapping["deep-reasoning"]).toBeUndefined();
  });
  it("selects a discovered model, persists only locally and shares list representation", async () => {
    const root = await configured(); const project = fs.readFileSync(path.join(root, ".poimen-project/project.yaml"), "utf8"); const d = deps();
    expect(await runFocusedModelManagement(root, opts, d.deps, undefined, prompts())).toBe(0);
    expect(read(root).agents.codex.model_mapping["deep-reasoning"]).toBe("mock-a"); expect(read(root).agents.codex.model_mapping_verification["deep-reasoning"].status).toBe("pending");
    expect(fs.readFileSync(path.join(root, ".poimen-project/project.yaml"), "utf8")).toBe(project);
    const list = makeDeps(); runModelListCommand(root, list.deps); expect(list.output.join("\n")).toContain("mock-a"); expect(list.output.join("\n")).toContain("Pending (unverified)");
    for (const profile of capabilityProfiles) expect(list.output.join("\n")).toContain(profile);
  });
  it("offers manual fallback for unavailable discovery and stores it as unverified", async () => {
    const root = await configured(); const d = deps({ discoverModels: async () => ({ status: "unavailable", candidates: [], reason: "Agent unavailable (mock)." }) });
    expect(await runFocusedModelManagement(root, opts, d.deps, undefined, prompts({ chooseModel: async () => CUSTOM_MODEL }))).toBe(0);
    expect(d.output.join("\n")).toContain("could not be discovered"); expect(read(root).agents.codex.model_mapping_verification["deep-reasoning"]).toMatchObject({ status: "pending", verified_at: null });
  });
  it("supports explicit custom input even when discovery succeeded", async () => {
    const root = await configured(); await runFocusedModelManagement(root, opts, deps().deps, undefined, prompts({ chooseModel: async () => CUSTOM_MODEL, model: async () => "  provider/custom-model  " }));
    expect(read(root).agents.codex.model_mapping["deep-reasoning"]).toBe("provider/custom-model");
  });
  it("handles empty discovery and cancellation with no writes", async () => {
    const root = await configured(); const before = snapshot(root); const d = deps({ discoverModels: async () => ({ status: "completed", candidates: [], reason: "Empty mock catalog." }) });
    expect(await runFocusedModelManagement(root, opts, d.deps, undefined, prompts({ chooseModel: async () => CANCEL_MODEL }))).toBe(1); expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });
  it("validates blank and invalid manual input before any save", async () => {
    const root = await configured(); const values = [" ", "bad id", " valid-model "]; const d = deps();
    await runFocusedModelManagement(root, opts, d.deps, undefined, prompts({ chooseModel: async () => CUSTOM_MODEL, model: async () => values.shift()! }));
    expect(d.output.join("\n")).toContain("cannot be blank"); expect(d.output.join("\n")).toContain("non-secret"); expect(read(root).agents.codex.model_mapping["deep-reasoning"]).toBe("valid-model");
  });
  it("preserves an existing mapping and its bytes when the user backs out", async () => {
    const root = await configured(); await runModelSetCommand(root, "codex", "deep-reasoning", "previous-model", opts, makeDeps().deps); const before = snapshot(root); let capabilityCalls = 0;
    expect(await runFocusedModelManagement(root, opts, deps().deps, undefined, prompts({ existing: async () => "back", capability: async () => { if (capabilityCalls++) return cancelPrompt(); return "deep-reasoning"; } }))).toBe(1);
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });
  it("changes an existing mapping and resets previous verification", async () => {
    const root = await configured(); await runModelSetCommand(root, "codex", "deep-reasoning", "previous-model", opts, makeDeps().deps); const local = read(root); local.agents.codex.model_mapping_verification["deep-reasoning"] = { status: "passed", verified_at: "2026-10-04T09:00:00Z" }; fs.writeFileSync(localFile(root), serializeLocalConfig(local));
    await runFocusedModelManagement(root, opts, deps().deps, undefined, prompts()); expect(read(root).agents.codex.model_mapping["deep-reasoning"]).toBe("mock-a"); expect(read(root).agents.codex.model_mapping_verification["deep-reasoning"].status).toBe("pending");
  });
  it("preserves exact-ID attestation when selecting the same configured model", async () => {
    const root = await configured(); await runModelSetCommand(root, "codex", "deep-reasoning", "previous-model", opts, makeDeps().deps); const local = read(root); local.agents.codex.model_mapping_verification["deep-reasoning"] = { status: "passed", verified_at: "2026-10-04T09:00:00Z" }; fs.writeFileSync(localFile(root), serializeLocalConfig(local));
    await runFocusedModelManagement(root, opts, deps().deps, undefined, prompts({ chooseModel: async candidates => { expect(candidates.some(x => x.id === "previous-model" && x.source === "configured")).toBe(true); return "previous-model"; } }));
    expect(read(root).agents.codex.model_mapping_verification["deep-reasoning"]).toEqual(local.agents.codex.model_mapping_verification["deep-reasoning"]);
  });
  it("records verification only through explicit user attestation", async () => {
    const root = await configured(); await runModelSetCommand(root, "codex", "deep-reasoning", "previous-model", opts, makeDeps().deps);
    await runFocusedModelManagement(root, opts, deps().deps, undefined, prompts({ existing: async () => "verify", verified: async () => true }));
    expect(read(root).agents.codex.model_mapping_verification["deep-reasoning"]).toMatchObject({ status: "passed", verified_at: "2026-07-09T12:00:00Z" });
  });
  it("removes an existing mapping and its evidence together", async () => {
    const root = await configured(); await runModelSetCommand(root, "codex", "deep-reasoning", "previous-model", opts, makeDeps().deps);
    await runFocusedModelManagement(root, opts, deps().deps, undefined, prompts({ existing: async () => "remove" })); expect(read(root).agents.codex.model_mapping["deep-reasoning"]).toBeUndefined(); expect(read(root).agents.codex.model_mapping_verification["deep-reasoning"]).toBeUndefined();
  });
  it("configures several capabilities for the same agent in one session", async () => {
    const root = await configured(); const capabilities = ["deep-reasoning", "balanced-engineering"] as const; let calls = 0; let another = 0;
    await runFocusedModelManagement(root, opts, deps().deps, undefined, prompts({ capability: async () => capabilities[calls++]!, addAnother: async () => another++ === 0 }));
    expect(read(root).agents.codex.model_mapping).toMatchObject({ "deep-reasoning": "mock-a", "balanced-engineering": "mock-a" });
  });
  it("switches coding agents within the same session", async () => {
    const root = await configured(); let agent = 0; let switches = 0;
    await runFocusedModelManagement(root, opts, deps().deps, undefined, prompts({ agent: async () => agent++ ? "claude-code" : "codex", switchAgent: async () => switches++ === 0 }));
    expect(read(root).agents.codex.model_mapping["deep-reasoning"]).toBe("mock-a"); expect(read(root).agents["claude-code"].model_mapping["deep-reasoning"]).toBe("mock-a");
  });
  it("backs from model to capability and from capability to agent", async () => {
    const root = await configured(); let caps = 0; let models = 0; let agents = 0;
    await runFocusedModelManagement(root, opts, deps().deps, undefined, prompts({ agent: async () => { agents++; return "codex"; }, capability: async () => { if (++caps === 2) return requestBack(); return "deep-reasoning"; }, chooseModel: async () => models++ ? "mock-a" : requestBack() }));
    expect(agents).toBe(2); expect(read(root).agents.codex.model_mapping["deep-reasoning"]).toBe("mock-a");
  });
  it("Escape at agent selection exits with zero writes", async () => {
    const root = await configured(); const before = snapshot(root); expect(await runFocusedModelManagement(root, opts, deps().deps, undefined, prompts({ agent: async () => requestBack() }))).toBe(1); expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });
  it("Ctrl+C cancels an unsaved choice without partial configuration", async () => {
    const root = await configured(); const before = snapshot(root); expect(await runFocusedModelManagement(root, opts, deps().deps, undefined, prompts({ chooseModel: async () => cancelPrompt() }))).toBe(1); expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });
  it("preserves prior saves when Ctrl+C cancels the next capability", async () => {
    const root = await configured(); let caps = 0; const d = deps();
    expect(await runFocusedModelManagement(root, opts, d.deps, undefined, prompts({ addAnother: async () => true, capability: async () => caps++ ? cancelPrompt() : "deep-reasoning" }))).toBe(1);
    expect(read(root).agents.codex.model_mapping).toEqual({ "deep-reasoning": "mock-a" }); expect(d.output.join("\n")).toContain("Previously saved mappings were retained");
  });
  it("cancellation at save confirmation writes nothing", async () => {
    const root = await configured(); const before = snapshot(root); const d = deps({ confirm: async () => cancelPrompt() });
    expect(await runFocusedModelManagement(root, { yes: false, dryRun: false }, d.deps, undefined, prompts())).toBe(1); expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });
  it("dry-run can preview several mappings without writing any", async () => {
    const root = await configured(); const before = snapshot(root); let caps = 0; let another = 0;
    await runFocusedModelManagement(root, { yes: true, dryRun: true }, deps().deps, undefined, prompts({ capability: async () => caps++ ? "balanced-engineering" : "deep-reasoning", addAnother: async () => another++ === 0 }));
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });
  it("roundtrips local serialization while preserving unrelated local readiness", async () => {
    const root = await configured(); const before = read(root); await runFocusedModelManagement(root, opts, deps().deps, undefined, prompts()); const after = read(root);
    expect(parseYaml(serializeLocalConfig(after))).toEqual(after); expect(after.runtime).toEqual(before.runtime); expect(after.agents.codex.installed).toBe(before.agents.codex.installed);
  });
  it("reports no enabled agent before prompting or writing", async () => {
    const root = await configured(); const p = path.join(root, ".poimen-project/project.yaml"); const project = parseYaml(fs.readFileSync(p, "utf8")); project.ai_agents = {}; fs.writeFileSync(p, JSON.stringify(project)); const before = snapshot(root); const d = deps();
    expect(await runFocusedModelManagement(root, opts, d.deps, undefined, prompts({ agent: async () => { throw Error("must not prompt"); } }))).toBe(1); expect(snapshotsEqual(before, snapshot(root))).toBe(true); expect(d.output.join("\n")).toContain("No supported");
  });
});

describe("Claude mappings native dispatch cannot take (R-07)", () => {
  it("warns when set and when listed, and stays quiet for aliases and other agents", async () => {
    const root = await configured();
    const warned = async (agent: string, model: string) => {
      const run = makeDeps();
      await runModelSetCommand(root, agent, "deep-reasoning", model, opts, run.deps);
      return run.output.join("\n").includes("cannot be used for native dispatch");
    };
    expect(await warned("claude-code", "claude-opus-5-5")).toBe(true);
    const list = makeDeps(); runModelListCommand(root, list.deps);
    expect(list.output.join("\n")).toContain('model "claude-opus-5-5" cannot be used for native dispatch');
    expect(await warned("claude-code", "default")).toBe(true);
    expect(await warned("claude-code", "opus")).toBe(false);
    expect(await warned("codex", "provider/model-x")).toBe(false);
  });
});
