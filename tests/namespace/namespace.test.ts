import { describe, expect, it, afterEach } from "vitest";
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
    expect(taskPath(standalone, "IGNITE-739/manifest.yaml")).toBe(".poimen-project/tasks/IGNITE-739/manifest.yaml");
    expect(withTaskStorage(standalone, { mode: "workspace", workspaceRole: "root" }).tasksDir).toBe(".poimen-local/tasks");
    expect(withTaskStorage(buildNamespaceContext("konovo"), { mode: "workspace", workspaceRole: "root" }).tasksDir).toBe(".konovo-local/tasks");
  });

  it("accepts lower-case kebab-case", () => {
    expect(() => validateNamespaceId("konovo")).not.toThrow();
    expect(() => validateNamespaceId("acme-corp")).not.toThrow();
    expect(() => validateNamespaceId("poimen")).not.toThrow();
  });

  it("rejects uppercase, spaces, dots, slashes, and traversal", () => {
    expect(() => validateNamespaceId("Konovo")).toThrow();
    expect(() => validateNamespaceId("kon ovo")).toThrow();
    expect(() => validateNamespaceId("konovo.io")).toThrow();
    expect(() => validateNamespaceId("konovo/x")).toThrow();
    expect(() => validateNamespaceId("../konovo")).toThrow();
  });

  it("rejects leading/trailing hyphens and consecutive hyphens", () => {
    expect(() => validateNamespaceId("-konovo")).toThrow();
    expect(() => validateNamespaceId("konovo-")).toThrow();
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
    expect(deriveDisplayName("konovo")).toBe("Konovo");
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
    expect(manifest.paths).toEqual({ runtime: ".poimen", project: ".poimen-project", local: ".poimen-local", tasks: ".poimen-project/tasks" });
    expect(manifest.commands.skill_prefix).toBe("poimen");

    const proj = parseYaml(fs.readFileSync(path.join(r, ".poimen-project", "project.yaml"), "utf8"));
    expect(proj.namespace).toEqual({ id: "poimen", display_name: "Poimen" });
  });
});

describe("custom namespace", () => {
  it("poimen config --agent claude-code --namespace konovo produces .konovo/ .konovo-project/ .konovo-local/ and konovo-* skills", async () => {
    const r = repo();
    const { code } = await applyConfig(r, {}, "konovo");
    expect(code).toBe(0);
    expect(fs.existsSync(path.join(r, ".konovo", "manifest.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".konovo-project", "project.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".konovo-local", "config.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".claude", "skills", "konovo-plan", "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".claude", "skills", "konovo-tasks", "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".claude", "skills", "konovo-config", "SKILL.md"))).toBe(true);
    // Old-style default paths must not exist alongside a custom namespace.
    expect(fs.existsSync(path.join(r, ".poimen"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".poimen-project"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".poimen-local"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".claude", "skills", "poimen-plan"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".claude", "skills", "poimen-tasks"))).toBe(false);

    const manifest = parseYaml(fs.readFileSync(path.join(r, ".konovo", "manifest.yaml"), "utf8"));
    expect(manifest.engine.id).toBe("poimen"); // engine identity stays machine-readable regardless of namespace
    expect(manifest.namespace).toEqual({ id: "konovo", display_name: "Konovo", locked: true });
    expect(manifest.paths).toEqual({ runtime: ".konovo", project: ".konovo-project", local: ".konovo-local", tasks: ".konovo-project/tasks" });
    expect(manifest.commands.skill_prefix).toBe("konovo");
  });
});

describe("namespace locking", () => {
  it("config with a different namespace after first configuration fails with zero writes", async () => {
    const r = repo();
    await applyConfig(r, {}, "konovo");
    const before = snapshot(r);
    const { code, errors } = await applyConfig(r, {}, "acme");
    expect(code).toBe(1);
    const text = errors.join("\n");
    expect(text).toContain('This repo is configured with namespace "konovo"');
    expect(text).toContain("Changing the namespace after first configuration is not supported");
    expect(text).toContain("a dedicated namespace migration workflow is required.");
    expect(text).toContain("No files were changed.");
    expect(snapshotsEqual(before, snapshot(r))).toBe(true);
  });

  it("config with the same namespace again is an idempotent assertion", async () => {
    const r = repo();
    await applyConfig(r, {}, "konovo");
    const after = snapshot(r);
    const { code, output } = await applyConfig(r, {}, "konovo");
    expect(code).toBe(0);
    expect(output.join("\n")).toContain("already match. No changes required.");
    expect(snapshotsEqual(after, snapshot(r))).toBe(true);
  });

  it("config with no --namespace after first configuration uses the locked value", async () => {
    const r = repo();
    await applyConfig(r, {}, "konovo");
    const after = snapshot(r);
    const { code, output } = await applyConfig(r); // no --namespace
    expect(code).toBe(0);
    expect(output.join("\n")).toContain('namespace "konovo"');
    expect(snapshotsEqual(after, snapshot(r))).toBe(true);
  });

  it("reads a legacy manifest without paths.tasks and reconciles the canonical task root", async () => {
    const r = repo();
    await applyConfig(r, {}, "konovo");
    const manifestPath = path.join(r, ".konovo/manifest.yaml");
    const legacy = fs.readFileSync(manifestPath, "utf8").replace(/^\s+tasks: .*\r?\n/m, "");
    fs.writeFileSync(manifestPath, legacy);

    const { code } = await applyConfig(r);
    expect(code).toBe(0);
    const reconciled = parseYaml(fs.readFileSync(manifestPath, "utf8"));
    expect(reconciled.paths.tasks).toBe(".konovo-project/tasks");
  });

  it("a manifest/path mismatch is treated as a conflict", async () => {
    const r = repo();
    await applyConfig(r, {}, "konovo");
    // Manually corrupt: manifest still says "konovo" but the runtime dir moved.
    fs.renameSync(path.join(r, ".konovo"), path.join(r, ".konovo-moved"));
    fs.mkdirSync(path.join(r, ".konovo"));
    fs.cpSync(path.join(r, ".konovo-moved", "manifest.yaml"), path.join(r, ".konovo", "manifest.yaml"));
    // Now edit the manifest in place to declare a namespace id that doesn't match its own directory.
    const manifestPath = path.join(r, ".konovo", "manifest.yaml");
    const text = fs.readFileSync(manifestPath, "utf8").replace(/id: konovo/, "id: mismatched");
    fs.writeFileSync(manifestPath, text);
    const { code, errors } = await applyConfig(r);
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("Namespace conflict");
  });

  it("multiple valid runtime manifests are rejected as a conflict", async () => {
    const r = repo();
    await applyConfig(r, {}, "konovo");
    fs.cpSync(path.join(r, ".konovo"), path.join(r, ".acme"), { recursive: true });
    const manifestPath = path.join(r, ".acme", "manifest.yaml");
    fs.writeFileSync(manifestPath, fs.readFileSync(manifestPath, "utf8").replace(/konovo/g, "acme"));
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
    await applyConfig(r, {}, "konovo");
    const files = [
      "AGENTS.md",
      "CLAUDE.md",
      ".gitignore",
      ".konovo-project/project.yaml",
      ".konovo-project/guardrails.md",
      ".konovo-local/config.yaml",
      ".konovo/manifest.yaml",
      ".claude/skills/konovo-plan/SKILL.md",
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
    await applyConfig(r, {}, "konovo");
    const agents = fs.readFileSync(path.join(r, "AGENTS.md"), "utf8");
    expect(agents).toContain("Konovo");
    expect(agents).toContain("<!-- konovo:managed:start -->");
    const claude = fs.readFileSync(path.join(r, "CLAUDE.md"), "utf8");
    expect(claude).toContain("<!-- konovo:managed:start -->");
  });

  it(".claude stays unchanged as the native Claude directory", async () => {
    const r = repo();
    await applyConfig(r, {}, "konovo");
    expect(fs.existsSync(path.join(r, ".claude"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".claude", "settings.json"))).toBe(true);
  });

  it("engine provenance remains machine-readable regardless of namespace", async () => {
    const r = repo();
    await applyConfig(r, {}, "konovo");
    const skill = fs.readFileSync(path.join(r, ".claude/skills/konovo-plan/SKILL.md"), "utf8");
    expect(skill).toContain("poimen:generated");
    const proj = parseYaml(fs.readFileSync(path.join(r, ".konovo-project/project.yaml"), "utf8"));
    expect(proj.poimen.framework_version).toBeTruthy();
  });

  it("the gitignore managed section ignores the dynamic local directory", async () => {
    const r = repo();
    await applyConfig(r, {}, "konovo");
    const gitignore = fs.readFileSync(path.join(r, ".gitignore"), "utf8");
    expect(gitignore).toContain(".konovo-local/");
    expect(gitignore).not.toContain(".poimen-local");
  });

  it("repeated config produces no diff", async () => {
    const r = repo();
    await applyConfig(r, {}, "konovo");
    const after = snapshot(r);
    const cfg2 = await applyConfig(r, {}, "konovo");
    expect(cfg2.code).toBe(0);
    expect(snapshotsEqual(after, snapshot(r))).toBe(true);
  });

  it("the runtime snapshot carries governance/guardrails/roles content used by generated skills", async () => {
    const r = repo();
    await applyConfig(r, {}, "konovo");
    expect(fs.existsSync(path.join(r, ".konovo", "governance", "lifecycle.md"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".konovo", "guardrails", "catalog.yaml"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".konovo", "roles", "senior-engineer.md"))).toBe(true);
    expect(fs.existsSync(path.join(r, ".konovo", "roles", "ui-ux-designer.md"))).toBe(true);
    // Never copies CLI-only or unselected-adapter/integration material.
    expect(fs.existsSync(path.join(r, ".konovo", "adapters"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".konovo", "integrations"))).toBe(false);
    expect(fs.existsSync(path.join(r, ".konovo", "conformance"))).toBe(false);
  });
});
