import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { resolveTaskRouting } from "../../src/models/runtime.js";
import { nativeWorkerDefinitionCandidates } from "../../src/adapters/registry.js";
import { cleanup } from "../helpers.js";
import { dirs, fixture, localRel, read } from "./routing-fixture.js";

afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

describe("Claude Code routing on a materialized repository", () => {
  it("resolves the worker definition setup actually wrote and returns a ready dispatch", async () => {
    const { root } = await fixture("auto", true, "claude-code");
    assert.ok(fs.existsSync(path.join(root, ".claude/agents/core/lifecycle-phase-executor.md")), "setup writes Claude workers under .claude/agents/core");
    const result = resolveTaskRouting(root, "ROUTE-1", "implementation", undefined, "claude-code") as any;
    assert.equal(result.status, "configured", JSON.stringify(result.diagnostics));
    assert.equal(result.native_dispatch.status, "ready");
    assert.equal(result.native_dispatch.tool, "Agent");
  });
  it("blocks a configured full model ID instead of reporting it ready for the alias-only parameter (P-04)", async () => {
    const { root, write } = await fixture("auto", true, "claude-code");
    const local = read(root, localRel);
    for (const capability of Object.keys(local.agents["claude-code"].model_mapping)) local.agents["claude-code"].model_mapping[capability] = "claude-haiku-4-5";
    write(localRel, local);
    const result = resolveTaskRouting(root, "ROUTE-1", "implementation", undefined, "claude-code") as any;
    assert.equal(result.native_dispatch.status, "blocked");
    assert.equal("parameters" in result.native_dispatch, false);
    assert.match(result.native_dispatch.recovery, /sonnet, opus, haiku, fable/);
  });
  it("every Claude worker definition written by setup is found through the registry", async () => {
    const { root } = await fixture("auto", true, "claude-code");
    const written = ["core", "integrations"].flatMap((dir) => {
      const full = path.join(root, ".claude/agents", dir);
      return fs.existsSync(full) ? fs.readdirSync(full).filter((file) => file.endsWith(".md")).map((file) => file.slice(0, -3)) : [];
    });
    assert.ok(written.length > 0);
    for (const worker of written) {
      assert.ok(nativeWorkerDefinitionCandidates("claude-code", worker).some((candidate) => fs.existsSync(path.join(root, candidate))), worker);
    }
  });
  it("blocks dispatch only when the model is actually forced (MODEL only, FORCE only, both)", async () => {
    const { root } = await fixture("auto", true, "claude-code");
    const saved = { m: process.env.CLAUDE_CODE_SUBAGENT_MODEL, f: process.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE };
    const status = (model?: string, force?: string) => {
      for (const [key, value] of [["CLAUDE_CODE_SUBAGENT_MODEL", model], ["CLAUDE_CODE_SUBAGENT_MODEL_FORCE", force]] as const) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
      return (resolveTaskRouting(root, "ROUTE-1", "implementation", undefined, "claude-code") as any).status;
    };
    try {
      assert.equal(status("sonnet"), "configured");
      assert.equal(status(undefined, "1"), "blocked");
      assert.equal(status("sonnet", "0"), "configured");
      assert.equal(status(undefined, undefined), "configured");
      assert.equal(status("sonnet", "1"), "blocked");
    } finally {
      for (const [key, value] of [["CLAUDE_CODE_SUBAGENT_MODEL", saved.m], ["CLAUDE_CODE_SUBAGENT_MODEL_FORCE", saved.f]] as const) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });
});
