import { describe, expect, it, afterEach } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { cleanup, makeDeps, makeRepo, snapshot, snapshotsEqual } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { runInitCommand } from "../../src/commands/init-command.js";
import { discoverRepository } from "../../src/discovery/repository-discovery.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) cleanup(dirs.pop()!);
});

function repo(): string {
  const r = makeRepo();
  dirs.push(r);
  return r;
}

/** A configured repository (config applied with injected approval). */
async function configuredRepo(): Promise<string> {
  const r = repo();
  const { deps } = makeDeps();
  const code = await runConfigCommand(r, { agent: "claude-code", dryRun: false, yes: false }, deps);
  expect(code).toBe(0);
  return r;
}

async function runInit(r: string, opts: Partial<{ dryRun: boolean; refresh: boolean; yes: boolean }> = {}, depOverrides = {}) {
  const t = makeDeps(depOverrides);
  const code = await runInitCommand(r, { here: true, dryRun: false, refresh: false, yes: false, ...opts }, t.deps);
  return { code, ...t };
}

describe("poimen init", () => {
  it("missing configuration blocks init with the documented message and zero writes", async () => {
    const r = repo();
    const before = snapshot(r);
    const { code, errors } = await runInit(r);
    expect(code).toBe(1);
    const text = errors.join("\n");
    expect(text).toContain("Poimen is not configured for this repository.");
    expect(text).toContain("Run: poimen config --agent <claude-code|codex|gemini-cli|antigravity-cli|github-copilot>");
    expect(text).toContain("No files were changed.");
    expect(snapshotsEqual(before, snapshot(r))).toBe(true);
  });

  it("init never selects an agent (ai_agents unchanged)", async () => {
    const r = await configuredRepo();
    const beforeAgents = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8")).ai_agents;
    const { code } = await runInit(r);
    expect(code).toBe(0);
    const afterAgents = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8")).ai_agents;
    expect(afterAgents).toEqual(beforeAgents);
  });

  it("init never performs first-time materialization: missing native files block with direction to config", async () => {
    const r = await configuredRepo();
    fs.rmSync(path.join(r, ".claude", "skills", "poimen-plan", "SKILL.md"));
    const before = snapshot(r);
    const { code, errors } = await runInit(r);
    expect(code).toBe(1);
    const text = errors.join("\n");
    expect(text).toContain("Init never performs first-time materialization");
    expect(text).toContain("poimen config --agent claude-code");
    expect(snapshotsEqual(before, snapshot(r))).toBe(true);
  });

  it("init dry-run writes nothing (full snapshot identical)", async () => {
    const r = await configuredRepo();
    const before = snapshot(r);
    const { code, output } = await runInit(r, { dryRun: true });
    expect(code).toBe(0);
    expect(output.join("\n")).toContain("Dry run: no files were changed.");
    expect(snapshotsEqual(before, snapshot(r))).toBe(true);
  });

  it("repository discovery is deterministic", async () => {
    const r = await configuredRepo();
    fs.writeFileSync(path.join(r, "package.json"), JSON.stringify({ name: "x", scripts: { test: "vitest run" } }));
    fs.mkdirSync(path.join(r, "src"));
    const a = discoverRepository(r);
    const b = discoverRepository(r);
    expect(b).toEqual(a);
  });

  it("profile recommendation requires confirmation; declining does not block; confirming enables it", async () => {
    const r = await configuredRepo();
    fs.writeFileSync(path.join(r, "package.json"), JSON.stringify({ dependencies: { "aws-cdk-lib": "^2.0.0" } }));
    fs.writeFileSync(path.join(r, "tsconfig.json"), "{}");
    fs.writeFileSync(path.join(r, "cdk.json"), "{}");

    const declined = await runInit(r, {}, { confirm: async (msg: string) => !msg.includes("aws-typescript-cdk") });
    expect(declined.code).toBe(0);
    let proj = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8"));
    expect(proj.profiles.enabled).toEqual([]);
    expect(declined.output.join("\n")).toContain("Recommended technology profile: aws-typescript-cdk");

    // Second repo: confirm everything → profile enabled.
    const r2 = await configuredRepo();
    fs.writeFileSync(path.join(r2, "package.json"), JSON.stringify({ dependencies: { "aws-cdk-lib": "^2.0.0" } }));
    fs.writeFileSync(path.join(r2, "tsconfig.json"), "{}");
    fs.writeFileSync(path.join(r2, "cdk.json"), "{}");
    const confirmed = await runInit(r2, {}, { confirm: async () => true });
    expect(confirmed.code).toBe(0);
    proj = parseYaml(fs.readFileSync(path.join(r2, ".poimen-project/project.yaml"), "utf8"));
    expect(proj.profiles.enabled).toEqual(["aws-typescript-cdk"]);
  });

  it("generates draft knowledge with evidence-classified facts; onboarding becomes initialized-draft", async () => {
    const r = await configuredRepo();
    fs.writeFileSync(path.join(r, "package.json"), JSON.stringify({ name: "x", scripts: { test: "vitest run" } }));
    fs.mkdirSync(path.join(r, "src"));
    const { code } = await runInit(r);
    expect(code).toBe(0);
    for (const doc of ["index.md", "system/overview.md", "system/architecture.md"]) {
      const p = path.join(r, ".poimen-project", "knowledge", doc);
      expect(fs.existsSync(p), doc).toBe(true);
      expect(fs.readFileSync(p, "utf8")).toContain("draft");
    }
    const index = fs.readFileSync(path.join(r, ".poimen-project/knowledge/index.md"), "utf8");
    expect(index).toContain("Layout: feature-oriented");
    expect(index).toContain("None yet"); // service boundaries are never guessed by init
    const arch = fs.readFileSync(path.join(r, ".poimen-project/knowledge/system/architecture.md"), "utf8");
    expect(arch).toMatch(/CONFIRMED: .*source directory src\/.*evidence/);
    const overview = fs.readFileSync(path.join(r, ".poimen-project/knowledge/system/overview.md"), "utf8");
    expect(overview).toContain("UNKNOWN"); // business-domain knowledge is never invented
    const proj = parseYaml(fs.readFileSync(path.join(r, ".poimen-project/project.yaml"), "utf8"));
    expect(proj.onboarding.status).toBe("initialized-draft");
    expect(proj.onboarding.knowledge_status).toBe("draft");
  });

  it("knowledge index references resolve after apply", async () => {
    const r = await configuredRepo();
    await runInit(r);
    const index = fs.readFileSync(path.join(r, ".poimen-project/knowledge/index.md"), "utf8");
    const refs = [...index.matchAll(/`(\.poimen-project\/knowledge\/[^`]+?\.md)`/g)].map((m) => m[1]!);
    expect(refs.length).toBeGreaterThanOrEqual(2);
    for (const ref of refs) expect(fs.existsSync(path.join(r, ref)), ref).toBe(true);
  });

  it("existing approved knowledge is preserved, even with --refresh", async () => {
    const r = await configuredRepo();
    await runInit(r);
    const archPath = path.join(r, ".poimen-project/knowledge/system/architecture.md");
    const approved = "# Architecture: reviewed\n\nStatus: approved\n\nHuman-reviewed truth.\n";
    fs.writeFileSync(archPath, approved);
    const { code, output } = await runInit(r, { refresh: true });
    expect(code).toBe(0);
    expect(fs.readFileSync(archPath, "utf8")).toBe(approved);
    expect(output.join("\n")).toContain("approved knowledge is never silently replaced");
  });

  it("legacy flat knowledge layout is preserved and reconciled, never migrated silently", async () => {
    const r = await configuredRepo();
    // Simulate a repository initialized before feature-oriented knowledge.
    const kdir = path.join(r, ".poimen-project", "knowledge");
    fs.mkdirSync(kdir, { recursive: true });
    const legacyIndex = "# Repository knowledge index: legacy\n\n## Documents\n\n### architecture.md\n\n- Path: `.poimen-project/knowledge/architecture.md`\n- Status: draft\n";
    fs.writeFileSync(path.join(kdir, "index.md"), legacyIndex);
    fs.writeFileSync(path.join(kdir, "architecture.md"), "# Architecture: legacy\n\nStatus: draft\n");
    const { code } = await runInit(r);
    expect(code).toBe(0);
    // The legacy index is untouched; no feature-oriented tree is generated.
    expect(fs.readFileSync(path.join(kdir, "index.md"), "utf8")).toBe(legacyIndex);
    expect(fs.existsSync(path.join(kdir, "system"))).toBe(false);
    // Legacy concern documents still reconcile (missing ones are created as drafts).
    for (const doc of ["architecture.md", "testing.md", "operations.md", "domain.md"]) {
      expect(fs.existsSync(path.join(kdir, doc)), doc).toBe(true);
    }
  });

  it("a broken service tier (missing service index, broken refs, missing frontmatter) blocks init before any write", async () => {
    const r = await configuredRepo();
    await runInit(r);
    const svc = path.join(r, ".poimen-project", "knowledge", "services", "user-service");
    fs.mkdirSync(path.join(svc, "architecture"), { recursive: true });
    // Feature doc without frontmatter + no service index.
    fs.writeFileSync(path.join(svc, "architecture", "authentication.md"), "# Authentication\n\nNo frontmatter.\n");
    const before = snapshot(r);
    const { code, errors } = await runInit(r, { refresh: true });
    expect(code).toBe(1);
    const err = errors.join("\n");
    expect(err).toContain("service index missing");
    expect(err).toContain("aborted before any write");
    expect(snapshotsEqual(before, snapshot(r))).toBe(true);

    // Add the index with a broken ref and fix nothing else: still blocked, with precise reasons.
    fs.writeFileSync(
      path.join(svc, "index.md"),
      "# Service knowledge index: user-service\n\n### architecture/missing.md\n\n- Path: `.poimen-project/knowledge/services/user-service/architecture/missing.md`\n",
    );
    const second = await runInit(r, { refresh: true });
    expect(second.code).toBe(1);
    expect(second.errors.join("\n")).toContain("broken reference");
    expect(second.errors.join("\n")).toContain("missing feature-metadata frontmatter");
  });

  it("repeated init is idempotent: zero content changes", async () => {
    const r = await configuredRepo();
    await runInit(r);
    const after = snapshot(r);
    const again = await runInit(r);
    expect(again.code).toBe(0);
    expect(again.output.join("\n")).toContain("No changes required.");
    expect(snapshotsEqual(after, snapshot(r))).toBe(true);
  });

  it("init creates no lifecycle task", async () => {
    const r = await configuredRepo();
    await runInit(r);
    expect(fs.existsSync(path.join(r, ".poimen-project", "tasks"))).toBe(false);
  });

  it("non-interactive apply without --yes fails safely with zero writes", async () => {
    const r = await configuredRepo();
    const before = snapshot(r);
    const { code, errors } = await runInit(r, {}, { isInteractive: () => false });
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("not interactive");
    expect(snapshotsEqual(before, snapshot(r))).toBe(true);
  });
});
