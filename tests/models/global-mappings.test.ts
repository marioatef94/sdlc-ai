import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { readGlobalModels, writeGlobalModels, effectiveModelConfig, globalModelFile } from "../../src/models/global-mappings.js";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });
function home() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-global-models-"));
  roots.push(root);
  return { POIMEN_HOME: root } as NodeJS.ProcessEnv;
}
function defaults() {
  return { schema_version: 1 as const, agents: {
    codex: {
      model_mapping: { "balanced-engineering": "global-sonnet-equivalent", "deep-reasoning": "global-deep" },
      model_mapping_verification: {
        "balanced-engineering": { status: "passed" as const, verified_at: "2026-10-20T00:00:00Z" },
        "deep-reasoning": { status: "passed" as const, verified_at: "2026-10-20T00:00:00Z" },
      },
    },
  } };
}
describe("global model routing defaults", () => {
  it("persists machine-local defaults without touching project folders", () => {
    const env = home();
    expect(readGlobalModels(env).agents).toEqual({});
    writeGlobalModels(defaults(), env);
    expect(readGlobalModels(env)).toEqual(defaults());
    expect(globalModelFile(env)).toContain("model-mappings.yaml");
  });
  it("inherits global models for existing/future configured agents without overriding project choices", () => {
    const local = { agents: {
      codex: { installed: true, available: true, model_mapping: { "balanced-engineering": "project-model" },
        model_mapping_verification: { "balanced-engineering": { status: "pending", verified_at: null } } },
      "claude-code": { installed: true, available: true, model_mapping: {}, model_mapping_verification: {} },
    } };
    const combined = effectiveModelConfig(local, defaults());
    expect(combined.agents.codex.model_mapping["balanced-engineering"]).toBe("project-model");
    expect(combined.agents.codex.model_mapping_verification["balanced-engineering"].status).toBe("pending");
    expect(combined.agents.codex.model_mapping["deep-reasoning"]).toBe("global-deep");
    expect(Object.hasOwn(local.agents.codex.model_mapping, "deep-reasoning")).toBe(false);
    expect(combined.agents["claude-code"].model_mapping).toEqual({});
  });
  it("never enables an agent not installed/configured in a project", () => {
    const combined = effectiveModelConfig({ agents: {} }, defaults());
    expect(combined.agents.codex).toBeUndefined();
  });
  it("refuses symlink replacement of global configuration", () => {
    const env = home();
    const target = path.join(env.POIMEN_HOME!, "target.yaml");
    fs.writeFileSync(target, "hello");
    try { fs.symlinkSync(target, globalModelFile(env)); }
    catch { return; } // symlink privileges are not universal on Windows
    expect(() => readGlobalModels(env)).toThrow();
    expect(() => writeGlobalModels(defaults(), env)).toThrow();
  });
});
