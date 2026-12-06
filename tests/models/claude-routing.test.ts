import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { resolveTaskRouting } from "../../src/models/runtime.js";
import { nativeWorkerDefinitionCandidates } from "../../src/adapters/registry.js";
import { cleanup } from "../helpers.js";
import { dirs, fixture } from "./routing-fixture.js";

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
});
