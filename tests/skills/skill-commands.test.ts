import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { cleanup, makeDeps, makeRepo } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { runSkillAddCommand, runSkillListCommand, runSkillRemoveCommand, runSkillMapSetCommand, runSkillMapRemoveCommand } from "../../src/skills/skill-commands.js";
import { matchMappings, readMappings } from "../../src/skills/mapping.js";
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

function isolatedHome(): { env: NodeJS.ProcessEnv; home: string; userHome: string } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-home-"));
  const userHome = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-user-home-"));
  dirs.push(home, userHome);
  return { env: { ...process.env, POIMEN_HOME: home, POIMEN_USER_HOME: userHome }, home, userHome };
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

describe("native skill symlink containment", () => {
  function link(target: string, at: string): void {
    fs.symlinkSync(target, at, process.platform === "win32" ? "junction" : "dir");
  }

  it("accepts a .claude symlink that resolves inside the repository", async () => {
    const r = repo();
    fs.mkdirSync(path.join(r, "native", "claude"), { recursive: true });
    link(path.join(r, "native", "claude"), path.join(r, ".claude"));
    await configureClaude(r);
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    const { env } = isolatedHome();
    await runSkillAddCommand(r, { scope: "project", path: skillDir, name: "Linked Native", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    expect(fs.existsSync(path.join(r, "native", "claude", "skills", "linked-native", "SKILL.md"))).toBe(true);
  });

  it("still refuses a native skill directory symlinked outside the repository", async () => {
    const r = repo();
    await configureClaude(r);
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-outside-"));
    dirs.push(outside);
    fs.rmSync(path.join(r, ".claude", "skills"), { recursive: true, force: true });
    fs.mkdirSync(path.join(r, ".claude"), { recursive: true });
    link(outside, path.join(r, ".claude", "skills"));
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    const { env } = isolatedHome();
    await expect(runSkillAddCommand(r, { scope: "project", path: skillDir, name: "Escaping", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env)).rejects.toThrow(/native surface could not be materialized/);
    expect(fs.readdirSync(outside)).toEqual([]);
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
    expect(text).toContain("Org / Provider");
    expect(text).toContain("Scope");
    expect(text).toContain("Status");
    expect(text).toContain("Global");
    expect(text).toContain("global-listed");
    expect(text).toContain("Project");
    expect(text).toContain("Local folder ↗");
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
    const { env, userHome } = isolatedHome();
    await configureClaude(r);
    const addCode = await runSkillAddCommand(r, { scope: "global", path: skillDir, name: "Reconcile Skill", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    expect(addCode).toBe(0);
    expect(fs.existsSync(path.join(userHome, ".claude/skills/reconcile-skill/SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(userHome, ".agents/skills/reconcile-skill/SKILL.md"))).toBe(false);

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
    expect(fs.existsSync(path.join(userHome, ".agents/skills/reconcile-skill/SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".agents/skills/reconcile-skill"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".claude/skills/reconcile-skill"))).toBe(false);

    // Several adapters share .agents/skills; removal must delete each shared file once, not fail on the second.
    const { deps, output } = makeDeps();
    expect(await runSkillRemoveCommand(r, "reconcile-skill", { scope: "global", dryRun: false, yes: true }, deps, env)).toBe(0);
    expect(output.join("\n").match(/DELETE .*\.agents.*reconcile-skill.*SKILL\.md/g)).toHaveLength(1);
    expect(fs.existsSync(path.join(userHome, ".agents/skills/reconcile-skill"))).toBe(false);
    expect(fs.existsSync(path.join(userHome, ".claude/skills/reconcile-skill"))).toBe(false);
  });
});

describe("global skills are user-level and cross-project", () => {
  it("materializes global skills (with supporting files) into user-level native directories, never into a repository", async () => {
    const one = repo(); const two = repo();
    await configureClaude(one);
    const source = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")), "Read [guide](references/guide.md).\n");
    dirs.push(source);
    fs.mkdirSync(path.join(source, "references"));
    fs.writeFileSync(path.join(source, "references", "guide.md"), "Guide text\n");
    const { env, userHome } = isolatedHome();
    const { deps, output } = makeDeps();
    expect(await runSkillAddCommand(one, { scope: "global", path: source, name: "User Level", dryRun: false, yes: true }, deps, noPrompts, env)).toBe(0);
    expect(output.join("\n")).toContain("user-level");
    expect(fs.readFileSync(path.join(userHome, ".claude/skills/user-level/SKILL.md"), "utf8")).toContain("<!-- poimen:skill id=user-level scope=global -->");
    expect(fs.readFileSync(path.join(userHome, ".claude/skills/user-level/references/guide.md"), "utf8")).toBe("Guide text\n");
    // Neither the invoking project nor any other project receives repository copies.
    for (const project of [one, two]) {
      expect(fs.existsSync(path.join(project, ".claude/skills/user-level"))).toBe(false);
      expect(fs.existsSync(path.join(project, ".agents/skills/user-level"))).toBe(false);
    }
    const list = makeDeps();
    runSkillListCommand(two, list.deps, env);
    expect(list.output.join("\n")).toContain("user-level");
  });

  it("records pinned upstream provenance and lists it", async () => {
    const r = repo();
    const source = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(source);
    const { env } = isolatedHome();
    await expect(runSkillAddCommand(r, { scope: "global", path: source, name: "Bad Provenance", sourceRevision: "v1\nv2", dryRun: true, yes: false }, makeDeps().deps, noPrompts, env)).rejects.toThrow(/--source-revision/);
    expect(await runSkillAddCommand(r, { scope: "global", path: source, name: "Pinned Skill", sourceUrl: "https://example.test/skills/pinned", sourceRevision: "1.2.3 (abc123)", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env)).toBe(0);
    const skill = readSkill("global", "pinned-skill", r, undefined, env)!;
    expect(skill.meta.source?.upstream_url).toBe("https://example.test/skills/pinned");
    expect(skill.meta.source?.revision).toBe("1.2.3 (abc123)");
    expect(skill.meta.source?.imported_from).toBe(path.join(path.resolve(source), "SKILL.md"));
    const list = makeDeps();
    runSkillListCommand(r, list.deps, env);
    expect(list.output.join("\n")).toContain("revision: 1.2.3 (abc123)");
    // Re-adding identical content with a different pinned revision is a real change, not a no-op.
    await expect(runSkillAddCommand(r, { scope: "global", path: source, name: "Pinned Skill", sourceUrl: "https://example.test/skills/pinned", sourceRevision: "1.2.4", dryRun: true, yes: false }, makeDeps().deps, noPrompts, env)).rejects.toThrow(/different content/);
  });

  it("removes user-level and legacy repository materializations, prunes empty directories, and preserves foreign files", async () => {
    const r = repo();
    await configureClaude(r);
    const source = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")), "Read [guide](references/guide.md).\n");
    dirs.push(source);
    fs.mkdirSync(path.join(source, "references"));
    fs.writeFileSync(path.join(source, "references", "guide.md"), "Guide text\n");
    const { env, userHome } = isolatedHome();
    await runSkillAddCommand(r, { scope: "global", path: source, name: "Gone Skill", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    // Simulate a copy materialized into the repository by an earlier release.
    fs.mkdirSync(path.join(r, ".claude/skills/gone-skill"), { recursive: true });
    fs.copyFileSync(path.join(userHome, ".claude/skills/gone-skill/SKILL.md"), path.join(r, ".claude/skills/gone-skill/SKILL.md"));
    fs.writeFileSync(path.join(userHome, ".claude/skills/gone-skill/NOTES.md"), "user file\n");
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-unconfigured-"));
    dirs.push(outside);
    // Removal from a directory without Poimen configuration still cleans user-level surfaces.
    expect(await runSkillRemoveCommand(outside, "gone-skill", { dryRun: false, yes: true }, makeDeps().deps, env)).toBe(0);
    expect(fs.existsSync(path.join(userHome, ".claude/skills/gone-skill/SKILL.md"))).toBe(false);
    expect(fs.existsSync(path.join(userHome, ".claude/skills/gone-skill/references"))).toBe(false);
    expect(fs.readFileSync(path.join(userHome, ".claude/skills/gone-skill/NOTES.md"), "utf8")).toBe("user file\n");
    expect(readSkill("global", "gone-skill", r, undefined, env)).toBeUndefined();

    await runSkillAddCommand(r, { scope: "global", path: source, name: "Legacy Skill", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    fs.mkdirSync(path.join(r, ".claude/skills/legacy-skill"), { recursive: true });
    fs.copyFileSync(path.join(userHome, ".claude/skills/legacy-skill/SKILL.md"), path.join(r, ".claude/skills/legacy-skill/SKILL.md"));
    expect(await runSkillRemoveCommand(r, "legacy-skill", { dryRun: false, yes: true }, makeDeps().deps, env)).toBe(0);
    expect(fs.existsSync(path.join(r, ".claude/skills/legacy-skill"))).toBe(false);
    expect(fs.existsSync(path.join(userHome, ".claude/skills/legacy-skill"))).toBe(false);
  });
});

describe("project skill routing and complete imports", () => {
  it("keeps a global skill on demand, then maps it independently in two projects", async () => {
    const one = repo(); const two = repo();
    await configureClaude(one); await configureClaude(two);
    const source = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(source);
    const { env } = isolatedHome();
    await runSkillAddCommand(one, { scope: "global", path: source, name: "Shared Skill", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    expect(readMappings(one)).toEqual([]);
    await runSkillMapSetCommand(one, "shared-skill", { scope: "global", phase: ["plan"], pathPrefix: [], topic: ["browser"], dryRun: false, yes: true }, makeDeps().deps, env);
    await runSkillMapSetCommand(two, "shared-skill", { scope: "global", phase: ["testing"], pathPrefix: ["tests"], topic: [], dryRun: false, yes: true }, makeDeps().deps, env);
    expect(matchMappings(one, "plan", ["browser"], [], env)).toHaveLength(1);
    expect(matchMappings(one, "testing", [], ["tests/ui.test.ts"], env)).toHaveLength(0);
    expect(matchMappings(two, "testing", [], ["tests/ui.test.ts"], env)).toHaveLength(1);
    expect(matchMappings(two, "testing", [], ["tests-other/ui.test.ts"], env)).toHaveLength(0);
    await runSkillMapSetCommand(one, "shared-skill", { scope: "global", phase: ["analysis"], pathPrefix: ["src"], topic: [], dryRun: false, yes: true }, makeDeps().deps, env);
    expect(matchMappings(one, "plan", ["browser"], [], env)).toHaveLength(0);
    expect(matchMappings(one, "analysis", [], ["src/main.ts"], env)).toHaveLength(1);
    await runSkillMapRemoveCommand(one, "shared-skill", "global", false, true, makeDeps().deps);
    expect(readSkill("global", "shared-skill", one, undefined, env)).toBeDefined();
    expect(readMappings(one)).toEqual([]);
    expect(readMappings(two)).toHaveLength(1);
  });

  it("treats link-shaped text in fenced or inline code as literal, while still checking real references", async () => {
    const r = repo();
    const { env } = isolatedHome();
    const body = [
      "Template:",
      "```markdown",
      "**Status:** superseded by [ADR-0002](0002-title.md)",
      "```",
      "~~~",
      "| [0001](0001-title.md) | Title |",
      "~~~",
      "Inline `[x](not-a-file.md)` stays literal.",
      "",
    ].join("\n");
    const source = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")), body);
    dirs.push(source);
    fs.writeFileSync(path.join(source, "notes.md"), "Support file\n");
    expect(await runSkillAddCommand(r, { scope: "global", path: source, name: "Template Skill", dryRun: true, yes: false }, makeDeps().deps, noPrompts, env)).toBe(0);
    fs.writeFileSync(path.join(source, "SKILL.md"), `---\nname: fixture\ndescription: A fixture skill\n---\n${body}See [real](missing.md).\n`);
    await expect(runSkillAddCommand(r, { scope: "global", path: source, name: "Template Skill", dryRun: true, yes: false }, makeDeps().deps, noPrompts, env)).rejects.toThrow(/Missing skill reference: missing\.md/);
  });

  it("refuses Require because invocation cannot be verified", async () => {
    const r = repo();
    const source = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(source);
    const { env } = isolatedHome();
    await expect(runSkillAddCommand(r, { scope: "global", path: source, name: "Cannot Require", policy: "require", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env)).rejects.toThrow(/Require is unavailable/);
    expect(readSkill("global", "cannot-require", r, undefined, env)).toBeUndefined();
  });

  it("preserves supporting files and rejects missing references, traversal, symlinks, and collisions", async () => {
    const r = repo(); await configureClaude(r);
    const source = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")), "Read [reference](references/guide.md).\n");
    dirs.push(source);
    fs.mkdirSync(path.join(source, "references"));
    fs.writeFileSync(path.join(source, "references", "guide.md"), "Guide text\n");
    const { env } = isolatedHome();
    await runSkillAddCommand(r, { scope: "project", path: source, name: "Full Skill", policy: "suggest", phase: ["implementation"], pathPrefix: ["src"], dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    expect(fs.readFileSync(path.join(r, ".poimen-project/skills/full-skill/files/references/guide.md"), "utf8")).toBe("Guide text\n");
    expect(fs.readFileSync(path.join(r, ".claude/skills/full-skill/references/guide.md"), "utf8")).toBe("Guide text\n");
    expect(matchMappings(r, "implementation", [], ["src/main.ts"], env)[0]?.reason).toContain("src");
    expect(matchMappings(r, "testing", [], ["src/main.ts"], env)).toHaveLength(0);
    fs.writeFileSync(path.join(source, "SKILL.md"), "Read [missing](references/nope.md).\n");
    await expect(runSkillAddCommand(r, { scope: "project", path: source, name: "Missing Skill", dryRun: true, yes: false }, makeDeps().deps, noPrompts, env)).rejects.toThrow(/Missing skill reference/);
    fs.writeFileSync(path.join(source, "SKILL.md"), "Read [escape](../outside.md).\n");
    await expect(runSkillAddCommand(r, { scope: "project", path: source, name: "Escape Skill", dryRun: true, yes: false }, makeDeps().deps, noPrompts, env)).rejects.toThrow(/Unsafe skill reference/);
    fs.writeFileSync(path.join(source, "SKILL.md"), "Skill body\n");
    try {
      fs.symlinkSync(path.join(source, "references", "guide.md"), path.join(source, "linked.md"));
      await expect(runSkillAddCommand(r, { scope: "project", path: source, name: "Linked Skill", dryRun: true, yes: false }, makeDeps().deps, noPrompts, env)).rejects.toThrow(/symlink/);
      fs.unlinkSync(path.join(source, "linked.md"));
    } catch (error: any) { if (error?.code !== "EPERM") throw error; }
    fs.mkdirSync(path.join(r, ".claude/skills/collision-skill/references"), { recursive: true });
    fs.writeFileSync(path.join(r, ".claude/skills/collision-skill/references/guide.md"), "different");
    await expect(runSkillAddCommand(r, { scope: "project", path: source, name: "Collision Skill", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env)).rejects.toThrow(/materialized/);
  });
});

// SEC-02 regression: a skill id is a single path segment. Traversal ids must be rejected
// before any filesystem access, and removal must never follow a store entry outside the store.
describe("skill id containment", () => {
  it("rejects traversal ids on remove before touching the filesystem", async () => {
    const r = repo();
    const { env, home } = isolatedHome();
    const victim = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-victim-"));
    dirs.push(victim);
    fs.writeFileSync(path.join(victim, "skill.yaml"), "id: victim\n");
    fs.writeFileSync(path.join(victim, "keep.txt"), "keep");
    const relative = path.relative(path.join(home, "skills"), victim);
    const t = makeDeps();
    await expect(runSkillRemoveCommand(r, relative, { scope: "global", dryRun: false, yes: true }, t.deps, env)).rejects.toThrow(/Invalid skill id/);
    await expect(runSkillRemoveCommand(r, "../../x", { scope: "global", dryRun: false, yes: true }, t.deps, env)).rejects.toThrow(/Invalid skill id/);
    expect(fs.readFileSync(path.join(victim, "keep.txt"), "utf8")).toBe("keep");
    expect(() => readSkill("global", "a/../../b", r, undefined, env)).toThrow(/Invalid skill id/);
  });

  it("refuses to remove a store entry that is a symlink to elsewhere", async () => {
    const r = repo();
    const { env, home } = isolatedHome();
    const victim = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-victim-"));
    dirs.push(victim);
    fs.writeFileSync(path.join(victim, "skill.yaml"), "id: linked-skill\n");
    fs.writeFileSync(path.join(victim, "instructions.md"), "x\n");
    fs.mkdirSync(path.join(home, "skills"), { recursive: true });
    try {
      fs.symlinkSync(victim, path.join(home, "skills", "linked-skill"), process.platform === "win32" ? "junction" : "dir");
    } catch {
      return;
    }
    const t = makeDeps();
    await expect(runSkillRemoveCommand(r, "linked-skill", { scope: "global", dryRun: false, yes: true }, t.deps, env)).rejects.toThrow(/not a plain directory/);
    expect(fs.existsSync(path.join(victim, "skill.yaml"))).toBe(true);
  });
});

// SEC-07 regression: preview lists support files without printing their contents,
// escapes terminal control sequences, and rejects credential-bearing source URLs.
describe("skill add preview safety", () => {
  it("does not print support file contents and escapes control characters", async () => {
    const r = repo();
    const { env } = isolatedHome();
    const src = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-"));
    dirs.push(src);
    writeSkillFixture(src, "Use the helper.\u001b[2J\u001b[1;1HHidden\n");
    fs.writeFileSync(path.join(src, "helper.txt"), "POIMEN_FIXTURE_MARKER\n");
    const t = makeDeps();
    expect(await runSkillAddCommand(r, { scope: "global", path: src, name: "Fixture Skill", dryRun: true, yes: false } as any, t.deps, noPrompts, env)).toBe(0);
    const out = t.output.join("\n");
    expect(out).not.toContain("POIMEN_FIXTURE_MARKER");
    expect(out).toContain("files/helper.txt (22 bytes; content not shown)");
    expect(out).not.toContain("\u001b[2J");
    expect(out).toContain("\\u001b[2J");
  });

  it("rejects a source URL that embeds credentials", async () => {
    const r = repo();
    const { env } = isolatedHome();
    const src = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-"));
    dirs.push(src);
    writeSkillFixture(src);
    const t = makeDeps();
    await expect(runSkillAddCommand(r, { scope: "global", path: src, name: "Fixture Skill", dryRun: true, yes: false, sourceUrl: "https://user:tok3n@example.invalid/skill" } as any, t.deps, noPrompts, env)).rejects.toThrow(/remove credentials/);
    // Scheme without "//" is still a URL to Node and must get the same credential checks (final review M4).
    await expect(runSkillAddCommand(r, { scope: "global", path: src, name: "Fixture Skill", dryRun: true, yes: false, sourceUrl: "https:example.invalid/skill?token=dummy" } as any, t.deps, noPrompts, env)).rejects.toThrow(/credential/);
    await expect(runSkillAddCommand(r, { scope: "global", path: src, name: "Fixture Skill", dryRun: true, yes: false, sourceUrl: "ht\ttps://example.invalid/?token=dummy" } as any, t.deps, noPrompts, env)).rejects.toThrow(/control characters/);
  });

  it("global removal preview names the specific skill directory, not the whole Poimen home", async () => {
    const r = repo();
    await configureClaude(r);
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    const { env, home } = isolatedHome();
    await runSkillAddCommand(r, { scope: "global", path: skillDir, name: "Global Preview", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    const { deps, output } = makeDeps();
    expect(await runSkillRemoveCommand(r, "global-preview", { scope: "global", dryRun: true, yes: false }, deps, env)).toBe(0);
    const text = output.join("\n");
    expect(text).not.toContain("global Poimen home");
    expect(text).toContain(`Canonical: ${path.join(home, "skills", "global-preview")} (will be deleted)`);
  });
});

// R04 regression: canonical skill operations must anchor project stores to the
// repository root and global stores to the configured Poimen home, refuse a store
// redirected outside them, and validate the whole removal before changing either
// the canonical store or any native agent skill directory.
describe("canonical skill store anchoring", () => {
  function dirLink(target: string, at: string): boolean {
    try {
      fs.symlinkSync(target, at, process.platform === "win32" ? "junction" : "dir");
      return true;
    } catch {
      return false;
    }
  }

  function externalStore(id: string): string {
    const external = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-external-store-"));
    dirs.push(external);
    fs.mkdirSync(path.join(external, id));
    fs.writeFileSync(path.join(external, id, "skill.yaml"), `id: ${id}\nscope: project\nname: Victim\ndescription: x\nstatus: active\ninvocation:\n  explicit_only: true\n`);
    fs.writeFileSync(path.join(external, id, "instructions.md"), "keep\n");
    return external;
  }

  it("refuses to read or remove through a project store symlinked outside the repository", async () => {
    if (process.platform === "win32") return;
    const r = repo();
    await configureClaude(r);
    const { env } = isolatedHome();
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    await runSkillAddCommand(r, { scope: "project", path: skillDir, name: "Victim", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    const native = path.join(r, ".claude/skills/victim/SKILL.md");
    expect(fs.existsSync(native)).toBe(true);
    const external = externalStore("victim");
    fs.rmSync(path.join(r, ".poimen-project/skills"), { recursive: true });
    if (!dirLink(external, path.join(r, ".poimen-project/skills"))) return;

    const ns = { projectDir: ".poimen-project" } as any;
    expect(() => readSkill("project", "victim", r, ns, env)).toThrow(/resolves outside the repository/);
    await expect(runSkillRemoveCommand(r, "victim", { scope: "project", dryRun: false, yes: true }, makeDeps().deps, env)).rejects.toThrow(/outside the repository/);
    expect(fs.readFileSync(path.join(external, "victim", "instructions.md"), "utf8")).toBe("keep\n");
    expect(fs.existsSync(native)).toBe(true);
  });

  it("refuses a project store whose namespace directory is symlinked outside the repository", async () => {
    if (process.platform === "win32") return;
    const r = repo();
    await configureClaude(r);
    const { env } = isolatedHome();
    const outsideNs = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-external-ns-"));
    dirs.push(outsideNs);
    fs.cpSync(path.join(r, ".poimen-project"), outsideNs, { recursive: true });
    const external = externalStore("victim");
    fs.cpSync(external, path.join(outsideNs, "skills"), { recursive: true });
    fs.rmSync(path.join(r, ".poimen-project"), { recursive: true });
    if (!dirLink(outsideNs, path.join(r, ".poimen-project"))) return;
    const ns = { projectDir: ".poimen-project" } as any;
    expect(() => readSkill("project", "victim", r, ns, env)).toThrow(/outside the repository/);
    expect(fs.existsSync(path.join(outsideNs, "skills", "victim", "skill.yaml"))).toBe(true);
  });

  it("refuses to remove through a global store symlinked outside the configured home", async () => {
    if (process.platform === "win32") return;
    const r = repo();
    await configureClaude(r);
    const { env, home, userHome } = isolatedHome();
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    await runSkillAddCommand(r, { scope: "global", path: skillDir, name: "Victim", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    const native = path.join(userHome, ".claude/skills/victim/SKILL.md");
    expect(fs.existsSync(native)).toBe(true);
    const external = externalStore("victim");
    fs.writeFileSync(path.join(external, "victim", "skill.yaml"), "id: victim\nscope: global\nname: Victim\ndescription: x\nstatus: active\ninvocation:\n  explicit_only: true\n");
    fs.rmSync(path.join(home, "skills"), { recursive: true });
    if (!dirLink(external, path.join(home, "skills"))) return;

    await expect(runSkillRemoveCommand(r, "victim", { scope: "global", dryRun: false, yes: true }, makeDeps().deps, env)).rejects.toThrow(/outside the configured Poimen home/);
    expect(fs.readFileSync(path.join(external, "victim", "instructions.md"), "utf8")).toBe("keep\n");
    expect(fs.existsSync(native)).toBe(true);
  });

  it("does not follow a symlinked skill.yaml when reading a canonical skill", async () => {
    if (process.platform === "win32") return;
    const r = repo();
    await configureClaude(r);
    const { env } = isolatedHome();
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    await runSkillAddCommand(r, { scope: "project", path: skillDir, name: "Victim", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    const external = externalStore("victim");
    const meta = path.join(r, ".poimen-project/skills/victim/skill.yaml");
    fs.rmSync(meta);
    try { fs.symlinkSync(path.join(external, "victim", "skill.yaml"), meta); } catch { return; }
    expect(() => readSkill("project", "victim", r, { projectDir: ".poimen-project" } as any, env)).toThrow(/not a regular file/);
  });

  it("validates canonical metadata before deleting any native materialization", async () => {
    const r = repo();
    await configureClaude(r);
    const { env } = isolatedHome();
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    await runSkillAddCommand(r, { scope: "project", path: skillDir, name: "Mismatch", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    const native = path.join(r, ".claude/skills/mismatch/SKILL.md");
    const metaFile = path.join(r, ".poimen-project/skills/mismatch/skill.yaml");
    fs.writeFileSync(metaFile, fs.readFileSync(metaFile, "utf8").replace(/^id: mismatch$/m, "id: someone-else"));
    await expect(runSkillRemoveCommand(r, "mismatch", { scope: "project", dryRun: false, yes: true }, makeDeps().deps, env)).rejects.toThrow(/declares id "someone-else"/);
    expect(fs.existsSync(native)).toBe(true);
    expect(fs.existsSync(metaFile)).toBe(true);
  });

  it("refuses a symlinked global store entry before deleting user-level native files", async () => {
    if (process.platform === "win32") return;
    const r = repo();
    await configureClaude(r);
    const { env, home, userHome } = isolatedHome();
    const skillDir = writeSkillFixture(fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-")));
    dirs.push(skillDir);
    await runSkillAddCommand(r, { scope: "global", path: skillDir, name: "Entry Link", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env);
    const native = path.join(userHome, ".claude/skills/entry-link/SKILL.md");
    const moved = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-moved-entry-"));
    dirs.push(moved);
    fs.cpSync(path.join(home, "skills", "entry-link"), moved, { recursive: true });
    fs.rmSync(path.join(home, "skills", "entry-link"), { recursive: true });
    if (!dirLink(moved, path.join(home, "skills", "entry-link"))) return;
    await expect(runSkillRemoveCommand(r, "entry-link", { scope: "global", dryRun: false, yes: true }, makeDeps().deps, env)).rejects.toThrow(/outside the configured Poimen home|not a plain directory/);
    expect(fs.existsSync(native)).toBe(true);
    expect(fs.existsSync(path.join(moved, "skill.yaml"))).toBe(true);
  });
});

// Re-review 4: enabling Codex must never change the invocation policy of a foreign Codex
// skill that happens to share an ID with a Poimen skill.
describe("Codex policy reconciliation respects foreign skills", () => {
  it("leaves a foreign same-ID Codex skill's explicit-only policy untouched when Codex is enabled", async () => {
    const r = repo();
    const { env } = isolatedHome();
    await configureClaude(r);
    const src = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-skill-src-"));
    dirs.push(src);
    writeSkillFixture(src);
    expect(await runSkillAddCommand(r, { scope: "project", path: src, name: "Release Helper", dryRun: false, yes: true, allowModelInvocation: true } as any, makeDeps().deps, noPrompts, env)).toBe(0);
    const foreignDir = path.join(r, ".agents", "skills", "release-helper");
    fs.mkdirSync(path.join(foreignDir, "agents"), { recursive: true });
    fs.writeFileSync(path.join(foreignDir, "SKILL.md"), "---\nname: release-helper\ndescription: someone else's skill\n---\nForeign.\n");
    const policy = path.join(foreignDir, "agents", "openai.yaml");
    fs.writeFileSync(policy, "policy:\n  allow_implicit_invocation: false\n");
    expect(await runConfigCommand(r, { agent: ["claude-code", "codex"], dryRun: false, yes: true }, makeDeps().deps)).toBe(0);
    expect(fs.readFileSync(policy, "utf8")).toContain("allow_implicit_invocation: false");
    expect(fs.readFileSync(path.join(foreignDir, "SKILL.md"), "utf8")).toContain("Foreign.");

    await expect(runSkillAddCommand(r, {
      scope: "project", path: src, name: "Release Helper", dryRun: false, yes: true,
      allowModelInvocation: true,
    } as any, makeDeps().deps, noPrompts, env)).rejects.toThrow(/native skill folder is not owned by Poimen/);
    expect(fs.readFileSync(policy, "utf8")).toBe("policy:\n  allow_implicit_invocation: false\n");
    expect(fs.readFileSync(path.join(foreignDir, "SKILL.md"), "utf8")).toContain("Foreign.");
  });
});
