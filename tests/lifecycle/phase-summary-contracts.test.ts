import { describe, expect, it } from "../test-api.js";
import { loadFramework } from "../../src/config/framework-loader.js";

describe("phase-summary handoffs", () => {
  const ctx = loadFramework();

  it("shows a summary in every phase and asks for input only at a human handoff", () => {
    const contract = ctx.readText("governance/engineer-experience.md");
    expect(contract).toContain("into the next visible assistant message before another tool call");
    expect(contract).toContain("Obey the final `NEXT` line.");
    expect(contract).toMatch(/At a human handoff, offer the applicable\s+\*\*What next\*\* options using the agent's structured choice UI/);

    const root = ctx.readText("templates/agents-root.md");
    expect(root).toContain("poimen context phase-end --task <task-id> --phase <phase> --status <manifest-phase-status>");
    expect(root).toContain("paste the Markdown phase summary verbatim into visible assistant");
    expect(root).toContain("Obey the final `NEXT` line.");
    expect(root).toMatch(/Continue in the same task on\s+`NEXT \(auto\)`/);
    for (const [workflow, phase] of [
      ["requirements", "requirements"], ["analysis", "analysis"], ["clarification", "clarification"],
      ["plan", "plan"], ["tasks", "tasks"], ["implementation", "implementation"],
      ["testing", "testing"], ["reviewer", "review"],
    ]) {
      const text = ctx.readText(`workflows/${workflow}.md`);
      expect(text).toContain(`poimen context phase-end --task <task-id> --phase ${phase} --status <manifest-phase-status>`);
      expect(text.indexOf("## End of phase (required)")).toBeLessThan(text.indexOf("## Preconditions"));
      expect(text).toMatch(/On `NEXT \(auto\)`,\s+load and execute the next phase contract in this same active task/);
      expect(text).toMatch(/Use structured\s+choices when the directive calls for an engineer decision/);
      expect(text).not.toContain("Show the complete output verbatim");
    }
  });
});
