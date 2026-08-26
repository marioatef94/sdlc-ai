import { describe, expect, it, afterEach } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { cleanup, makeDeps, makeRepo, snapshot, snapshotsEqual } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { buildNamespaceContext, validateNamespaceId, RESERVED_NAMESPACES, deriveDisplayName, withTaskStorage } from "../../src/framework/namespace.js";
import { taskPath } from "../../src/framework/paths.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) cleanup(dirs.pop()!);
});

function repo(): string {
  const r = makeRepo();
  dirs.push(r);
  return r;
}

async function applyConfig(r: string, overrides: Record<string, unknown> = {}, namespace?: string) {
  const t = makeDeps(overrides);
  const code = await runConfigCommand(r, { agent: ["claude-code"], dryRun: false, yes: false, namespace }, t.deps);
  return { code, ...t };
}

describe("namespace validation", () => {
  it("resolves one canonical task root from namespace and operating identity", () => {
    const standalone = buildNamespaceContext("poimen");
    expect(taskPath(standalone)).toBe(".poimen-project/tasks");
    expect(taskPath(standalone, "EXAMPLE-123/manifest.yaml")).toBe(".poimen-project/tasks/EXAMPLE-123/manifest.yaml");
    expect(withTaskStorage(standalone, { mode: "workspace", workspaceRole: "root" }).tasksDir).toBe(".poimen-local/tasks");
    expect(withTaskStorage(buildNamespaceContext("acme"), { mode: "workspace", workspaceRole: "root" }).tasksDir).toBe(".acme-local/tasks");
  });

  it("accepts lower-case kebab-case", () => {
    expect(() => validateNamespaceId("acme")).not.toThrow();
    expect(() => validateNamespaceId("acme-corp")).not.toThrow();
    expect(() => validateNamespaceId("poimen")).not.toThrow();
  });

  it("rejects uppercase, spaces, dots, slashes, and traversal", () => {
    expect(() => validateNamespaceId("Acme")).toThrow();
    expect(() => validateNamespaceId("kon ovo")).toThrow();
    expect(() => validateNamespaceId("acme.io")).toThrow();
    expect(() => validateNamespaceId("acme/x")).toThrow();
    expect(() => validateNamespaceId("../acme")).toThrow();
  });

  it("rejects leading/trailing hyphens and consecutive hyphens", () => {
    expect(() => validateNamespaceId("-acme")).toThrow();
    expect(() => validateNamespaceId("acme-")).toThrow();
    expect(() => validateNamespaceId("kon--ovo")).toThrow();
  });

  it("rejects single-character ids (below the 2-32 length bound)", () => {
    expect(() => validateNamespaceId("k")).toThrow();
  });

  it("rejects a defined reserved-name list", () => {
    expect(RESERVED_NAMESPACES.size).toBeGreaterThan(0);
    for (const reserved of ["claude", "codex", "openai", "antigravity", "google", "git", "src", "node-modules"]) {
      expect(RESERVED_NAMESPACES.has(reserved)).toBe(true);
      expect(() => validateNamespaceId(reserved)).toThrow();
    }
  });

  it("derives a deterministic display name from the slug", () => {
    expect(deriveDisplayName("acme")).toBe("Acme");
    expect(deriveDisplayName("acme-corp")).toBe("Acme Corp");
  });
});

describe("default namespace", () => {
  it("poimen config --agent claude-code produces .poimen/ .poimen-project/ .poimen-local/ and poimen-* skills", async () => {
    const r = repo();
    const { code } = await applyConfig(r);
    expect(code).toBe(0);
    expect(fs.existsSync(path.join(r, ".poimen", "manifest.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".poimen-project", "project.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".poimen-local", "config.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".claude", "skills", "poimen-plan", "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".claude", "skills", "poimen-tasks", "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".claude", "skills", "poimen-config", "SKILL.md"))).toBe(true);

    const manifest = parseYaml(fs.readFileSync(path.join(r, ".poimen", "manifest.yaml"), "utf8"));
    expect(manifest.engine.id).toBe("poimen");
    expect(manifest.namespace.id).toBe("poimen");
    expect(manifest.namespace.display_name).toBe("Poimen");
    expect(manifest.namespace.locked).toBe(true);
    expect(manifest.paths).toEqual({ runtime: ".poimen", project: ".poimen-project", local: ".poimen-local", tasks: ".poimen-local/tasks" });
    expect(manifest.commands.skill_prefix).toBe("poimen");

    const proj = parseYaml(fs.readFileSync(path.join(r, ".poimen-project", "project.yaml"), "utf8"));
    expect(proj.namespace).toEqual({ id: "poimen", display_name: "Poimen" });
  });
});

describe("custom namespace", () => {
  it("poimen config --agent claude-code --namespace acme produces .acme/ .acme-project/ .acme-local/ and acme-* skills", async () => {
    const r = repo();
    const { code } = await applyConfig(r, {}, "acme");
    expect(code).toBe(0);
    expect(fs.existsSync(path.join(r, ".acme", "manifest.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".acme-project", "project.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".acme-local", "config.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".claude", "skills", "acme-plan", "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".claude", "skills", "acme-tasks", "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".claude", "skills", "acme-config", "SKILL.md"))).toBe(true);
    // Old-style default paths must not exist alongside a custom namespace.
    expect(fs.existsSync(path.join(r, ".poimen"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".poimen-project"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".poimen-local"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".claude", "skills", "poimen-plan"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".claude", "skills", "poimen-tasks"))).toBe(false);

    const manifest = parseYaml(fs.readFileSync(path.join(r, ".acme", "manifest.yaml"), "utf8"));
    expect(manifest.engine.id).toBe("poimen"); // engine identity stays machine-readable regardless of namespace
    expect(manifest.namespace).toEqual({ id: "acme", display_name: "Acme", locked: true });
    expect(manifest.paths).toEqual({ runtime: ".acme", project: ".acme-project", local: ".acme-local", tasks: ".acme-local/tasks" });
    expect(manifest.commands.skill_prefix).toBe("acme");
  });
});

describe("task history storage", () => {
  it("defaults to local for standalone mode", async () => {
    const r = repo();
    const { code } = await applyConfig(r, {}, "acme");
    expect(code).toBe(0);
    const manifest = parseYaml(fs.readFileSync(path.join(r, ".acme", "manifest.yaml"), "utf8"));
    expect(manifest.paths.tasks).toBe(".acme-local/tasks");
    expect(fs.existsSync(path.join(r, ".acme-local"))).toBe(true);
  });

  it("--task-history tracked opts a standalone repo into the tracked project directory", async () => {
    const r = repo();
    const t = makeDeps();
    const code = await runConfigCommand(r, { agent: ["claude-code"], dryRun: false, yes: false, namespace: "acme", taskHistory: "tracked" }, t.deps);
    expect(code).toBe(0);
    const manifest = parseYaml(fs.readFileSync(path.join(r, ".acme", "manifest.yaml"), "utf8"));
    expect(manifest.paths.tasks).toBe(".acme-project/tasks");
  });

  it("rejects an invalid --task-history value", async () => {
    const r = repo();
    const t = makeDeps();
    await expect(runConfigCommand(r, { agent: ["claude-code"], dryRun: false, yes: false, namespace: "acme", taskHistory: "cloud" }, t.deps))
      .rejects.toThrow(/Invalid task history storage "cloud"/);
  });

  it("changing task history storage after first configuration fails with zero writes", async () => {
    const r = repo();
    await applyConfig(r, {}, "acme"); // defaults to local
    const before = snapshot(r);
    const t = makeDeps();
    await expect(runConfigCommand(r, { agent: ["claude-code"], dryRun: false, yes: false, namespace: "acme", taskHistory: "tracked" }, t.deps))
      .rejects.toThrow(/task history storage is already set to "local"/);
    expect(snapshotsEqual(before, snapshot(r))).toBe(true);
  });

  it("re-running configuration without --task-history preserves the locked local choice", async () => {
    const r = repo();
    await applyConfig(r, {}, "acme");
    const { code } = await applyConfig(r, {}, "acme");
    expect(code).toBe(0);
    const manifest = parseYaml(fs.readFileSync(path.join(r, ".acme", "manifest.yaml"), "utf8"));
    expect(manifest.paths.tasks).toBe(".acme-local/tasks");
  });

  it("ignores --task-history for workspace mode, which is always local", async () => {
    const r = repo();
    const t = makeDeps();
    const code = await runConfigCommand(r, {
      agent: ["claude-code"], dryRun: false, yes: false, namespace: "acme",
      mode: "workspace", workspaceRole: "root", repoId: "control", workspaceId: "example-workspace-group",
      taskHistory: "tracked",
    }, t.deps);
    expect(code).toBe(0);
    const manifest = parseYaml(fs.readFileSync(path.join(r, ".acme", "manifest.yaml"), "utf8"));
    expect(manifest.paths.tasks).toBe(".acme-local/tasks");
  });
});

describe("namespace locking", () => {
  it("config with a different namespace after first configuration fails with zero writes", async () => {
    const r = repo();
    await applyConfig(r, {}, "acme");
    const before = snapshot(r);
    const { code, errors } = await applyConfig(r, {}, "widget");
    expect(code).toBe(1);
    const text = errors.join("\n");
    expect(text).toContain('This repo is configured with namespace "acme"');
    expect(text).toContain("Changing the namespace after first configuration is not supported");
    expect(text).toContain("a dedicated namespace migration workflow is required.");
    expect(text).toContain("No files were changed.");
    expect(snapshotsEqual(before, snapshot(r))).toBe(true);
  });

  it("config with the same namespace again is an idempotent assertion", async () => {
    const r = repo();
    await applyConfig(r, {}, "acme");
    const after = snapshot(r);
    const { code, output } = await applyConfig(r, {}, "acme");
    expect(code).toBe(0);
    expect(output.join("\n")).toContain("already match. No changes required.");
    expect(snapshotsEqual(after, snapshot(r))).toBe(true);
  });

  it("config with no --namespace after first configuration uses the locked value", async () => {
    const r = repo();
    await applyConfig(r, {}, "acme");
    const after = snapshot(r);
    const { code, output } = await applyConfig(r); // no --namespace
    expect(code).toBe(0);
    expect(output.join("\n")).toContain('namespace "acme"');
    expect(snapshotsEqual(after, snapshot(r))).toBe(true);
  });

  it("reads a legacy manifest without paths.tasks and reconciles the canonical task root", async () => {
    const r = repo();
    // First apply as "tracked" so every rendered file already agrees with the storage this
    // manifest predates; only the tasks: field itself is stripped to simulate an older CLI.
    const t = makeDeps();
    await runConfigCommand(r, { agent: ["claude-code"], dryRun: false, yes: false, namespace: "acme", taskHistory: "tracked" }, t.deps);
    const manifestPath = path.join(r, ".acme/manifest.yaml");
    const legacy = fs.readFileSync(manifestPath, "utf8").replace(/^\s+tasks: .*\r?\n/m, "");
    fs.writeFileSync(manifestPath, legacy);

    const { code } = await applyConfig(r);
    expect(code).toBe(0);
    const reconciled = parseYaml(fs.readFileSync(manifestPath, "utf8"));
    expect(reconciled.paths.tasks).toBe(".acme-project/tasks");
  });

  it("a manifest/path mismatch is treated as a conflict", async () => {
    const r = repo();
    await applyConfig(r, {}, "acme");
    // Manually corrupt: manifest still says "acme" but the runtime dir moved.
    fs.renameSync(path.join(r, ".acme"), path.join(r, ".acme-moved"));
    fs.mkdirSync(path.join(r, ".acme"));
    fs.cpSync(path.join(r, ".acme-moved", "manifest.yaml"), path.join(r, ".acme", "manifest.yaml"));
    // Now edit the manifest in place to declare a namespace id that doesn't match its own directory.
    const manifestPath = path.join(r, ".acme", "manifest.yaml");
    const text = fs.readFileSync(manifestPath, "utf8").replace(/id: acme/, "id: mismatched");
    fs.writeFileSync(manifestPath, text);
    const { code, errors } = await applyConfig(r);
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("Namespace conflict");
  });

  it("multiple valid runtime manifests are rejected as a conflict", async () => {
    const r = repo();
    await applyConfig(r, {}, "acme");
    fs.cpSync(path.join(r, ".acme"), path.join(r, ".poimen"), { recursive: true });
    const manifestPath = path.join(r, ".poimen", "manifest.yaml");
    fs.writeFileSync(manifestPath, fs.readFileSync(manifestPath, "utf8").replace(/acme/g, "poimen"));
    const { code, errors } = await applyConfig(r);
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("Namespace conflict");
    expect(errors.join("\n")).toContain("Multiple runtime manifests");
  });

  it("an invalid --namespace fails before any write", async () => {
    const r = repo();
    const before = snapshot(r);
    const t = makeDeps();
    await expect(
      runConfigCommand(r, { agent: ["claude-code"], dryRun: false, yes: false, namespace: "Not Valid" }, t.deps),
    ).rejects.toThrow(/Invalid namespace/);
    expect(snapshotsEqual(before, snapshot(r))).toBe(true);
  });
});

describe("namespace rendering", () => {
  it("no .poimen-project or /poimen-* user-facing references remain for a custom namespace, and no unresolved tokens remain", async () => {
    const r = repo();
    await applyConfig(r, {}, "acme");
    const files = [
      "AGENTS.md",
      "CLAUDE.md",
      ".gitignore",
      ".acme-project/project.yaml",
      ".acme-project/guardrails.md",
      ".acme-local/config.yaml",
      ".acme/manifest.yaml",
      ".claude/skills/acme-plan/SKILL.md",
      ".claude/agents/integrations/integration-agent.md",
    ];
    for (const f of files) {
      const content = fs.readFileSync(path.join(r, f), "utf8");
      expect(content, `${f} must not reference .poimen-project`).not.toContain(".poimen-project");
      expect(content, `${f} must not reference /poimen-`).not.toMatch(/\/poimen-[a-z]/);
      expect(content, `${f} must not contain unresolved template tokens`).not.toMatch(/\{\{[a-zA-Z0-9_.]+\}\}/);
    }
  });

  it("AGENTS.md and CLAUDE.md use the custom display name", async () => {
    const r = repo();
    await applyConfig(r, {}, "acme");
    const agents = fs.readFileSync(path.join(r, "AGENTS.md"), "utf8");
    expect(agents).toContain("Acme");
    expect(agents).toContain("<!-- acme:managed:start -->");
    const claude = fs.readFileSync(path.join(r, "CLAUDE.md"), "utf8");
    expect(claude).toContain("<!-- acme:managed:start -->");
  });

  it(".claude stays unchanged as the native Claude directory", async () => {
    const r = repo();
    await applyConfig(r, {}, "acme");
    expect(fs.existsSync(path.join(r, ".claude"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".claude", "settings.json"))).toBe(true);
  });

  it("engine provenance remains machine-readable regardless of namespace", async () => {
    const r = repo();
    await applyConfig(r, {}, "acme");
    const skill = fs.readFileSync(path.join(r, ".claude/skills/acme-plan/SKILL.md"), "utf8");
    expect(skill).toContain("poimen:generated");
    const proj = parseYaml(fs.readFileSync(path.join(r, ".acme-project/project.yaml"), "utf8"));
    expect(proj.poimen.framework_version).toBeTruthy();
  });

  it("the gitignore managed section ignores the dynamic local directory", async () => {
    const r = repo();
    await applyConfig(r, {}, "acme");
    const gitignore = fs.readFileSync(path.join(r, ".gitignore"), "utf8");
    expect(gitignore).toContain(".acme-local/");
    expect(gitignore).not.toContain(".poimen-local");
  });

  it("repeated config produces no diff", async () => {
    const r = repo();
    await applyConfig(r, {}, "acme");
    const after = snapshot(r);
    const cfg2 = await applyConfig(r, {}, "acme");
    expect(cfg2.code).toBe(0);
    expect(snapshotsEqual(after, snapshot(r))).toBe(true);
  });

  it("the runtime snapshot carries governance/guardrails/roles content used by generated skills", async () => {
    const r = repo();
    await applyConfig(r, {}, "acme");
    expect(fs.existsSync(path.join(r, ".acme", "governance", "lifecycle.md"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".acme", "guardrails", "catalog.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".acme", "roles", "senior-engineer.md"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".acme", "roles", "ui-ux-designer.md"))).toBe(true);
    // Runtime contracts include shared catalogs and only the selected adapter.
    expect(fs.existsSync(path.join(r, ".acme", "adapters", "catalog.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".acme", "adapters", "claude-code", "adapter.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".acme", "adapters", "codex"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".acme", "integrations", "catalog.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".acme", "conformance"))).toBe(false);
  });
});
