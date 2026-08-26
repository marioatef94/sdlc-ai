import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { cleanup, makeDeps, makeRepo } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { runSkillAddCommand, runSkillListCommand, runSkillRemoveCommand } from "../../src/skills/skill-commands.js";
import { resolvePoimenHome } from "../../src/framework/global-home.js";
import { readSkill } from "../../src/skills/store.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) cleanup(dirs.pop()!);
});

function repo(): string {
  const r = makeRepo();
  dirs.push(r);
  return r;
}

function isolatedHome(): { env: NodeJS.ProcessEnv; home: string } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-home-"));
  dirs.push(home);
  return { env: { ...process.env, POIMEN_HOME: home }, home };
}

function writeSkillFixture(dir: string, body = "Do the thing.\n"): string {
  const file = path.join(dir, "SKILL.md");
  fs.writeFileSync(file, `---\nname: fixture\ndescription: A fixture skill\n---\n${body}`, "utf8");
  return dir;
}

async function configureClaude(r: string) {
  const t = makeDeps();
  const code = await runConfigCommand(r, { agent: ["claude-code"], dryRun: false, yes: false }, t.deps);
  expect(code).toBe(0);
}

const noPrompts = {
  path: async () => { throw new Error("path prompt should not be called in non-interactive tests"); },
  name: async () => { throw new Error("name prompt should not be called in non-interactive tests"); },
  scope: async () => { throw new Error("scope prompt should not be called in non-interactive tests"); },
  notes: async () => "",
};

describe("global Poimen home resolution", () => {
  it("defaults to ~/.poimen and honors POIMEN_HOME override, cross-platform", () => {
    const defaultHome = resolvePoimenHome({} as NodeJS.ProcessEnv);
    expect(defaultHome).toBe(path.join(os.homedir(), ".poimen"));
    const overridden = resolvePoimenHome({ POIMEN_HOME: "/custom/poimen-home" } as NodeJS.ProcessEnv);
    expect(overridden).toBe(path.resolve("/custom/poimen-home"));
  });
});

describe("poimen skill add", () => {
  it("adds a global skill without requiring a framework source checkout or any project configuration", async () => {
    const r = repo();
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    const { env } = isolatedHome();
    const { deps, output } = makeDeps();
    const code = await runSkillAddCommand(
      r,
      { scope: "global", path: skillDir, name: "Fixture Skill", dryRun: false, yes: true },
      deps,
      noPrompts,
      env,
    );
    expect(code).toBe(0);
    expect(output.join("\n")).toContain('Added skill "fixture-skill"');
    const skill = readSkill("global", "fixture-skill", r, undefined, env);
    expect(skill?.meta.scope).toBe("global");
    expect(skill?.instructions).toContain("Do the thing.");
  });

  it("resolves project skills via the discovered namespace and requires configuration first", async () => {
    const r = repo();
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    const { env } = isolatedHome();
    const { deps } = makeDeps();
    await expect(runSkillAddCommand(
      r,
      { scope: "project", path: skillDir, name: "Fixture Skill", dryRun: false, yes: true },
      deps,
      noPrompts,
      env,
    )).rejects.toThrow(/configured/i);

    await configureClaude(r);
    const { deps: deps2 } = makeDeps();
    const code = await runSkillAddCommand(
      r,
      { scope: "project", path: skillDir, name: "Fixture Skill", dryRun: false, yes: true },
      deps2,
      noPrompts,
      env,
    );
    expect(code).toBe(0);
    expect(fs.existsSync(path.join(r, ".poimen-project/skills/fixture-skill/skill.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".claude/skills/fixture-skill/SKILL.md"))).toBe(true);
  });

  it("never writes global skills into the framework/package tree or the project skills dir, and vice versa", async () => {
    const r = repo();
    await configureClaude(r);
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    const { env, home } = isolatedHome();
    const { deps } = makeDeps();
    await runSkillAddCommand(r, { scope: "global", path: skillDir, name: "Global One", dryRun: false, yes: true }, deps, noPrompts, env);
    expect(fs.existsSync(path.join(home, "skills", "global-one", "skill.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".poimen-project", "skills", "global-one"))).toBe(false);
    expect(fs.existsSync(path.join(r, "framework"))).toBe(false);
    expect(fs.existsSync(path.join(r, "node_modules"))).toBe(false);

    const { deps: deps2 } = makeDeps();
    await runSkillAddCommand(r, { scope: "project", path: skillDir, name: "Project One", dryRun: false, yes: true }, deps2, noPrompts, env);
    expect(fs.existsSync(path.join(r, ".poimen-project", "skills", "project-one", "skill.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(home, "skills", "project-one"))).toBe(false);
  });

  it("imports a SKILL.md file directly (not only a directory) and preserves --request notes", async () => {
    const r = repo();
    const { env } = isolatedHome();
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")), "SKILL.md");
    dirs.push(path.dirname(file));
    fs.writeFileSync(file, "---\nname: direct\ndescription: Direct file import\n---\nBody text.\n", "utf8");
    const { deps } = makeDeps();
    const code = await runSkillAddCommand(
      r,
      { scope: "global", path: file, name: "Direct Skill", request: "Keep this in mind", dryRun: false, yes: true },
      deps,
      noPrompts,
      env,
    );
    expect(code).toBe(0);
    const skill = readSkill("global", "direct-skill", r, undefined, env);
    expect(skill?.meta.request).toBe("Keep this in mind");
    expect(skill?.instructions).toContain("Body text.");
  });

  it("--dry-run performs zero writes", async () => {
    const r = repo();
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    const { env, home } = isolatedHome();
    const { deps, output } = makeDeps();
    const code = await runSkillAddCommand(r, { scope: "global", path: skillDir, name: "Dry Run Skill", dryRun: true, yes: false }, deps, noPrompts, env);
    expect(code).toBe(0);
    expect(output.join("\n")).toContain("Dry run: no files were changed.");
    expect(fs.existsSync(path.join(home, "skills"))).toBe(false);
  });

  it("rejecting the confirmation prompt performs zero writes", async () => {
    const r = repo();
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    const { env, home } = isolatedHome();
    const { deps } = makeDeps({ confirm: async () => false });
    const code = await runSkillAddCommand(r, { scope: "global", path: skillDir, name: "Rejected Skill", dryRun: false, yes: false }, deps, noPrompts, env);
    expect(code).toBe(1);
    expect(fs.existsSync(path.join(home, "skills"))).toBe(false);
  });

  it("re-adding an identical skill is idempotent", async () => {
    const r = repo();
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    const { env } = isolatedHome();
    const { deps } = makeDeps();
    const first = await runSkillAddCommand(r, { scope: "global", path: skillDir, name: "Idempotent Skill", dryRun: false, yes: true }, deps, noPrompts, env);
    expect(first).toBe(0);
    const { deps: deps2, output } = makeDeps();
    const second = await runSkillAddCommand(r, { scope: "global", path: skillDir, name: "Idempotent Skill", dryRun: false, yes: true }, deps2, noPrompts, env);
    expect(second).toBe(0);
    expect(output.join("\n")).toContain("already exists with identical content");
  });

  it("colliding with a different-content skill of the same id requires explicit resolution", async () => {
    const r = repo();
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")), "First body.\n");
    dirs.push(skillDir);
    const { env } = isolatedHome();
    const { deps } = makeDeps();
    await runSkillAddCommand(r, { scope: "global", path: skillDir, name: "Collide Skill", dryRun: false, yes: true }, deps, noPrompts, env);
    const skillDir2 = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")), "Second, different body.\n");
    dirs.push(skillDir2);
    const { deps: deps2 } = makeDeps();
    await expect(runSkillAddCommand(r, { scope: "global", path: skillDir2, name: "Collide Skill", dryRun: false, yes: true }, deps2, noPrompts, env))
      .rejects.toThrow(/different content/);
  });

  it("fails the whole operation atomically when a configured adapter's native surface would be overwritten (foreign file)", async () => {
    const r = repo();
    await configureClaude(r);
    fs.mkdirSync(path.join(r, ".claude", "skills", "conflict-skill"), { recursive: true });
    fs.writeFileSync(path.join(r, ".claude", "skills", "conflict-skill", "SKILL.md"), "# not managed by poimen\n", "utf8");
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    const { env } = isolatedHome();
    const { deps } = makeDeps();
    await expect(runSkillAddCommand(r, { scope: "project", path: skillDir, name: "Conflict Skill", dryRun: false, yes: true }, deps, noPrompts, env))
      .rejects.toThrow(/could not be materialized|CONFLICT/i);
    expect(fs.existsSync(path.join(r, ".poimen-project", "skills", "conflict-skill"))).toBe(false);
    expect(fs.readFileSync(path.join(r, ".claude", "skills", "conflict-skill", "SKILL.md"), "utf8")).toBe("# not managed by poimen\n");
  });
});

describe("poimen skill list", () => {
  it("distinguishes global and project scope without dumping adapter internals or built-in workflows", async () => {
    const r = repo();
    await configureClaude(r);
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    const { env } = isolatedHome();
    await runSkillAddCommand(r, { scope: "global", path: skillDir, name: "Global Listed", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    await runSkillAddCommand(r, { scope: "project", path: skillDir, name: "Project Listed", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    const { deps, output } = makeDeps();
    const code = runSkillListCommand(r, deps, env);
    expect(code).toBe(0);
    const text = output.join("\n");
    expect(text).toContain("GLOBAL");
    expect(text).toContain("global-listed");
    expect(text).toContain("PROJECT");
    expect(text).toContain("project-listed");
    expect(text).not.toContain("plan");
    expect(text).not.toContain("requirements");
  });
});

describe("poimen skill remove", () => {
  it("requires --scope disambiguation when the id exists in both scopes", async () => {
    const r = repo();
    await configureClaude(r);
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    const { env } = isolatedHome();
    await runSkillAddCommand(r, { scope: "global", path: skillDir, name: "Dup Skill", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    await runSkillAddCommand(r, { scope: "project", path: skillDir, name: "Dup Skill", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    const { deps } = makeDeps();
    await expect(runSkillRemoveCommand(r, "dup-skill", { dryRun: false, yes: true }, deps, env)).rejects.toThrow(/both global and project/);
    const code = await runSkillRemoveCommand(r, "dup-skill", { scope: "global", dryRun: false, yes: true }, deps, env);
    expect(code).toBe(0);
    expect(readSkill("global", "dup-skill", r, undefined, env)).toBeUndefined();
  });

  it("--dry-run performs zero writes and removal deletes native materializations", async () => {
    const r = repo();
    await configureClaude(r);
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    const { env } = isolatedHome();
    await runSkillAddCommand(r, { scope: "project", path: skillDir, name: "Removable Skill", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    expect(fs.existsSync(path.join(r, ".claude/skills/removable-skill/SKILL.md"))).toBe(true);
    const { deps: dryDeps, output } = makeDeps();
    const dryCode = await runSkillRemoveCommand(r, "removable-skill", { dryRun: true, yes: false }, dryDeps, env);
    expect(dryCode).toBe(0);
    expect(output.join("\n")).toContain("Dry run: no files were changed.");
    expect(fs.existsSync(path.join(r, ".claude/skills/removable-skill/SKILL.md"))).toBe(true);

    const { deps } = makeDeps();
    const code = await runSkillRemoveCommand(r, "removable-skill", { dryRun: false, yes: true }, deps, env);
    expect(code).toBe(0);
    expect(fs.existsSync(path.join(r, ".claude/skills/removable-skill/SKILL.md"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".poimen-project/skills/removable-skill"))).toBe(false);
  });
});

describe("global skill reconciliation on later agent configuration", () => {
  it("materializes existing global skills to a newly configured coding agent without re-adding", async () => {
    const r = repo();
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    const { env } = isolatedHome();
    await configureClaude(r);
    const addCode = await runSkillAddCommand(r, { scope: "global", path: skillDir, name: "Reconcile Skill", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    expect(addCode).toBe(0);
    expect(fs.existsSync(path.join(r, ".claude/skills/reconcile-skill/SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".agents/skills/reconcile-skill/SKILL.md"))).toBe(false);

    const originalEnv = { ...process.env };
    Object.assign(process.env, env);
    try {
      const t = makeDeps();
      const code = await runConfigCommand(r, { agent: ["codex"], dryRun: false, yes: false }, t.deps);
      expect(code).toBe(0);
    } finally {
      for (const key of Object.keys(process.env)) delete (process.env as any)[key];
      Object.assign(process.env, originalEnv);
    }
    expect(fs.existsSync(path.join(r, ".agents/skills/reconcile-skill/SKILL.md"))).toBe(true);
  });
});
