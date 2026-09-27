import { describe, expect, it } from "../test-api.js";
import { loadFramework } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { renderClaudeSkill } from "../../src/rendering/claude-workflow-renderer.js";
import { renderPortableSkill } from "../../src/rendering/portable-skill-renderer.js";
import { renderGeminiCommand } from "../../src/rendering/gemini-command-renderer.js";

describe("custom lifecycle native entry points", () => {
  it("renders the shared selector contract for Claude, Codex, and Gemini", () => {
    const ctx = loadFramework();
    const ns = buildNamespaceContext("poimen");
    const source = ".poimen/workflows/requirements.md";
    const claude = renderClaudeSkill(ctx, ns, source);
    const codex = renderPortableSkill(ctx, ns, source);
    const gemini = renderGeminiCommand(ctx, ns, source);
    for (const native of [claude, codex]) {
      expect(native).toContain("--phase custom");
      expect(native).toContain("workflow_selection");
      expect(native).toContain("Confirm");
    }
    expect(claude).toContain("/poimen-requirements");
    expect(codex).toContain("$poimen-requirements");
    expect(gemini).toContain("poimen-requirements");
    expect(gemini).toContain("--phase custom");
    expect(gemini).toContain("Load .agents/skills/poimen-requirements/SKILL.md");
  });
});
