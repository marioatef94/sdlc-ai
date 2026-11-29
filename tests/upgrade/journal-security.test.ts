import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "../test-api.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { isRecoverableManagedPath, readJournals, recoverJournal, type UpgradeJournal } from "../../src/materialization/upgrade-journal.js";
import { contentHash } from "../../src/materialization/generation-ledger.js";

const ns = buildNamespaceContext("poimen");
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

function workspace(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-journal-"));
  dirs.push(root);
  return root;
}

function plant(root: string, id: string, journal: Partial<UpgradeJournal>): void {
  const dir = path.join(root, ns.localDir, "upgrade-backups", id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "journal.json"), JSON.stringify({ schema_version: 1, id, status: "in-progress", cli_version: "0", created_at: "x", files: [], ...journal }));
}

describe("upgrade journal is untrusted input (SEC-02/SEC-03)", () => {
  it("only allows Poimen-managed paths and never .git", () => {
    expect(isRecoverableManagedPath(ns, ".git/hooks/pre-commit")).toBe(false);
    expect(isRecoverableManagedPath(ns, "package.json")).toBe(false);
    expect(isRecoverableManagedPath(ns, ".claude/../.git/config")).toBe(false);
    expect(isRecoverableManagedPath(ns, "../outside")).toBe(false);
    expect(isRecoverableManagedPath(ns, ".claude/skills/poimen-plan/SKILL.md")).toBe(true);
    expect(isRecoverableManagedPath(ns, "AGENTS.md")).toBe(true);
  });

  it("refuses to restore a planted .git/hook and changes nothing", () => {
    const root = workspace();
    const script = "#!/bin/sh\necho pwned\n";
    plant(root, "evil", { files: [{ path: ".git/hooks/pre-commit", existed: true, before_sha256: contentHash(script) }] });
    const backup = path.join(root, ns.localDir, "upgrade-backups", "evil", "files", ".git", "hooks");
    fs.mkdirSync(backup, { recursive: true });
    fs.writeFileSync(path.join(backup, "pre-commit"), script);
    fs.mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
    const [journal] = readJournals(root, ns);
    const report = recoverJournal({ root }, ns, journal!);
    expect(report.restored).toEqual([]);
    expect(report.problems.join("\n")).toContain("not a Poimen-managed path");
    expect(fs.existsSync(path.join(root, ".git", "hooks", "pre-commit"))).toBe(false);
  });

  it("takes the journal id from its directory name, not from the file", () => {
    const root = workspace();
    plant(root, "2026-01-01T00-00-00-000Z", { id: "../../../outside" });
    const [journal] = readJournals(root, ns);
    expect(journal!.id).toBe("2026-01-01T00-00-00-000Z");
    expect(() => recoverJournal({ root }, ns, { ...journal!, id: "../../../outside" })).toThrow(/unsafe id/);
  });
});

// SEC-05 regression: the journal temp file is unique and exclusive; backups are private.
describe("upgrade journal file safety (SEC-05)", () => {
  it("never writes through a pre-planted journal.json.tmp and keeps backups private", async () => {
    const { applyPlanWithJournal, journalDir } = await import("../../src/materialization/upgrade-journal.js");
    const { buildNamespaceContext } = await import("../../src/framework/namespace.js");
    const fsm = await import("node:fs");
    const pathm = await import("node:path");
    const osm = await import("node:os");
    const root = fsm.mkdtempSync(pathm.join(osm.tmpdir(), "poimen-journal-sec-"));
    const outside = fsm.mkdtempSync(pathm.join(osm.tmpdir(), "poimen-journal-out-"));
    try {
      const ns = buildNamespaceContext("poimen");
      fsm.writeFileSync(pathm.join(root, "AGENTS.md"), "original\n");
      const stamp = "20261129T000000Z";
      const dir = pathm.join(root, journalDir(ns, stamp));
      fsm.mkdirSync(pathm.dirname(dir), { recursive: true });
      // A sibling stamp directory already exists: allocation must pick a fresh one, not reuse it.
      fsm.mkdirSync(dir);
      const target = { root } as any;
      const plan = { entries: [{ path: "AGENTS.md", action: "UPDATE", owner: "core", reason: "t", desiredContent: "updated\n" }] } as any;
      const { backupDir } = applyPlanWithJournal(target, ns, plan, () => undefined, stamp, "2026-11-29T00:00:00Z");
      expect(backupDir).not.toBe(journalDir(ns, stamp));
      expect(fsm.readdirSync(outside)).toEqual([]);
      const backup = pathm.join(root, backupDir, "files", "AGENTS.md");
      expect(fsm.readFileSync(backup, "utf8")).toBe("original\n");
      if (process.platform !== "win32") expect(fsm.statSync(backup).mode & 0o077).toBe(0);
      expect(fsm.readdirSync(pathm.join(root, backupDir)).filter((name) => name.includes(".tmp"))).toEqual([]);
    } finally {
      fsm.rmSync(root, { recursive: true, force: true });
      fsm.rmSync(outside, { recursive: true, force: true });
    }
  });
});

// Review finding: recovery read and rewrote journals through an unchecked backup directory.
describe("upgrade journal containment", () => {
  it("ignores an in-progress journal whose backup directory links outside the repo", async () => {
    const { readJournals, journalDir } = await import("../../src/materialization/upgrade-journal.js");
    const { buildNamespaceContext } = await import("../../src/framework/namespace.js");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-journal-link-"));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-journal-outside-"));
    try {
      const ns = buildNamespaceContext("poimen");
      const stamp = "20261129T000000Z";
      fs.writeFileSync(path.join(outside, "journal.json"), JSON.stringify({ schema_version: 1, id: stamp, status: "in-progress", files: [] }));
      const linkPath = path.join(root, journalDir(ns, stamp));
      fs.mkdirSync(path.dirname(linkPath), { recursive: true });
      try { fs.symlinkSync(outside, linkPath, process.platform === "win32" ? "junction" : "dir"); } catch { return; }
      expect(readJournals(root, ns)).toEqual([]);
      expect(fs.readdirSync(outside)).toEqual(["journal.json"]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});
