import { describe, expect, it } from "../test-api.js";
import type { Plan, PlanEntry } from "../../src/types/index.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { previewTotals, renderPreviewWithDisclosure } from "../../src/ui/views/preview.js";

const ns = buildNamespaceContext("poimen");

function entry(path: string, action: PlanEntry["action"], owner = "core"): PlanEntry {
  return { path, action, owner, reason: "test" };
}

function bigPlan(): Plan {
  const entries: PlanEntry[] = [];
  for (let i = 0; i < 40; i++) entries.push(entry(`.poimen/workflows/w${i}.md`, "CREATE"));
  for (let i = 0; i < 6; i++) entries.push(entry(`.poimen-project/k${i}.yaml`, "CREATE"));
  entries.push(entry(".poimen-local/config.yaml", "CREATE"));
  entries.push(entry(".claude/skills/poimen-workspace-knowledge/SKILL.md", "CREATE", "claude-code"));
  entries.push(entry("AGENTS.md", "CREATE"));
  return { entries };
}

async function render(plan: Plan, options: { forceDetail: boolean; interactive: boolean }, confirmAnswer = false) {
  const lines: string[] = [];
  let confirmed = 0;
  await renderPreviewWithDisclosure(plan, ns, {
    out: (line) => lines.push(line),
    confirm: async () => { confirmed += 1; return confirmAnswer; },
  }, options);
  return { text: lines.join("\n"), confirmed };
}

describe("grouped mutation preview", () => {
  it("groups large plans by state boundary with sentence totals", async () => {
    const { text } = await render(bigPlan(), { forceDetail: false, interactive: true });
    expect(text).toContain("Tracked framework contracts");
    expect(text).toContain("Tracked project state");
    expect(text).toContain("Local bindings");
    expect(text).toContain("Agent materializations");
    expect(text).toContain("Managed root files");
    expect(text).toContain("49 files to create, 0 to update.");
    expect(text).not.toContain("SKILL.md");
  });

  it("prints file-level detail when the user asks for it", async () => {
    const { text, confirmed } = await render(bigPlan(), { forceDetail: false, interactive: true }, true);
    expect(confirmed).toBe(1);
    expect(text).toContain("Detailed file preview");
    expect(text).toContain(".claude/skills/poimen-workspace-knowledge/SKILL.md");
  });

  it("always prints detail when forced (dry-run, --yes, non-interactive)", async () => {
    const { text, confirmed } = await render(bigPlan(), { forceDetail: true, interactive: false });
    expect(confirmed).toBe(0);
    expect(text).toContain(".claude/skills/poimen-workspace-knowledge/SKILL.md");
  });

  it("never dumps the unchanged ledger for a no-op plan", async () => {
    const entries = Array.from({ length: 30 }, (_, i) => entry(`.poimen/w${i}.md`, "NO_CHANGE"));
    const { text, confirmed } = await render({ entries }, { forceDetail: true, interactive: false });
    expect(confirmed).toBe(0);
    expect(text).toBe("0 files to create, 0 to update.");
    expect(text).not.toContain("UNCHANGED");
  });

  it("always lists blocked entries, even in the grouped view", async () => {
    const plan = bigPlan();
    plan.entries.push(entry(".claude/settings.json", "CONFLICT", "claude-code"));
    const { text } = await render(plan, { forceDetail: false, interactive: true });
    expect(text).toContain("BLOCKED");
    expect(text).toContain(".claude/settings.json");
    expect(previewTotals(plan)).toContain("1 change is blocked");
  });

  it("shows small plans directly as detail without prompting", async () => {
    const plan: Plan = { entries: [
      entry(".poimen-local/config.yaml", "UPDATE"),
      entry(".poimen-project/project.yaml", "NO_CHANGE"),
    ] };
    const { text, confirmed } = await render(plan, { forceDetail: false, interactive: true });
    expect(confirmed).toBe(0);
    expect(text).toContain("ACTION");
    expect(text).toContain(".poimen-local/config.yaml");
    expect(text).toContain("0 files to create, 1 to update.");
  });
});
