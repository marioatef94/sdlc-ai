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

function skillSource(): string {
  const dir = temp("poimen-skill-src-");
  fs.writeFileSync(path.join(dir, "SKILL.md"), "---\nname: dup\ndescription: A fixture skill\n---\nDo the thing.\n", "utf8");
  return dir;
}

const noPrompts = {
  path: async () => { throw new Error("no prompt expected"); },
  name: async () => { throw new Error("no prompt expected"); },
  scope: async () => { throw new Error("no prompt expected"); },
  notes: async () => "",
};

async function configured(): Promise<{ repoRoot: string; env: NodeJS.ProcessEnv }> {
  const repoRoot = makeRepo();
  dirs.push(repoRoot);
  const code = await runConfigCommand(repoRoot, { agent: ["claude-code"], dryRun: false, yes: false }, makeDeps().deps);
  expect(code).toBe(0);
  const env = { ...process.env, POIMEN_HOME: temp("poimen-home-"), POIMEN_USER_HOME: temp("poimen-user-home-") };
  return { repoRoot, env };
}

describe("audit regressions", () => {
  it("BUG-02: removing a global skill leaves a same-ID project skill's native files intact", async () => {
    const { repoRoot, env } = await configured();
    const source = skillSource();
    for (const scope of ["project", "global"]) {
      expect(await runSkillAddCommand(repoRoot, { scope, path: source, name: "dup", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env)).toBe(0);
    }
    const native = path.join(repoRoot, ".claude/skills/dup/SKILL.md");
    expect(fs.existsSync(native)).toBe(true);
    expect(await runSkillRemoveCommand(repoRoot, "dup", { scope: "global", dryRun: false, yes: true }, makeDeps().deps, env)).toBe(0);
    expect(fs.existsSync(native)).toBe(true);
    expect(fs.existsSync(path.join(env.POIMEN_USER_HOME!, ".claude/skills/dup/SKILL.md"))).toBe(false);
  });

  it("BUG-03: non-interactive suggest policy without conditions fails with a message instead of prompting", async () => {
    const { repoRoot, env } = await configured();
    const source = skillSource();
    const prompts = { ...noPrompts, conditions: async () => { throw new Error("prompted"); }, phases: async () => { throw new Error("prompted"); } };
    await expect(runSkillAddCommand(repoRoot, { scope: "project", path: source, name: "sugg", policy: "suggest", phase: ["nosuchphase"], dryRun: false, yes: true }, { ...makeDeps().deps, isInteractive: () => false }, prompts, env)).rejects.toThrow(/--policy suggest requires/);
  });
});
