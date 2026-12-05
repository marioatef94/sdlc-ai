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

// R05 regression: recovery resolves journals and backups against the owning repository
// with the shared containment checks; a redirected local-state, journal, or backup
// directory is refused before anything is read through it or written back.
describe("upgrade recovery containment (R05)", () => {
  function outsideDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-journal-outside-"));
    dirs.push(dir);
    return dir;
  }

  function link(target: string, at: string): boolean {
    try {
      fs.symlinkSync(target, at, process.platform === "win32" ? "junction" : "dir");
      return true;
    } catch {
      return false;
    }
  }

  /** A journal that would restore AGENTS.md from a backup holding `restored`. */
  function hostileJournal(base: string, id: string, current: string, restored: string): void {
    const dir = path.join(base, id);
    fs.mkdirSync(path.join(dir, "files"), { recursive: true });
    fs.writeFileSync(path.join(dir, "files", "AGENTS.md"), restored);
    fs.writeFileSync(path.join(dir, "journal.json"), JSON.stringify({
      schema_version: 1, id, status: "in-progress", cli_version: "0", created_at: "x",
      files: [{ path: "AGENTS.md", existed: true, before_sha256: contentHash(restored), after_sha256: contentHash(current) }],
    }));
  }

  it("refuses journals discovered through a local-state directory linked outside the repository", () => {
    if (process.platform === "win32") return;
    const root = workspace();
    const outside = outsideDir();
    fs.writeFileSync(path.join(root, "AGENTS.md"), "current\n");
    hostileJournal(path.join(outside, "upgrade-backups"), "2026-01-01T00-00-00Z", "current\n", "attacker\n");
    if (!link(outside, path.join(root, ns.localDir))) return;
    expect(() => readJournals(root, ns)).toThrow(/symlink outside the repo/);
    expect(fs.readFileSync(path.join(root, "AGENTS.md"), "utf8")).toBe("current\n");
    expect(JSON.parse(fs.readFileSync(path.join(outside, "upgrade-backups", "2026-01-01T00-00-00Z", "journal.json"), "utf8")).status).toBe("in-progress");
  });

  it("refuses a journal directory linked outside the repository", () => {
    if (process.platform === "win32") return;
    const root = workspace();
    const outside = outsideDir();
    fs.writeFileSync(path.join(root, "AGENTS.md"), "current\n");
    hostileJournal(outside, "2026-01-01T00-00-00Z", "current\n", "attacker\n");
    fs.mkdirSync(path.join(root, ns.localDir, "upgrade-backups"), { recursive: true });
    if (!link(path.join(outside, "2026-01-01T00-00-00Z"), path.join(root, ns.localDir, "upgrade-backups", "2026-01-01T00-00-00Z"))) return;
    expect(() => readJournals(root, ns)).toThrow(/symlink outside the repo/);
    expect(fs.readFileSync(path.join(root, "AGENTS.md"), "utf8")).toBe("current\n");
  });

  it("never restores from a backup tree linked outside the repository and leaves journal state untouched", () => {
    if (process.platform === "win32") return;
    const root = workspace();
    const outside = outsideDir();
    fs.writeFileSync(path.join(root, "AGENTS.md"), "current\n");
    const id = "2026-01-01T00-00-00Z";
    const journalHome = path.join(root, ns.localDir, "upgrade-backups");
    hostileJournal(journalHome, id, "current\n", "attacker\n");
    fs.rmSync(path.join(journalHome, id, "files"), { recursive: true });
    fs.writeFileSync(path.join(outside, "AGENTS.md"), "attacker\n");
    if (!link(outside, path.join(journalHome, id, "files"))) return;
    const [journal] = readJournals(root, ns);
    expect(() => recoverJournal({ root }, ns, journal!)).toThrow(/symlink outside the repo/);
    expect(fs.readFileSync(path.join(root, "AGENTS.md"), "utf8")).toBe("current\n");
    expect(JSON.parse(fs.readFileSync(path.join(journalHome, id, "journal.json"), "utf8")).status).toBe("in-progress");
  });
});

// Re-review: a stale-plan rejection after the journal exists must not leave it in progress.
describe("upgrade journal closes when nothing was applied", () => {
  it("marks the journal rolled-back when the reviewed file changed before apply", async () => {
    const { applyPlanWithJournal, readJournals, upgradeTargetHash } = await import("../../src/materialization/upgrade-journal.js");
    const { buildNamespaceContext } = await import("../../src/framework/namespace.js");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-journal-stale-"));
    try {
      const ns = buildNamespaceContext("poimen");
      fs.writeFileSync(path.join(root, "AGENTS.md"), "original\n");
      const reviewed = new Map([["AGENTS.md", upgradeTargetHash(root, "AGENTS.md")]]);
      const plan = { entries: [{ path: "AGENTS.md", action: "UPDATE", owner: "core", reason: "t", desiredContent: "updated\n" }] } as any;
      let calls = 0;
      // Edit the file after the first freshness check but before the second one.
      const reviewedProxy = new Map(reviewed);
      expect(() => applyPlanWithJournal({ root } as any, ns, plan, () => undefined, "20261201T000000Z", "2026-12-01T00:00:00Z", new Proxy(reviewedProxy, {
        get(target, prop) {
          if (prop === Symbol.iterator) {
            calls += 1;
            if (calls === 2) fs.writeFileSync(path.join(root, "AGENTS.md"), "user edit\n");
            return target[Symbol.iterator].bind(target);
          }
          const value = (target as any)[prop];
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) as any)).toThrow();
      expect(fs.readFileSync(path.join(root, "AGENTS.md"), "utf8")).toBe("user edit\n");
      // The journal was created (the edit happened after the first check) and is closed, not left in progress.
      expect(readJournals(root, ns).map((journal) => journal.status)).toEqual(["rolled-back"]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("upgrade freshness includes parent symlink identity", () => {
  it("rejects a parent alias retargeted to a same-byte, same-mode file", async () => {
    if (process.platform === "win32") return;
    const { changedUpgradeTargets, upgradeTargetHash } = await import("../../src/materialization/upgrade-journal.js");
    const root = workspace();
    for (const dir of ["first", "second"]) {
      fs.mkdirSync(path.join(root, dir));
      fs.writeFileSync(path.join(root, dir, "file.md"), "identical\n", { mode: 0o644 });
    }
    fs.symlinkSync("first", path.join(root, "alias"), "dir");
    const reviewed = new Map([["alias/file.md", upgradeTargetHash(root, "alias/file.md")]]);
    fs.unlinkSync(path.join(root, "alias"));
    fs.symlinkSync("second", path.join(root, "alias"), "dir");
    expect(changedUpgradeTargets(root, reviewed)).toEqual(["alias/file.md"]);
  });
});
