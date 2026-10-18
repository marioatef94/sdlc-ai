import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { makeDeps, makeRepo, cleanup, snapshot, snapshotsEqual } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { resolvePoimenReadiness } from "../../src/readiness/resolver.js";
import { renderPoimenStatus } from "../../src/ui/views/status.js";
import { discoverUpgradeWorkspaces, runUpgradeCommand } from "../../src/commands/upgrade-command.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

async function configured(root: string): Promise<void> {
  const { deps } = makeDeps();
  const status = await runConfigCommand(root, { agent: ["claude-code"], repoId: "upgrade-test", dryRun: false, yes: true }, deps);
  expect(status).toBe(0);
}

function setOldVersion(root: string, version = "0.1.0-beta.0"): void {
  const manifest = path.join(root, ".poimen", "manifest.yaml");
  const doc = parseYaml(fs.readFileSync(manifest, "utf8"));
  doc.engine.cli_version = version;
  fs.writeFileSync(manifest, stringifyYaml(doc));
}

describe("workspace upgrade safety", () => {
  it("does not claim to find arbitrary directories", async () => {
    const parent = makeRepo(); dirs.push(parent);
    const repo = path.join(parent, "first");
    fs.mkdirSync(repo);
    await configured(repo);
    expect(discoverUpgradeWorkspaces(repo).some(item => item.root === fs.realpathSync(repo))).toBe(true);
  });

  it("dry-run is read-only and displays the existing workspace version", async () => {
    const repo = makeRepo(); dirs.push(repo);
    await configured(repo);
    setOldVersion(repo);
    const before = snapshot(repo);
    const { deps, output } = makeDeps({ isInteractive: () => false });
    expect(await runUpgradeCommand(repo, { workspace: repo, dryRun: true }, deps)).toBe(0);
    expect(output.join("\n")).toContain("0.1.0-beta.0");
    expect(snapshotsEqual(before, snapshot(repo))).toBe(true);
  });

  it("upgrades an explicitly chosen workspace but keeps application files", async () => {
    const repo = makeRepo(); dirs.push(repo);
    await configured(repo);
    setOldVersion(repo);
    fs.writeFileSync(path.join(repo, "user-code.txt"), "retain this");
    const { deps } = makeDeps({ isInteractive: () => false });
    expect(await runUpgradeCommand(repo, { workspace: repo, yes: true }, deps)).toBe(0);
    expect(fs.readFileSync(path.join(repo, "user-code.txt"), "utf8")).toBe("retain this");
    const updated = parseYaml(fs.readFileSync(path.join(repo, ".poimen", "manifest.yaml"), "utf8"));
    expect(updated.engine.cli_version).not.toBe("0.1.0-beta.0");
  });

  it("rejects unscoped --yes without modifying workspaces", async () => {
    const repo = makeRepo(); dirs.push(repo);
    await configured(repo);
    const before = snapshot(repo);
    const { deps } = makeDeps();
    expect(await runUpgradeCommand(repo, { yes: true }, deps)).toBe(1);
    expect(snapshotsEqual(before, snapshot(repo))).toBe(true);
  });
  it("blocks newer prerelease builds instead of downgrading them", async () => {
    const repo = makeRepo(); dirs.push(repo);
    await configured(repo);
    setOldVersion(repo, "0.1.0-beta.2");
    const before = snapshot(repo);
    const { deps, output } = makeDeps({ isInteractive: () => false });
    expect(await runUpgradeCommand(repo, { workspace: repo, yes: true }, deps)).toBe(1);
    expect(output.join("\n")).toContain("newer");
    expect(snapshotsEqual(before, snapshot(repo))).toBe(true);
  });

  it("does not label equal-precedence build metadata as outdated", async () => {
    const repo = makeRepo(); dirs.push(repo);
    await configured(repo);
    setOldVersion(repo, "0.1.0-beta.1+build.9");
    const { deps, output } = makeDeps({ isInteractive: () => false });
    expect(await runUpgradeCommand(repo, { workspace: repo, dryRun: true }, deps)).toBe(0);
    expect(output.join("\n")).toContain("(current)");
  });

  it("--root does not scan the caller's workspace outside the selected directory", async () => {
    const parent = makeRepo(); dirs.push(parent);
    const outside = path.join(parent, "outside");
    const scanRoot = path.join(parent, "scan");
    const inside = path.join(scanRoot, "inside");
    fs.mkdirSync(outside, { recursive: true });
    fs.mkdirSync(inside, { recursive: true });
    await configured(outside);
    await configured(inside);
    const matches = discoverUpgradeWorkspaces(outside, scanRoot);
    expect(matches.map(item => item.root)).toEqual([fs.realpathSync(inside)]);
  });

  it("previews the full selected batch before the one confirmation", async () => {
    const parent = makeRepo(); dirs.push(parent);
    const first = path.join(parent, "a");
    const second = path.join(parent, "b");
    fs.mkdirSync(first);
    fs.mkdirSync(second);
    await configured(first);
    await configured(second);
    setOldVersion(first);
    setOldVersion(second);
    let confirmations = 0;
    const { deps, output } = makeDeps({
      isInteractive: () => true,
      confirm: async () => {
        confirmations++;
        expect(output.join("\n")).toContain("Workspace: " + fs.realpathSync(first));
        expect(output.join("\n")).toContain("Workspace: " + fs.realpathSync(second));
        return false;
      },
    });
    const beforeFirst = snapshot(first), beforeSecond = snapshot(second);
    expect(await runUpgradeCommand(first, { root: parent, all: true }, deps)).toBe(0);
    expect(confirmations).toBe(1);
    expect(snapshotsEqual(beforeFirst, snapshot(first))).toBe(true);
    expect(snapshotsEqual(beforeSecond, snapshot(second))).toBe(true);
  });

  it("blocks the entire batch if one selected workspace has an invalid plan", async () => {
    const parent = makeRepo(); dirs.push(parent);
    const first = path.join(parent, "a");
    const second = path.join(parent, "b");
    fs.mkdirSync(first);
    fs.mkdirSync(second);
    await configured(first);
    await configured(second);
    setOldVersion(first);
    setOldVersion(second);
    const manifest = path.join(second, ".poimen-local", "config.yaml");
    fs.writeFileSync(manifest, "not: [valid yaml");
    const before = snapshot(first);
    const { deps, errors } = makeDeps({ isInteractive: () => false });
    expect(await runUpgradeCommand(first, { root: parent, all: true, yes: true }, deps)).toBe(1);
    expect(errors.join("\n")).toContain("BLOCKED");
    expect(snapshotsEqual(before, snapshot(first))).toBe(true);
  });

  it("upgrades a previous workspace and displays integrations without duplicate rows", async () => {
    const repo = makeRepo(); dirs.push(repo);
    await configured(repo);
    setOldVersion(repo);
    const localFile = path.join(repo, ".poimen-local", "config.yaml");
    const localBefore = fs.readFileSync(localFile, "utf8");
    const { deps, output } = makeDeps({ isInteractive: () => false });
    expect(await runUpgradeCommand(repo, { workspace: repo, dryRun: true }, deps)).toBe(0);
    expect(output.join("\n")).toContain("Preview:");
    expect(fs.readFileSync(localFile, "utf8")).toBe(localBefore);
    expect(await runUpgradeCommand(repo, { workspace: repo, yes: true }, deps)).toBe(0);
    const report = resolvePoimenReadiness(repo);
    report.integrationReadiness = [
      { id: "atlassian", agent: "Claude", status: "verified" },
      { id: "atlassian", agent: "Codex", status: "pending" },
      { id: "github", agent: "Claude", status: "not-configured" },
      { id: "github", agent: "Codex", status: "pending" },
    ];
    const statusLines: string[] = [];
    renderPoimenStatus(report, line => statusLines.push(line));
    const statusText = statusLines.join("\n");
    expect(statusText).toContain("NATIVE INTEGRATIONS");
    expect(statusLines.filter(line => /^atlassian\s/.test(line))).toHaveLength(1);
    expect(statusLines.filter(line => /^github\s/.test(line))).toHaveLength(1);
    expect(statusText).toContain("1/2");
    expect(statusText).toContain("poimen integration status");
  });

  it("retires the old generated knowledge command during a reviewed workspace upgrade", async () => {
    const root = makeRepo(); dirs.push(root);
    await configured(root);
    setOldVersion(root);
    const legacy = path.join(root, ".claude", "skills", "poimen-workspace-knowledge", "SKILL.md");
    fs.mkdirSync(path.dirname(legacy), { recursive: true });
    fs.writeFileSync(legacy, "<!-- poimen:generated source=.poimen/workflows/workspace-knowledge.md renderer=claude-code/workflow-rendering -->\n");
    const current = path.join(root, ".claude", "skills", "poimen-knowledge", "SKILL.md");
    expect(fs.existsSync(current)).toBe(true);
    const { deps, output } = makeDeps({ isInteractive: () => false });
    expect(await runUpgradeCommand(root, { workspace: root, dryRun: true }, deps)).toBe(0);
    expect(fs.existsSync(legacy)).toBe(true);
    expect(output.join("\n")).toContain("DELETE .claude/skills/poimen-workspace-knowledge/SKILL.md");
    expect(await runUpgradeCommand(root, { workspace: root, yes: true }, deps)).toBe(0);
    expect(fs.existsSync(legacy)).toBe(false);
    expect(fs.existsSync(current)).toBe(true);
  });

  it("blocks a legacy knowledge command changed by the user without deleting anything", async () => {
    const root = makeRepo(); dirs.push(root);
    await configured(root);
    const legacy = path.join(root, ".claude", "skills", "poimen-workspace-knowledge", "SKILL.md");
    fs.mkdirSync(path.dirname(legacy), { recursive: true });
    fs.writeFileSync(legacy, "# My custom skill, not Poimen generated\n");
    const before = snapshot(root);
    const { deps, errors } = makeDeps({ isInteractive: () => false });
    expect(await runUpgradeCommand(root, { workspace: root, yes: true }, deps)).toBe(1);
    expect(errors.join("\n")).toContain("BLOCKED");
    expect(errors.join("\n")).toContain("CONFLICT .claude/skills/poimen-workspace-knowledge/SKILL.md");
    expect(errors.join("\n")).toContain("refusing to delete");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

});
