import { afterEach, describe, expect, it } from "../test-api.js";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { initRepoAt, makeDeps, makePlainDir, makeRepo, cleanup, snapshot, snapshotsEqual } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { runUpgradeCommand } from "../../src/commands/upgrade-command.js";
import { contentHash, LedgerEntry, serializeLedger } from "../../src/materialization/generation-ledger.js";
import { applyPlanWithJournal, beginJournal, incompleteJournals, readJournals } from "../../src/materialization/upgrade-journal.js";
import { discoverNamespace } from "../../src/framework/namespace-discovery.js";
import { mergeLines } from "../../src/materialization/merge/three-way.js";
import { mergeGeneratedFile } from "../../src/materialization/merge/structured.js";
import { checkInvariants } from "../../src/materialization/merge/invariants.js";
import { currentPromptSignal } from "../../src/ui/native-prompts.js";
import type { UpgradePrompts, WorkspaceChoice, FileChoice, MergeSummaryCounts } from "../../src/ui/upgrade-prompts.js";
import type { NamespaceContext } from "../../src/framework/namespace.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

const PLAN = ".claude/skills/poimen-plan/SKILL.md";
const ANALYSIS = ".claude/skills/poimen-analysis/SKILL.md";
const LEDGER = ".poimen/generated-files.yaml";
const ROUTING = "\n## Runtime model routing";
const TEAM_NOTE = "Team note: our reviewers use the staging checklist.";

async function configured(options: { spaced?: boolean; agents?: string[] } = {}): Promise<string> {
  const parent = makePlainDir(); dirs.push(parent);
  const root = options.spaced ? path.join(parent, "workspace with spaces") : parent;
  initRepoAt(root);
  const { deps } = makeDeps();
  expect(await runConfigCommand(root, { agent: options.agents ?? ["claude-code"], repoId: "merge-test", dryRun: false, yes: true }, deps)).toBe(0);
  return root;
}

const read = (root: string, rel: string): string => fs.readFileSync(path.join(root, rel), "utf8");
const write = (root: string, rel: string, text: string): void => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const ledgerFiles = (root: string): Record<string, LedgerEntry> => (parseYaml(read(root, LEDGER)) as { files: Record<string, LedgerEntry> }).files;
function setLedger(root: string, mutate: (files: Record<string, LedgerEntry>) => void): void {
  const files = ledgerFiles(root); mutate(files); write(root, LEDGER, serializeLedger(files));
}
const storeBaseline = (root: string, text: string): void => write(root, `.poimen/generated-baselines/${contentHash(text)}.baseline`, text);
const ns = (root: string): NamespaceContext => { const found = discoverNamespace(root); if (found.status !== "configured") throw new Error("not configured"); return found.ns; };

/** A delivery skill as an earlier renderer produced it: no routing block. */
function olderRender(current: string): string {
  const index = current.indexOf(ROUTING);
  expect(index).toBeGreaterThan(0);
  return current.slice(0, index + 1);
}

/** A local customization in a region the Poimen update does not touch. */
function withTeamNote(text: string): string {
  const lines = text.split("\n");
  const heading = lines.findIndex((line) => line.startsWith("# "));
  expect(heading).toBeGreaterThan(0);
  lines.splice(heading + 1, 0, "", TEAM_NOTE);
  return lines.join("\n");
}

/** Customized file that Poimen previously merged: written != baseline, baseline kept in the store. */
function previouslyMerged(root: string, rel = PLAN): { current: string; older: string; local: string } {
  const current = read(root, rel);
  const older = olderRender(current);
  const local = withTeamNote(older);
  write(root, rel, local);
  storeBaseline(root, older);
  setLedger(root, files => {
    files[rel]!.baseline_sha256 = contentHash(older);
    files[rel]!.written_sha256 = contentHash(local);
    files[rel]!.provenance = "merge";
  });
  return { current, older, local };
}

async function upgrade(root: string, opts: Record<string, unknown>, prompts?: UpgradePrompts, interactive = false) {
  const { deps, output, errors } = makeDeps({ isInteractive: () => interactive });
  const status = await runUpgradeCommand(root, { workspace: root, ...opts }, deps, prompts);
  return { status, out: output.join("\n"), err: errors.join("\n") };
}

function git(root: string, ...args: string[]): void {
  const result = spawnSync("git", ["-C", root, "-c", "core.autocrlf=false", "-c", "user.name=Poimen Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
}

describe("three-way merge engine", () => {
  it("combines non-overlapping local and Poimen changes", () => {
    const result = mergeLines("a\nb\nc\nd\ne\n", "a\nB\nc\nd\ne\n", "a\nb\nc\nd\nE\n");
    expect(result).toMatchObject({ clean: true, text: "a\nB\nc\nd\nE\n" });
  });

  it("treats identical changes on both sides as clean", () => {
    expect(mergeLines("a\nb\n", "a\nX\n", "a\nX\n")).toMatchObject({ clean: true, text: "a\nX\n" });
  });

  it("detects overlapping edits and never resolves them", () => {
    const result = mergeLines("a\nb\nc\n", "a\nlocal\nc\n", "a\nposition\nc\n");
    expect(result.clean).toBe(false);
    expect(result.overlaps).toHaveLength(1);
    expect(result.proposalText).toBeUndefined();
  });

  it("offers a Poimen-first proposal for same-point insertions only", () => {
    const result = mergeLines("a\n", "a\nlocal\n", "a\npoimen\n");
    expect(result.clean).toBe(false);
    expect(result.proposalText).toBe("a\npoimen\nlocal\n");
  });

  it("normalizes line endings before merging", () => {
    expect(mergeLines("a\r\nb\r\n", "a\r\nB\r\n", "a\nb\n")).toMatchObject({ clean: true, text: "a\nB\n" });
  });

  it("resolves adjacent frontmatter key edits structurally", () => {
    const base = "---\nname: x\ndescription: old\nlevel: 1\n---\nbody\n";
    const local = "---\nname: x\ndescription: mine\nlevel: 1\n---\nbody\n";
    const theirs = "---\nname: x\ndescription: old\nlevel: 2\n---\nbody\n";
    const result = mergeGeneratedFile("s/SKILL.md", base, local, theirs);
    expect(result.kind).toBe("clean");
    expect(result.strategy).toBe("frontmatter+line");
    expect(parseYaml(result.content!.split("---\n")[1]!)).toEqual({ name: "x", description: "mine", level: 2 });
  });

  it("merges YAML key by key and reports a key changed on both sides", () => {
    const base = "a: 1\nb: 1\n", local = "a: 2\nb: 1\n", theirs = "a: 1\nb: 3\n";
    expect(mergeGeneratedFile("p.yaml", base, local, theirs)).toMatchObject({ kind: "clean" });
    const both = mergeGeneratedFile("p.yaml", base, "a: 2\nb: 1\n", "a: 3\nb: 1\n");
    expect(both.kind).toBe("overlap");
    expect(both.keyConflicts[0]?.key).toBe("a");
  });

  it("rejects malformed local Markdown frontmatter and YAML without merging", () => {
    expect(mergeGeneratedFile("s/SKILL.md", "---\nname: x\n---\nb\n", "---\nname: [x\n---\nb\n", "---\nname: x\n---\nc\n").kind).toBe("invalid-input");
    expect(mergeGeneratedFile("p.yaml", "a: 1\n", "a: [1\n", "a: 2\n").kind).toBe("invalid-input");
  });

  it("flags TOML merges as not syntax-validated", () => {
    const result = mergeGeneratedFile("w.toml", "a = 1\nb = 1\nc = 1\n", "a = 2\nb = 1\nc = 1\n", "a = 1\nb = 1\nc = 3\n");
    expect(result.kind).toBe("clean");
    expect(result.unvalidatedFormat).toBe(true);
  });
});

describe("guardrail invariants", () => {
  const render = "---\nname: poimen-plan\ndisable-model-invocation: true\n---\n<!-- poimen:generated source=x renderer=y -->\nManual mode stops after plan approval.\nPlain line.\n";
  it("accepts additions that keep every Poimen-owned element", () => {
    expect(checkInvariants("s/SKILL.md", render, render + "Team addition.\n")).toEqual([]);
  });
  it("reports weakened native frontmatter, marker, and approval wording", () => {
    const weakened = "---\nname: poimen-plan\n---\nPlain line.\n";
    const violations = checkInvariants("s/SKILL.md", render, weakened).join("\n");
    expect(violations).toContain(`frontmatter "disable-model-invocation"`);
    expect(violations).toContain("generated-ownership marker");
    expect(violations).toContain("approval or guardrail wording");
  });
  it("protects policy keys in YAML and TOML", () => {
    expect(checkInvariants("p.yaml", "policy:\n  allow_implicit_invocation: false\n", "policy:\n  allow_implicit_invocation: true\n").join()).toContain("policy.allow_implicit_invocation");
    expect(checkInvariants("w.toml", "model_reasoning_effort = \"high\"\n", "model_reasoning_effort = \"low\"\n").join()).toContain("Poimen-owned setting");
  });
});

describe("Smart Merge upgrades", () => {
  it("merges a previously merged customization with a framework update from the baseline store, idempotently", async () => {
    const root = await configured({ spaced: true });
    const { current, older } = previouslyMerged(root);
    const before = snapshot(root);
    const dry = await upgrade(root, { dryRun: true, strategy: "smart" });
    expect(dry.status).toBe(0);
    expect(dry.out).toContain(`UPDATE ${PLAN} — --strategy smart merge`);
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);

    const applied = await upgrade(root, { yes: true, strategy: "smart" });
    expect(applied.status).toBe(0);
    const merged = read(root, PLAN);
    expect(merged).toBe(withTeamNote(current));
    const entry = ledgerFiles(root)[PLAN]!;
    expect(entry).toMatchObject({ baseline_sha256: contentHash(current), written_sha256: contentHash(merged), provenance: "merge" });
    expect(read(root, `.poimen/generated-baselines/${contentHash(current)}.baseline`)).toBe(current);
    expect(fs.existsSync(path.join(root, `.poimen/generated-baselines/${contentHash(older)}.baseline`))).toBe(false);

    const settled = snapshot(root);
    for (let i = 0; i < 2; i++) {
      const again = await upgrade(root, { yes: true });
      expect(again.status).toBe(0);
      expect(again.out).toContain("up to date");
    }
    expect(snapshotsEqual(settled, snapshot(root))).toBe(true);
  });

  it("finds a verified baseline in git history when the store has none", async () => {
    const root = await configured();
    const current = read(root, PLAN);
    const older = olderRender(current);
    write(root, PLAN, older);
    setLedger(root, files => { files[PLAN]!.baseline_sha256 = contentHash(older); files[PLAN]!.written_sha256 = contentHash(older); });
    git(root, "init", "-q");
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "workspace");
    write(root, PLAN, withTeamNote(older));
    const dry = await upgrade(root, { dryRun: true });
    expect(dry.status).toBe(1);
    expect(dry.err).toContain("Smart Merge: clean merge (verified baseline) (safe to approve with --strategy smart)");
    expect(dry.err).toContain("verified baseline from the git history");
    expect((await upgrade(root, { yes: true, strategy: "smart" })).status).toBe(0);
    expect(read(root, PLAN)).toBe(withTeamNote(current));
  });

  it("blocks overlapping changes under --strategy smart and accepts the proposal only per file", async () => {
    const root = await configured();
    const current = read(root, PLAN);
    const older = olderRender(current);
    const local = `${older}Team rule appended at the end.\n`;
    write(root, PLAN, local);
    storeBaseline(root, older);
    setLedger(root, files => { files[PLAN]!.baseline_sha256 = contentHash(older); files[PLAN]!.written_sha256 = contentHash(local); files[PLAN]!.provenance = "merge"; });
    const before = snapshot(root);
    const smart = await upgrade(root, { yes: true, strategy: "smart" });
    expect(smart.status).toBe(1);
    expect(smart.err).toContain("Smart Merge: overlapping changes");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
    expect((await upgrade(root, { yes: true, resolve: [`${PLAN}=merge`] })).status).toBe(0);
    const merged = read(root, PLAN);
    expect(merged.indexOf("## Runtime model routing")).toBeGreaterThan(0);
    expect(merged.indexOf("Team rule appended at the end.")).toBeGreaterThan(merged.indexOf("## Runtime model routing"));
  });

  it("never group-approves a merge that weakens native frontmatter", async () => {
    const root = await configured();
    const current = read(root, PLAN);
    const older = olderRender(current);
    const local = older.replace("disable-model-invocation: true\n", "");
    expect(local).not.toBe(older);
    write(root, PLAN, local);
    storeBaseline(root, older);
    setLedger(root, files => { files[PLAN]!.baseline_sha256 = contentHash(older); files[PLAN]!.written_sha256 = contentHash(local); files[PLAN]!.provenance = "merge"; });
    const result = await upgrade(root, { yes: true, strategy: "smart" });
    expect(result.status).toBe(1);
    expect(result.err).toContain("Smart Merge: merge needs review");
    expect(result.err).toContain(`! guardrail check: Poimen-owned frontmatter "disable-model-invocation"`);
  });

  it("refuses to merge malformed local frontmatter", async () => {
    const root = await configured();
    const current = read(root, PLAN);
    const older = olderRender(current);
    const local = older.replace("name: poimen-plan", "name: [poimen-plan");
    write(root, PLAN, local);
    storeBaseline(root, older);
    setLedger(root, files => { files[PLAN]!.baseline_sha256 = contentHash(older); files[PLAN]!.written_sha256 = contentHash(older); });
    const dry = await upgrade(root, { dryRun: true });
    expect(dry.err).toContain("Smart Merge: local file is malformed");
    const before = snapshot(root);
    const forced = await upgrade(root, { yes: true, resolve: [`${PLAN}=merge`] });
    expect(forced.status).toBe(1);
    expect(forced.err).toContain("no merge proposal is available");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("requires an individual decision for TOML merges", async () => {
    const root = await configured({ agents: ["claude-code", "codex"] });
    const [worker] = Object.entries(ledgerFiles(root)).find(([, entry]) => entry.renderer === "codex/worker-rendering")!;
    const current = read(root, worker);
    const lines = current.split("\n");
    const changed = lines.findIndex((line) => line.startsWith("description"));
    expect(changed).toBeGreaterThanOrEqual(0);
    const older = [...lines.slice(0, changed), `description = "older description"`, ...lines.slice(changed + 1)].join("\n");
    const local = `# team comment\n${older}`;
    write(root, worker, local);
    storeBaseline(root, older);
    setLedger(root, files => { files[worker]!.baseline_sha256 = contentHash(older); files[worker]!.written_sha256 = contentHash(local); files[worker]!.provenance = "merge"; });
    const smart = await upgrade(root, { yes: true, strategy: "smart" });
    expect(smart.status).toBe(1);
    expect(smart.err).toContain("Smart Merge: merge needs review");
    expect(smart.err).toContain("cannot be syntax-validated");
    expect((await upgrade(root, { yes: true, resolve: [`${worker}=merge`] })).status).toBe(0);
    expect(read(root, worker)).toBe(`# team comment\n${current}`);
  });

  it("adopts a legacy local-only file explicitly and stops reporting it afterwards", async () => {
    const root = await configured();
    const current = read(root, PLAN);
    const local = `${current}\nTeam addition kept locally.\n`;
    write(root, PLAN, local);
    fs.rmSync(path.join(root, LEDGER));
    const dry = await upgrade(root, { dryRun: true, strategy: "smart" });
    expect(dry.status).toBe(1);
    expect(dry.err).toContain("Smart Merge: no provenance, local additions only (proposal needs an individual decision");
    const applied = await upgrade(root, { yes: true, resolve: [`${PLAN}=merge`] });
    expect(applied.status).toBe(0);
    expect(applied.out).toContain(`ADOPT ${PLAN}`);
    expect(read(root, PLAN)).toBe(local);
    expect(ledgerFiles(root)[PLAN]).toMatchObject({ provenance: "adopted", baseline_sha256: contentHash(current), written_sha256: contentHash(local) });
    expect((await upgrade(root, { yes: true })).out).toContain("up to date");
  });

  it("reads a v1 ledger, rewrites it as v2, and treats an EOL-only difference as unchanged", async () => {
    const root = await configured();
    const v1 = Object.fromEntries(Object.entries(ledgerFiles(root)).map(([key, value]) => [key, { owner: value.owner, renderer: value.renderer, source_contract: value.source_contract, sha256: value.written_sha256, cli_version: value.cli_version }]));
    write(root, LEDGER, stringifyYaml({ schema_version: 1, files: v1 }));
    write(root, PLAN, read(root, PLAN).replace(/\n/g, "\r\n"));
    const result = await upgrade(root, { yes: true });
    expect(result.status).toBe(0);
    expect((parseYaml(read(root, LEDGER)) as { schema_version: number }).schema_version).toBe(2);
    expect(read(root, PLAN)).toContain("\r\n");
    expect((await upgrade(root, { yes: true })).out).toContain("up to date");
  });
});

describe("interactive Smart Merge", () => {
  function fakePrompts(actions: WorkspaceChoice[], files: Record<string, FileChoice[]> = {}): UpgradePrompts & { calls: string[]; counts: MergeSummaryCounts[] } {
    const calls: string[] = [];
    const counts: MergeSummaryCounts[] = [];
    return {
      calls,
      counts,
      workspaceAction: async ({ root: _root, ...summary }) => { counts.push(summary); const next = actions.shift()!; calls.push(`workspace:${next}`); return next; },
      fileDecision: async ({ proposal }) => { const next = files[proposal.path]!.shift()!; calls.push(`file:${proposal.path}:${next}`); return next; },
    };
  }

  function escapePrompt(): Promise<never> {
    const signal = currentPromptSignal();
    expect(signal).toBeDefined();
    return new Promise((_, reject) => {
      signal!.addEventListener("abort", () => reject(Object.assign(new Error("Aborted"), { name: "AbortPromptError" })), { once: true });
      process.stdin.emit("keypress", "", { name: "escape", ctrl: false });
    });
  }

  function twoFiles(root: string): { planCurrent: string; analysisCurrent: string } {
    const { current: planCurrent } = previouslyMerged(root, PLAN);
    const analysisCurrent = read(root, ANALYSIS);
    write(root, ANALYSIS, olderRender(analysisCurrent));
    setLedger(root, files => { delete files[ANALYSIS]; });
    return { planCurrent, analysisCurrent };
  }

  /** Simulate a pre-ledger workspace missing the final routing or Guarded startup section. */
  function legacyDeliverySkills(root: string, limit = Infinity): Map<string, string> {
    const currents = new Map<string, string>();
    for (const rel of Object.keys(ledgerFiles(root))) {
      if (currents.size >= limit) break;
      const current = read(root, rel);
      const guarded = current.includes("poimen launch --workflow implementation ") || current.includes("poimen launch --workflow testing ");
      if (!current.includes(ROUTING) && !(guarded && current.includes("\n## Startup action"))) continue;
      currents.set(rel, current);
      write(root, rel, guarded ? current.slice(0, current.indexOf("\n## Startup action") + 1) : olderRender(current));
    }
    setLedger(root, files => { for (const rel of currents.keys()) delete files[rel]; });
    return currents;
  }

  /** One safe legacy merge, one overlap with a heuristic proposal (special review), one divergent legacy file (unresolved). */
  function mixed(root: string): { safeRel: string; safeCurrent: string; overlapRel: string; divergentRel: string } {
    const [[safeRel, safeCurrent]] = [...legacyDeliverySkills(root, 1)] as [[string, string]];
    const rels = Object.keys(ledgerFiles(root)).filter(rel => read(root, rel).includes(ROUTING));
    const [overlapRel, divergentRel] = [rels[0]!, rels[1]!];
    const overlapOlder = olderRender(read(root, overlapRel));
    const overlapLocal = `${overlapOlder}Team rule appended at the end.\n`;
    write(root, overlapRel, overlapLocal);
    storeBaseline(root, overlapOlder);
    write(root, divergentRel, withTeamNote(olderRender(read(root, divergentRel))));
    setLedger(root, files => {
      files[overlapRel]!.baseline_sha256 = contentHash(overlapOlder);
      files[overlapRel]!.written_sha256 = contentHash(overlapLocal);
      files[overlapRel]!.provenance = "merge";
      delete files[divergentRel];
    });
    return { safeRel, safeCurrent, overlapRel, divergentRel };
  }

  it("accepts a single safe legacy merge with one choice and no per-file prompt", async () => {
    const root = await configured();
    const [[rel, current]] = [...legacyDeliverySkills(root, 1)] as [[string, string]];
    const prompts = fakePrompts(["accept-safe"]);
    const result = await upgrade(root, {}, prompts, true);
    expect(result.status).toBe(0);
    expect(prompts.calls).toEqual(["workspace:accept-safe"]);
    expect(prompts.counts[0]).toMatchObject({ safe: 1, unresolved: 0, special: 0 });
    expect(result.out).toContain("Smart Merge summary: 1 changed generated file(s)");
    expect(result.out).toContain(`MERGE ${rel} [`);
    expect(read(root, rel)).toBe(current);
  });

  it("accepts 16 safe legacy merges together, backs them up, and is idempotent afterwards", async () => {
    const root = await configured({ agents: ["claude-code", "codex"] });
    const currents = legacyDeliverySkills(root, 16);
    expect(currents.size).toBe(16);
    const locals = new Map([...currents.keys()].map(rel => [rel, read(root, rel)]));
    const prompts = fakePrompts(["accept-safe"]);
    const result = await upgrade(root, {}, prompts, true);
    expect(result.status).toBe(0);
    expect(prompts.calls).toEqual(["workspace:accept-safe"]);
    expect(prompts.counts[0]).toMatchObject({ safe: 16, unresolved: 0, special: 0 });
    expect(prompts.counts[0]!.unchanged).toBeGreaterThan(0);
    expect(result.out).toContain("Safely merged — validated; eligible for Accept All Safe Merges (16):");
    expect(result.out).toContain("Accepted 16 validated safe merge(s).");
    for (const [rel, current] of currents) expect(read(root, rel)).toBe(current);
    const [journal] = readJournals(root, ns(root));
    expect(journal?.status).toBe("complete");
    for (const [rel, local] of locals) expect(read(root, `.poimen-local/upgrade-backups/${journal!.id}/files/${rel}`)).toBe(local);
    const settled = snapshot(root);
    const again = await upgrade(root, {}, fakePrompts([]), true);
    expect(again.out).toContain("up to date");
    expect(snapshotsEqual(settled, snapshot(root))).toBe(true);
  });

  it("bulk-accepts only the safe merge and still decides conflicting files individually", async () => {
    const root = await configured();
    const { safeRel, safeCurrent, overlapRel, divergentRel } = mixed(root);
    const overlapLocal = read(root, overlapRel), divergentLocal = read(root, divergentRel);
    const prompts = fakePrompts(["accept-safe"], { [overlapRel]: ["keep"], [divergentRel]: ["diff", "keep"] });
    const result = await upgrade(root, {}, prompts, true);
    expect(result.status).toBe(0);
    expect(prompts.counts[0]).toMatchObject({ safe: 1, unresolved: 1, special: 1 });
    expect(prompts.calls).toEqual(["workspace:accept-safe", `file:${overlapRel}:keep`, `file:${divergentRel}:diff`, `file:${divergentRel}:keep`]);
    expect(result.out).toContain("Unresolved conflicts — no merge proposal; choose a version per file (1):");
    expect(result.out).toContain("Special review — proposal needs an individual decision (1):");
    expect(read(root, safeRel)).toBe(safeCurrent);
    expect(read(root, overlapRel)).toBe(overlapLocal);
    expect(read(root, divergentRel)).toBe(divergentLocal);
  });

  it("Review Only Unresolved Conflicts decides only unsafe files and leaves safe merges unchanged", async () => {
    const root = await configured();
    const { safeRel, overlapRel, divergentRel } = mixed(root);
    const safeLocal = read(root, safeRel);
    const prompts = fakePrompts(["unresolved"], { [overlapRel]: ["merge"], [divergentRel]: ["generated"] });
    const result = await upgrade(root, {}, prompts, true);
    expect(result.status).toBe(0);
    expect(prompts.calls).toEqual(["workspace:unresolved", `file:${overlapRel}:merge`, `file:${divergentRel}:generated`]);
    expect(read(root, safeRel)).toBe(safeLocal);
    const merged = read(root, overlapRel);
    expect(merged.indexOf("Team rule appended at the end.")).toBeGreaterThan(merged.indexOf("## Runtime model routing"));
    expect(read(root, divergentRel)).not.toContain(TEAM_NOTE);
    expect((await upgrade(root, { dryRun: true })).err).toContain(safeRel);
  });

  it("Review & Accept One by One prompts for every file, safe merges included", async () => {
    const root = await configured();
    const { planCurrent, analysisCurrent } = twoFiles(root);
    const prompts = fakePrompts(["one-by-one"], { [PLAN]: ["merge"], [ANALYSIS]: ["diff", "merge"] });
    const result = await upgrade(root, {}, prompts, true);
    expect(result.status).toBe(0);
    expect(prompts.calls).toEqual(["workspace:one-by-one", `file:${ANALYSIS}:diff`, `file:${ANALYSIS}:merge`, `file:${PLAN}:merge`]);
    expect(read(root, PLAN)).toBe(withTeamNote(planCurrent));
    expect(read(root, ANALYSIS)).toBe(analysisCurrent);
    expect(result.out).toContain("+## Runtime model routing");
  });

  it("never bulk-approves guardrail findings, adoptions, or an emptied legacy file", async () => {
    const root = await configured();
    const older = olderRender(read(root, PLAN));
    const weakened = older.replace("disable-model-invocation: true\n", "");
    write(root, PLAN, weakened);
    storeBaseline(root, older);
    write(root, ANALYSIS, `${read(root, ANALYSIS)}\nTeam addition kept locally.\n`);
    const emptied = Object.keys(ledgerFiles(root)).find(rel => rel !== PLAN && rel !== ANALYSIS && read(root, rel).includes(ROUTING))!;
    write(root, emptied, "");
    setLedger(root, files => {
      files[PLAN]!.baseline_sha256 = contentHash(older); files[PLAN]!.written_sha256 = contentHash(weakened); files[PLAN]!.provenance = "merge";
      delete files[ANALYSIS]; delete files[emptied];
    });
    const before = snapshot(root);
    const prompts = fakePrompts(["cancel"]);
    const result = await upgrade(root, {}, prompts, true);
    expect(result.status).toBe(0);
    expect(prompts.counts[0]).toMatchObject({ safe: 0, special: 3 });
    expect(result.out).toContain("! guardrail check:");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("reviews additions-only legacy TOML and Markdown missing either frontmatter delimiter individually", async () => {
    const root = await configured({ agents: ["claude-code", "codex"] });
    const [worker] = Object.entries(ledgerFiles(root)).find(([, entry]) => entry.renderer === "codex/worker-rendering")!;
    const toml = read(root, worker);
    const plan = read(root, PLAN), analysis = read(root, ANALYSIS);
    write(root, worker, toml.replace(/^description = .*\n/m, ""));
    write(root, PLAN, plan.replace(/^---\n/, ""));
    write(root, ANALYSIS, analysis.replace(/\n---\n/, "\n"));
    setLedger(root, files => { delete files[worker]; delete files[PLAN]; delete files[ANALYSIS]; });
    const prompts = fakePrompts(["unresolved"], { [worker]: ["keep"], [PLAN]: ["keep"], [ANALYSIS]: ["keep"] });
    expect((await upgrade(root, {}, prompts, true)).status).toBe(0);
    expect(prompts.counts[0]).toMatchObject({ safe: 0, unresolved: 0, special: 3 });
    for (const rel of [worker, PLAN, ANALYSIS]) expect(prompts.calls).toContain(`file:${rel}:keep`);
  });

  it("reviews a verified structured merge that drops a local inline frontmatter comment", async () => {
    const root = await configured();
    const current = read(root, PLAN);
    const older = current.replace(/^description: .*\n/m, "description: Older description\n");
    const local = older.replace(/^name: (.*)\n/m, "name: $1 # Keep this team note\n");
    expect(mergeGeneratedFile(PLAN, older, local, current)).toMatchObject({ kind: "review", strategy: "frontmatter+line" });
    write(root, PLAN, local);
    storeBaseline(root, older);
    setLedger(root, files => { files[PLAN]!.baseline_sha256 = contentHash(older); files[PLAN]!.written_sha256 = contentHash(older); });
    const prompts = fakePrompts(["unresolved"], { [PLAN]: ["keep"] });
    const result = await upgrade(root, {}, prompts, true);
    expect(result.status).toBe(0);
    expect(prompts.counts[0]).toMatchObject({ safe: 0, special: 1 });
    expect(result.out).toContain("the merge changes or removes a local YAML comment line");
    expect(read(root, PLAN)).toBe(local);
  });

  it("counts known generated updates alongside conflicts in the consolidated summary", async () => {
    const root = await configured();
    const older = olderRender(read(root, PLAN));
    write(root, PLAN, older);
    setLedger(root, files => { files[PLAN]!.baseline_sha256 = files[PLAN]!.written_sha256 = contentHash(older); });
    legacyDeliverySkills(root, 1);
    const prompts = fakePrompts(["cancel"]);
    const result = await upgrade(root, {}, prompts, true);
    expect(result.status).toBe(0);
    expect(prompts.counts[0]).toMatchObject({ safe: 1, generatedUpdates: 1 });
    expect(result.out).toContain("Smart Merge summary: 2 changed generated file(s)");
    expect(result.out).toContain("Known generated updates (1)");
  });

  it("Cancel writes nothing", async () => {
    const root = await configured();
    twoFiles(root);
    const before = snapshot(root);
    const result = await upgrade(root, {}, fakePrompts(["cancel"]), true);
    expect(result.status).toBe(0);
    expect(result.out).toContain("Cancelled");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("declining the final confirmation after Accept All writes nothing", async () => {
    const root = await configured();
    legacyDeliverySkills(root);
    const before = snapshot(root);
    const { deps, output } = makeDeps({ isInteractive: () => true, confirm: async () => false });
    expect(await runUpgradeCommand(root, { workspace: root }, deps, fakePrompts(["accept-safe"]))).toBe(0);
    expect(output.join("\n")).toContain("Cancelled; no files changed.");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("Ctrl+C at the summary menu cancels the run without writing", async () => {
    const root = await configured();
    legacyDeliverySkills(root);
    const before = snapshot(root);
    const prompts = fakePrompts([]);
    prompts.workspaceAction = async () => { throw Object.assign(new Error("User force closed the prompt"), { name: "ExitPromptError" }); };
    const { deps } = makeDeps({ isInteractive: () => true });
    await expect(runUpgradeCommand(root, { workspace: root }, deps, prompts)).rejects.toThrow("force closed");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("Escape at a file choice returns to the workspace menu and discards the pending bulk choice", async () => {
    const root = await configured();
    const { safeRel, overlapRel, divergentRel } = mixed(root);
    const before = snapshot(root);
    const prompts = fakePrompts(["accept-safe", "keep"]);
    prompts.navigation = true;
    prompts.fileDecision = async ({ proposal }) => {
      expect([overlapRel, divergentRel]).toContain(proposal.path);
      expect(proposal.path).not.toBe(safeRel);
      return escapePrompt();
    };
    const result = await upgrade(root, {}, prompts, true);
    expect(result.status).toBe(0);
    expect(prompts.calls).toEqual(["workspace:accept-safe", "workspace:keep"]);
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("Escape at the workspace menu cancels before final confirmation and writes nothing", async () => {
    const root = await configured();
    twoFiles(root);
    const before = snapshot(root);
    const prompts = fakePrompts([]);
    prompts.navigation = true;
    prompts.workspaceAction = escapePrompt;
    const { deps, output } = makeDeps({ isInteractive: () => true, confirm: async () => { throw new Error("unexpected confirmation"); } });
    expect(await runUpgradeCommand(root, { workspace: root }, deps, prompts)).toBe(0);
    expect(output.join("\n")).toContain("Cancelled; no files changed.");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("aborts all writes before creating a journal if a reviewed file changes before apply", async () => {
    const root = await configured();
    twoFiles(root);
    const before = snapshot(root);
    const newer = `${read(root, PLAN)}\nEdited while confirming the upgrade.\n`;
    const { deps, errors } = makeDeps({ isInteractive: () => true, confirm: async () => { write(root, PLAN, newer); return true; } });
    expect(await runUpgradeCommand(root, { workspace: root }, deps, fakePrompts(["accept-safe"]))).toBe(1);
    // Paths are reported natively (backslashes on Windows); compare separator-insensitively.
    expect(errors.join("\n").replaceAll("\\", "/")).toContain(PLAN);
    expect(errors.join("\n")).toContain("Rerun upgrade");
    expect(read(root, PLAN)).toBe(newer);
    expect(snapshotsEqual(before.set(PLAN, newer), snapshot(root))).toBe(true);
    expect(readJournals(root, ns(root))).toHaveLength(0);
  });

  it("leaves every bulk-accepted file untouched when the apply fails", async () => {
    const root = await configured();
    legacyDeliverySkills(root);
    write(root, ".poimen-local/upgrade-backups", "not a directory: backups cannot be written here");
    const before = snapshot(root);
    const result = await upgrade(root, {}, fakePrompts(["accept-safe"]), true);
    expect(result.status).toBe(1);
    expect(result.err).toContain("Failed");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("never prompts in dry-run, --yes, or non-interactive runs, and keeps --strategy smart verified-only", async () => {
    const root = await configured();
    legacyDeliverySkills(root);
    const count = 8;
    const before = snapshot(root);
    const prompts = fakePrompts([]);
    const dry = await upgrade(root, { dryRun: true }, prompts, true);
    expect(dry.status).toBe(1);
    expect(dry.err).toContain(`Smart Merge summary: ${count} safe to merge, 0 unresolved conflict(s), 0 need special review.`);
    expect(dry.err).toContain("(interactive: Accept All Safe Merges)");
    expect(dry.err).toContain("safe to accept interactively with Accept All Safe Merges");
    expect((await upgrade(root, { yes: true, strategy: "smart" }, prompts, true)).status).toBe(1);
    expect((await upgrade(root, {}, prompts, false)).status).toBe(1);
    expect(prompts.calls).toEqual([]);
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("Show All Differences then Keep Local Version for All leaves files unchanged for this run", async () => {
    const root = await configured();
    twoFiles(root);
    const planBefore = read(root, PLAN), analysisBefore = read(root, ANALYSIS);
    const result = await upgrade(root, {}, fakePrompts(["review", "keep"]), true);
    expect(result.status).toBe(0);
    expect(result.out).toContain("Smart Merge: clean merge (verified baseline)");
    expect(read(root, PLAN)).toBe(planBefore);
    expect(read(root, ANALYSIS)).toBe(analysisBefore);
    expect((await upgrade(root, { dryRun: true })).status).toBe(1);
  });

  it("Use Poimen Version for All replaces every changed file and keeps the originals in the backup", async () => {
    const root = await configured();
    const { planCurrent } = twoFiles(root);
    const local = read(root, PLAN);
    expect((await upgrade(root, {}, fakePrompts(["generated"]), true)).status).toBe(0);
    expect(read(root, PLAN)).toBe(planCurrent);
    const [journal] = readJournals(root, ns(root));
    expect(journal?.status).toBe("complete");
    expect(read(root, `.poimen-local/upgrade-backups/${journal!.id}/files/${PLAN}`)).toBe(local);
  });
});

describe("durable apply and recovery", () => {
  function interrupted(root: string): { older: string; current: string } {
    const current = read(root, PLAN);
    const older = olderRender(current);
    const analysis = read(root, ANALYSIS);
    write(root, PLAN, older);
    const plan = { entries: [
      { path: PLAN, owner: "claude-code", action: "UPDATE" as const, reason: "t", desiredContent: current },
      { path: ANALYSIS, owner: "claude-code", action: "UPDATE" as const, reason: "t", desiredContent: `${analysis}changed\n` },
    ] };
    beginJournal({ root }, ns(root), plan, "2026-01-01T00-00-00Z", "2026-01-01T00:00:00Z");
    write(root, PLAN, current); // the process "died" after the first rename
    return { older, current };
  }

  it("blocks after an interruption and restores originals with --recover", async () => {
    const root = await configured({ spaced: true });
    const analysisBefore = read(root, ANALYSIS);
    const { older } = interrupted(root);
    const blocked = await upgrade(root, { dryRun: true });
    expect(blocked.status).toBe(1);
    expect(blocked.err).toContain("interrupted upgrade(s) must be recovered first");
    expect(blocked.err).toContain("--recover");
    const before = snapshot(root);
    expect((await upgrade(root, { recover: true, dryRun: true })).status).toBe(0);
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
    const recovered = await upgrade(root, { recover: true });
    expect(recovered.status).toBe(0);
    expect(read(root, PLAN)).toBe(older);
    expect(read(root, ANALYSIS)).toBe(analysisBefore);
    expect(incompleteJournals(root, ns(root))).toHaveLength(0);
  });

  it("refuses recovery without changing anything when a file was edited after the interruption", async () => {
    const root = await configured();
    interrupted(root);
    write(root, PLAN, "edited by a human after the crash\n");
    const before = snapshot(root);
    const result = await upgrade(root, { recover: true });
    expect(result.status).toBe(1);
    expect(result.err).toContain("Recovery refused");
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("rolls back every file and marks the journal rolled-back when validation fails", async () => {
    const root = await configured();
    const before = snapshot(root);
    const plan = { entries: [
      { path: PLAN, owner: "claude-code", action: "UPDATE" as const, reason: "t", desiredContent: "changed\n" },
      { path: LEDGER, owner: "core", action: "UPDATE" as const, reason: "t", desiredContent: serializeLedger({}) },
    ] };
    expect(() => applyPlanWithJournal({ root }, ns(root), plan, () => { throw new Error("validation failed"); }, "s", "n")).toThrow("validation failed");
    const workspaceOnly = (map: Map<string, string>) => new Map([...map].filter(([key]) => !key.replace(/\\/g, "/").startsWith(".poimen-local/upgrade-backups/")));
    expect(snapshotsEqual(workspaceOnly(before), workspaceOnly(snapshot(root)))).toBe(true);
    expect(readJournals(root, ns(root))[0]?.status).toBe("rolled-back");
    expect(incompleteJournals(root, ns(root))).toHaveLength(0);
  });

  it("applies each workspace independently and reports mixed success", async () => {
    const parent = makePlainDir(); dirs.push(parent);
    const scan = path.join(parent, "projects with spaces");
    const [a, b] = [path.join(scan, "alpha one"), path.join(scan, "beta two")];
    for (const root of [a, b]) {
      initRepoAt(root);
      const { deps } = makeDeps();
      expect(await runConfigCommand(root, { agent: ["claude-code"], repoId: "mixed-test", dryRun: false, yes: true }, deps)).toBe(0);
      const manifest = path.join(root, ".poimen", "manifest.yaml");
      const doc = parseYaml(fs.readFileSync(manifest, "utf8"));
      doc.engine.cli_version = "0.1.0-beta.0";
      fs.writeFileSync(manifest, stringifyYaml(doc));
    }
    write(b, ".poimen-local/upgrade-backups", "not a directory: backups cannot be written here");
    const beforeB = snapshot(b);
    const { deps, output, errors } = makeDeps({ isInteractive: () => false });
    expect(await runUpgradeCommand(scan, { root: scan, all: true, yes: true }, deps)).toBe(1);
    expect(output.join("\n")).toContain("Upgrade summary: 1 successful, 1 failed.");
    expect(errors.join("\n")).toContain(`Failed ${fs.realpathSync(b)}`);
    expect((parseYaml(fs.readFileSync(path.join(a, ".poimen", "manifest.yaml"), "utf8")) as any).engine.cli_version).not.toBe("0.1.0-beta.0");
    expect(snapshotsEqual(beforeB, snapshot(b))).toBe(true);
  });
});
