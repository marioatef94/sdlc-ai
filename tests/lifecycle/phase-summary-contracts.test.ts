import { describe, expect, it } from "../test-api.js";
import { loadFramework } from "../../src/config/framework-loader.js";

describe("phase-summary handoffs", () => {
  const ctx = loadFramework();

  it("shows a summary in every phase and asks for input only at a human handoff", () => {
    const contract = ctx.readText("governance/engineer-experience.md");
    expect(contract).toContain("Ask for a choice only when handing control to the engineer");
    expect(contract).toMatch(/At a routine auto-mode boundary,\s+show the summary and continue/);

    const root = ctx.readText("templates/agents-root.md");
    expect(root).toMatch(/Continue at eligible\s+auto-mode boundaries/);
    for (const [workflow, phase] of [
      ["requirements", "requirements"], ["analysis", "analysis"], ["clarification", "clarification"],
      ["plan", "plan"], ["tasks", "tasks"], ["implementation", "implementation"],
      ["testing", "testing"], ["reviewer", "ai_review"],
    ]) {
      const text = ctx.readText(`workflows/${workflow}.md`);
      expect(text).toContain(`poimen task summary --task <task-id> --phase ${phase} --format markdown`);
      expect(text).toContain("Ask for a choice only at a human handoff");
      expect(text).not.toMatch(/show it verbatim, then ask/);
    }
  });
});
