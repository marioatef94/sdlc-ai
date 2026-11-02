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
