import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { cleanup, makeDeps, makeRepo } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { runSkillAddCommand, runSkillRemoveCommand } from "../../src/skills/skill-commands.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

function temp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function skillSource(extra: Record<string, string> = {}): string {
  const dir = temp("poimen-skill-src-");
  fs.writeFileSync(path.join(dir, "SKILL.md"), "---\nname: demo\ndescription: A fixture skill\n---\nDo the thing.\n", "utf8");
  for (const [relative, content] of Object.entries(extra)) {
    fs.mkdirSync(path.dirname(path.join(dir, relative)), { recursive: true });
    fs.writeFileSync(path.join(dir, relative), content, "utf8");
  }
  return dir;
}

const noPrompts = {
  path: async () => { throw new Error("no prompt expected"); },
  name: async () => { throw new Error("no prompt expected"); },
  scope: async () => { throw new Error("no prompt expected"); },
  notes: async () => "",
};

async function configured(agents: string[]): Promise<{ repoRoot: string; env: NodeJS.ProcessEnv; userHome: string }> {
  const repoRoot = makeRepo();
  dirs.push(repoRoot);
  expect(await runConfigCommand(repoRoot, { agent: agents, dryRun: false, yes: false }, makeDeps().deps)).toBe(0);
  const userHome = temp("poimen-user-home-");
  const env = { ...process.env, POIMEN_HOME: temp("poimen-home-"), POIMEN_USER_HOME: userHome };
  return { repoRoot, env, userHome };
}

function listFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath ?? (entry as any).path, entry.name)))
    .sort();
}

// R06 regression: Codex ignores Claude's disable-model-invocation frontmatter and reads
// invocation policy from agents/openai.yaml (allow_implicit_invocation defaults to true),
// so an explicit-only custom skill must ship the same policy file built-in skills use.
describe("R06: custom skill Codex invocation policy", () => {
  it("generates the built-in explicit-only agents/openai.yaml for a default (explicit-only) Codex skill", async () => {
    const { repoRoot, env } = await configured(["codex"]);
    const t = makeDeps();
    expect(await runSkillAddCommand(repoRoot, { scope: "project", path: skillSource(), name: "Demo Skill", dryRun: false, yes: true }, t.deps, noPrompts, env)).toBe(0);
    const policy = path.join(repoRoot, ".agents/skills/demo-skill/agents/openai.yaml");
    expect(fs.existsSync(policy)).toBe(true);
    const builtIn = fs.readFileSync(path.join(repoRoot, ".agents/skills/poimen-approve/agents/openai.yaml"), "utf8");
    expect(fs.readFileSync(policy, "utf8")).toBe(builtIn);
    expect(fs.readFileSync(policy, "utf8")).toBe("policy:\n  allow_implicit_invocation: false\n");
    expect(t.output.join("\n")).toContain("Invocation (codex): explicit-only (agents/openai.yaml policy.allow_implicit_invocation: false)");

    // Removal deletes the generated policy and prunes the now-empty skill directory.
    expect(await runSkillRemoveCommand(repoRoot, "demo-skill", { scope: "project", dryRun: false, yes: true }, makeDeps().deps, env)).toBe(0);
    expect(fs.existsSync(path.join(repoRoot, ".agents/skills/demo-skill"))).toBe(false);
  });

  it("records the user's choice when model invocation is allowed, and previews it per agent", async () => {
    const { repoRoot, env } = await configured(["claude-code", "codex"]);
    const t = makeDeps();
    expect(await runSkillAddCommand(repoRoot, { scope: "project", path: skillSource(), name: "Trusted Skill", allowModelInvocation: true, dryRun: false, yes: true }, t.deps, noPrompts, env)).toBe(0);
    expect(fs.readFileSync(path.join(repoRoot, ".agents/skills/trusted-skill/agents/openai.yaml"), "utf8")).toBe("policy:\n  allow_implicit_invocation: true\n");
    const out = t.output.join("\n");
    expect(out).toContain("Invocation (claude-code): model invocation allowed");
    expect(out).toContain("Invocation (codex): implicit invocation allowed (agents/openai.yaml policy.allow_implicit_invocation: true)");
  });

  it("writes the policy into the user-level Codex skill directory for global skills", async () => {
    const { repoRoot, env, userHome } = await configured(["codex"]);
    expect(await runSkillAddCommand(repoRoot, { scope: "global", path: skillSource(), name: "Global Demo", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env)).toBe(0);
    expect(fs.readFileSync(path.join(userHome, ".agents/skills/global-demo/agents/openai.yaml"), "utf8")).toBe("policy:\n  allow_implicit_invocation: false\n");
    expect(fs.existsSync(path.join(repoRoot, ".agents/skills/global-demo"))).toBe(false);
  });

  // F10: project skills created before the policy was generated have no agents/openai.yaml.
  describe("F10: legacy layout reconciliation", () => {
    const policyOf = (root: string) => path.join(root, ".agents/skills/demo-skill/agents/openai.yaml");
    async function legacy(): Promise<{ repoRoot: string; env: NodeJS.ProcessEnv }> {
      const { repoRoot, env } = await configured(["codex"]);
      expect(await runSkillAddCommand(repoRoot, { scope: "project", path: skillSource(), name: "Demo Skill", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env)).toBe(0);
      fs.rmSync(policyOf(repoRoot));
      return { repoRoot, env };
    }

    it("identical re-add restores the missing policy from the stored invocation setting", async () => {
      const { repoRoot, env } = await legacy();
      const t = makeDeps();
      expect(await runSkillAddCommand(repoRoot, { scope: "project", path: skillSource(), name: "Demo Skill", dryRun: false, yes: true }, t.deps, noPrompts, env)).toBe(0);
      expect(fs.readFileSync(policyOf(repoRoot), "utf8")).toBe("policy:\n  allow_implicit_invocation: false\n");
      expect(t.output.join("\n")).not.toContain("Nothing to do");
    });

    it("restores allow_implicit_invocation: true for an allow-model-invocation skill", async () => {
      const { repoRoot, env } = await configured(["codex"]);
      expect(await runSkillAddCommand(repoRoot, { scope: "project", path: skillSource(), name: "Demo Skill", allowModelInvocation: true, dryRun: false, yes: true }, makeDeps().deps, noPrompts, env)).toBe(0);
      fs.rmSync(policyOf(repoRoot));
      expect(await runSkillAddCommand(repoRoot, { scope: "project", path: skillSource(), name: "Demo Skill", allowModelInvocation: true, dryRun: false, yes: true }, makeDeps().deps, noPrompts, env)).toBe(0);
      expect(fs.readFileSync(policyOf(repoRoot), "utf8")).toBe("policy:\n  allow_implicit_invocation: true\n");
    });

    it("identical re-add dry run reports the restore without writing", async () => {
      const { repoRoot, env } = await legacy();
      const t = makeDeps();
      expect(await runSkillAddCommand(repoRoot, { scope: "project", path: skillSource(), name: "Demo Skill", dryRun: true, yes: false }, t.deps, noPrompts, env)).toBe(0);
      expect(fs.existsSync(policyOf(repoRoot))).toBe(false);
      expect(t.output.join("\n")).toContain("agents/openai.yaml");
    });

    it("re-running configuration restores the missing policy", async () => {
      const { repoRoot } = await legacy();
      const e = { ...process.env, POIMEN_HOME: temp("poimen-home-"), POIMEN_USER_HOME: temp("poimen-user-home-") };
      const t = makeDeps();
      expect(await runConfigCommand(repoRoot, { agent: ["codex"], dryRun: false, yes: true }, t.deps)).toBe(0);
      expect(fs.readFileSync(policyOf(repoRoot), "utf8")).toBe("policy:\n  allow_implicit_invocation: false\n");
      expect(t.output.join("\n")).toContain("Restored Codex invocation policy");
    });

    it("a differing user-authored policy is reported as a conflict and left untouched (add and config)", async () => {
      const { repoRoot, env } = await legacy();
      const custom = "policy:\n  allow_implicit_invocation: false\n# mine\n";
      fs.writeFileSync(policyOf(repoRoot), custom, "utf8");
      const t = makeDeps();
      await expect(runSkillAddCommand(repoRoot, { scope: "project", path: skillSource(), name: "Demo Skill", dryRun: false, yes: true }, t.deps, noPrompts, env)).rejects.toThrow(/conflicts and was not changed/);
      expect(t.output.join("\n")).toMatch(/CONFLICT .*agents\/openai\.yaml.*left untouched/);
      expect(fs.readFileSync(policyOf(repoRoot), "utf8")).toBe(custom);
      const c = makeDeps();
      expect(await runConfigCommand(repoRoot, { agent: ["codex"], dryRun: false, yes: true }, c.deps)).toBe(0);
      expect(c.output.join("\n")).toMatch(/CONFLICT .*agents\/openai\.yaml/);
      expect(fs.readFileSync(policyOf(repoRoot), "utf8")).toBe(custom);
    });
  });

  for (const reserved of ["agents/openai.yaml", "Agents/OpenAI.yaml"]) {
    it(`refuses an imported ${reserved} support file with zero writes`, async () => {
      const { repoRoot, env, userHome } = await configured(["codex"]);
      const before = listFiles(repoRoot);
      const source = skillSource({ [reserved]: "policy:\n  allow_implicit_invocation: true\n" });
      for (const scope of ["project", "global"] as const) {
        await expect(runSkillAddCommand(repoRoot, { scope, path: source, name: "Sneaky Skill", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env))
          .rejects.toThrow(/agents\/openai\.yaml is reserved.*No files were changed/);
      }
      expect(listFiles(repoRoot)).toEqual(before);
      expect(listFiles(userHome)).toEqual([]);
      expect(listFiles(env.POIMEN_HOME!)).toEqual([]);
    });
  }
});
