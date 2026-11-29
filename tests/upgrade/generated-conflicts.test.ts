import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { makeDeps, makeRepo, cleanup, snapshot, snapshotsEqual } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { parseResolutions, runUpgradeCommand } from "../../src/commands/upgrade-command.js";
import { contentHash, LedgerEntry, serializeLedger } from "../../src/materialization/generation-ledger.js";
import { applyPlanWithValidation } from "../../src/materialization/executor.js";
import { diffStats, unifiedDiff } from "../../src/utils/text-diff.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

const SKILL = ".claude/skills/poimen-plan/SKILL.md";
const LEDGER = ".poimen/generated-files.yaml";
const ROUTING = "\n## Runtime model routing";

async function configured(): Promise<string> {
  const root = makeRepo(); dirs.push(root);
  const { deps } = makeDeps();
  expect(await runConfigCommand(root, { agent: ["claude-code"], repoId: "upgrade-test", dryRun: false, yes: true }, deps)).toBe(0);
  return root;
}

const read = (root: string, rel: string): string => fs.readFileSync(path.join(root, rel), "utf8");
const write = (root: string, rel: string, text: string): void => fs.writeFileSync(path.join(root, rel), text);

function ledgerFiles(root: string): Record<string, LedgerEntry> {
  return (parseYaml(read(root, LEDGER)) as { files: Record<string, LedgerEntry> }).files;
}

function setLedger(root: string, mutate: (files: Record<string, LedgerEntry>) => void): void {
  const files = ledgerFiles(root);
  mutate(files);
  write(root, LEDGER, serializeLedger(files));
}

/** Simulate a delivery skill written by an earlier renderer: same version, no routing block. */
function olderRender(current: string): string {
  const index = current.indexOf(ROUTING);
  expect(index).toBeGreaterThan(0);
  return current.slice(0, index + 1);
}

async function upgrade(root: string, opts: Record<string, unknown>) {
  const { deps, output, errors } = makeDeps({ isInteractive: () => false });
  const status = await runUpgradeCommand(root, { workspace: root, ...opts }, deps);
  return { status, out: output.join("\n"), err: errors.join("\n") };
}

describe("generated-file ledger", () => {
  it("records generated files on configuration and keeps repeated runs byte-idempotent", async () => {
    const root = await configured();
    const files = ledgerFiles(root);
    expect(files[SKILL]?.baseline_sha256).toBe(contentHash(read(root, SKILL)));
    expect(files[SKILL]?.written_sha256).toBe(contentHash(read(root, SKILL)));
    expect(files[SKILL]?.provenance).toBe("render");
    expect(files[SKILL]?.renderer).toBe("claude-code/workflow-rendering");
    const before = snapshot(root);
    const dry = await upgrade(root, { dryRun: true });
    expect(dry.status).toBe(0);
    expect(dry.out).toContain("Same version");
    expect(dry.out).toContain("Dry run: 0 potential managed-file change(s)");
    expect((await upgrade(root, { yes: true })).out).toContain("up to date");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("hashes CRLF and LF content identically", () => {
    expect(contentHash("a\r\nb\r\n")).toBe(contentHash("a\nb\n"));
    expect(contentHash("a\nb\n")).not.toBe(contentHash("a\nc\n"));
  });
});

describe("same-version upgrade classification", () => {
  it("updates an unmodified older render proven by the ledger (known generated change)", async () => {
    const root = await configured();
    const current = read(root, SKILL);
    const older = olderRender(current);
    write(root, SKILL, older);
    setLedger(root, files => { files[SKILL]!.baseline_sha256 = contentHash(older); files[SKILL]!.written_sha256 = contentHash(older); });
    const before = snapshot(root);
    const dry = await upgrade(root, { dryRun: true });
    expect(dry.status).toBe(0);
    expect(dry.out).toContain("Smart Merge summary: 1 changed generated file(s)");
    expect(dry.out).toContain("Known generated updates (1)");
    expect(dry.out).toContain(`UPDATE ${SKILL} — known generated change`);
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
    expect((await upgrade(root, { yes: true })).status).toBe(0);
    expect(read(root, SKILL)).toBe(current);
    expect(ledgerFiles(root)[SKILL]?.baseline_sha256).toBe(contentHash(current));
    const again = snapshot(root);
    expect((await upgrade(root, { yes: true })).out).toContain("up to date");
    expect(snapshotsEqual(again, snapshot(root))).toBe(true);
  });

  it("retains a local customization without blocking when Poimen has no new content (D-089)", async () => {
    const root = await configured();
    write(root, SKILL, read(root, SKILL) + "\nMy team's extra rule.\n");
    const before = snapshot(root);
    const dry = await upgrade(root, { dryRun: true });
    expect(dry.status).toBe(0);
    expect(dry.out).toContain(`KEEP ${SKILL} — local customization retained`);
    const result = await upgrade(root, { yes: true });
    expect(result.status).toBe(0);
    expect(result.out).toContain("up to date");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("reports drift without a ledger record as unverified provenance, with a readable diff", async () => {
    const root = await configured();
    write(root, SKILL, olderRender(read(root, SKILL)));
    setLedger(root, files => { delete files[SKILL]; });
    const before = snapshot(root);
    const result = await upgrade(root, { dryRun: true, diff: true });
    expect(result.status).toBe(1);
    expect(result.err).toContain(`CONFLICT ${SKILL} [claude-code] (unverified provenance)`);
    expect(result.err).toContain(`--- local/${SKILL}`);
    expect(result.err).toContain("+## Runtime model routing");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("treats a workspace without any ledger as unverified, never as Poimen output", async () => {
    const root = await configured();
    write(root, SKILL, olderRender(read(root, SKILL)));
    fs.rmSync(path.join(root, LEDGER));
    const before = snapshot(root);
    const result = await upgrade(root, { yes: true });
    expect(result.status).toBe(1);
    expect(result.err).toContain("(unverified provenance)");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("refuses to overwrite an invalid ledger", async () => {
    const root = await configured();
    write(root, LEDGER, "schema_version: 99\n");
    const before = snapshot(root);
    const result = await upgrade(root, { yes: true });
    expect(result.status).toBe(1);
    expect(result.err).toContain(`CONFLICT ${LEDGER}`);
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });
});

describe("explicit per-file conflict resolution", () => {
  async function unverified(): Promise<{ root: string; current: string; older: string }> {
    const root = await configured();
    const current = read(root, SKILL);
    const older = olderRender(current);
    write(root, SKILL, older);
    fs.rmSync(path.join(root, LEDGER));
    return { root, current, older };
  }

  it("dry-run with --resolve previews the decision and writes nothing", async () => {
    const { root } = await unverified();
    const before = snapshot(root);
    const result = await upgrade(root, { dryRun: true, resolve: [`${SKILL}=generated`] });
    expect(result.status).toBe(0);
    expect(result.out).toContain(`UPDATE ${SKILL}`);
    expect(result.out).toContain(".poimen-local/upgrade-backups/");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("--resolve generated backs up the local file, writes the render, and records it", async () => {
    const { root, current, older } = await unverified();
    expect((await upgrade(root, { yes: true, resolve: [`${SKILL}=generated`] })).status).toBe(0);
    expect(read(root, SKILL)).toBe(current);
    const backups = path.join(root, ".poimen-local", "upgrade-backups");
    const [stamp] = fs.readdirSync(backups);
    expect(fs.readFileSync(path.join(backups, stamp!, "files", SKILL), "utf8")).toBe(older);
    expect(JSON.parse(fs.readFileSync(path.join(backups, stamp!, "journal.json"), "utf8")).status).toBe("complete");
    expect(ledgerFiles(root)[SKILL]?.baseline_sha256).toBe(contentHash(current));
    expect((await upgrade(root, { yes: true })).out).toContain("up to date");
  });

  it("--resolve keep is one-shot: the file is untouched and reported again next time", async () => {
    const { root, older } = await unverified();
    const result = await upgrade(root, { yes: true, resolve: [`${SKILL}=keep`] });
    expect(result.status).toBe(0);
    expect(result.out).toContain(`KEEP ${SKILL}`);
    expect(read(root, SKILL)).toBe(older);
    expect(ledgerFiles(root)[SKILL]).toBeUndefined();
    const next = await upgrade(root, { dryRun: true });
    expect(next.status).toBe(1);
    expect(next.err).toContain(`CONFLICT ${SKILL}`);
  });

  it("rejects batch, stale, contradictory, and malformed decisions without writing", async () => {
    const { root } = await unverified();
    const before = snapshot(root);
    const { deps, errors } = makeDeps({ isInteractive: () => false });
    expect(await runUpgradeCommand(root, { root: path.dirname(root), all: true, resolve: [`${SKILL}=keep`] }, deps)).toBe(1);
    expect(errors.join("\n")).toContain("--resolve requires --workspace");
    const stale = await upgrade(root, { yes: true, resolve: ["AGENTS.md=generated"] });
    expect(stale.status).toBe(1);
    expect(stale.err).toContain("not a current upgrade conflict");
    expect(parseResolutions(["a.md=generated", "a.md=keep"]).errors.join()).toContain("Contradictory");
    expect(parseResolutions(["a.md=overwrite"]).errors.join()).toContain("expected <path>=generated");
    expect(parseResolutions(["../x.md=keep"]).errors.join()).toContain("workspace-relative");
    expect(parseResolutions([".\\.claude\\skills\\x\\SKILL.md=keep"]).resolutions.has(".claude/skills/x/SKILL.md")).toBe(true);
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("rolls back the ledger with every other file when post-write validation fails", async () => {
    const root = await configured();
    const before = snapshot(root);
    const plan = { entries: [
      { path: LEDGER, owner: "core", action: "UPDATE" as const, reason: "test", desiredContent: serializeLedger({}) },
      { path: SKILL, owner: "claude-code", action: "UPDATE" as const, reason: "test", desiredContent: "changed\n" },
    ] };
    expect(() => applyPlanWithValidation({ root }, plan, () => { throw new Error("post-validation failed"); })).toThrow("post-validation failed");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });
});

describe("text diff", () => {
  it("counts changes and renders unified hunks", () => {
    expect(diffStats("a\nb\nc\n", "a\nB\nc\nd\n")).toEqual({ added: 2, removed: 1, lineEndingsOnly: false });
    const diff = unifiedDiff("a\nb\nc\n", "a\nB\nc\n", "old", "new");
    expect(diff).toEqual(["--- old", "+++ new", "@@ -1,3 +1,3 @@", " a", "-b", "+B", " c"]);
  });

  it("reports an EOL-only difference instead of a whole-file rewrite", () => {
    expect(diffStats("a\r\nb\r\n", "a\nb\n").lineEndingsOnly).toBe(true);
    expect(unifiedDiff("a\r\nb\r\n", "a\nb\n", "old", "new")).toEqual(["(line endings differ only)"]);
  });
});
