import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { buildAdoptionEntries, diffAdoption, discoverCandidateDirectories, normalizeSourceDirectory, renderAdoptionIndex, adoptionIndexRelative } from "../../src/knowledge/adoption.js";
import { resolveTaskContext } from "../../src/context/resolver.js";

const tmp = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));
function write(root: string, rel: string, text: string) { const file = path.join(root, rel); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }

test("existing documentation adoption", async (t) => {
  const cleanup: string[] = []; t.after(() => cleanup.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
  const repo = () => { const r = tmp("poimen-adopt-"); cleanup.push(r); return r; };

  await t.test("discovers usual and custom directories, skipping dependency and generated trees", () => {
    const root = repo();
    write(root, "docs/guide.md", "# Guide\n"); write(root, "docs/node_modules/x/readme.md", "# no\n");
    write(root, "knowledge/a.md", "# A\n"); write(root, "wiki/home.md", "# Home\n"); write(root, "src/readme.txt", "x");
    const found = discoverCandidateDirectories(root, ["wiki"]);
    assert.deepEqual(found.map((c) => [c.path, c.documents]), [["knowledge", 1], ["docs", 1], ["wiki", 1]].sort((a, b) => 0) as any);
  });

  await t.test("rejects traversal, absolute, Poimen-managed and symlinked directories", { skip: process.platform === "win32" }, () => {
    const root = repo(); const outside = repo(); write(outside, "secret.md", "# s\n");
    fs.symlinkSync(outside, path.join(root, "linked"));
    for (const bad of ["../x", "/etc", ".poimen-project/knowledge", "linked", "missing"]) assert.throws(() => normalizeSourceDirectory(root, bad), Error, bad);
  });

  await t.test("indexes without modifying documents or requiring frontmatter; preserves a user-owned index.md", () => {
    const root = repo();
    write(root, "docs/index.md", "USER OWNED INDEX\n"); write(root, "docs/billing.md", "# Billing rules\nplain text, no frontmatter\n");
    const before = fs.readFileSync(path.join(root, "docs/index.md"), "utf8");
    const { entries } = buildAdoptionEntries(root, ["docs"]);
    assert.ok(entries.every((e) => e.status === "draft" && e.trust === "draft" && e.provenance === "adopted"));
    assert.equal(fs.readFileSync(path.join(root, "docs/index.md"), "utf8"), before);
    assert.equal(entries.find((e) => e.path === "docs/billing.md")!.title, "Billing rules");
  });

  await t.test("detects changed, deleted, moved and duplicate documents, and reports title collisions as warnings", () => {
    const root = repo();
    write(root, "docs/a.md", "# Alpha\none\n"); write(root, "docs/b.md", "# Beta\ntwo\n"); write(root, "docs/c.md", "# Gamma\nthree\n");
    const first = buildAdoptionEntries(root, ["docs"]).entries;
    const previous: any = { entries: first };
    write(root, "docs/a.md", "# Alpha\nONE CHANGED\n");
    fs.rmSync(path.join(root, "docs/b.md"));
    fs.renameSync(path.join(root, "docs/c.md"), path.join(root, "docs/moved.md"));
    write(root, "docs/copy.md", "# Alpha\nONE CHANGED\n");       // duplicate of a.md
    write(root, "docs/other/alpha.md", "# Alpha\ndifferent\n");   // same title, different content
    const next = buildAdoptionEntries(root, ["docs"]).entries;
    const diff = diffAdoption(previous, next);
    assert.deepEqual(diff.changed, ["docs/a.md"]);
    assert.deepEqual(diff.deleted, ["docs/b.md"]);
    assert.deepEqual(diff.moved, [{ from: "docs/c.md", to: "docs/moved.md" }]);
    assert.ok(diff.duplicates.includes("docs/copy.md"));
    assert.ok(diff.collisions.length >= 2);
    assert.ok(next.every((entry) => !("conflicts_with" in entry)));
  });

  await t.test("handles a large documentation tree within bounds", () => {
    const root = repo();
    for (let i = 0; i < 300; i += 1) write(root, `docs/sec${i % 10}/page-${i}.md`, `# Page ${i}\nbody ${i}\n`);
    const { entries, truncated } = buildAdoptionEntries(root, ["docs"]);
    assert.equal(entries.length, 300); assert.equal(truncated, false);
  });

  await t.test("context selection loads only relevant adopted documents, as unverified drafts, and flags edits as stale", () => {
    const control = repo(); execFileSync("git", ["init", "--quiet"], { cwd: control });
    write(control, "docs/refunds.md", "# Refund handling\nrefunds reversal rules\n"); write(control, "docs/shipping.md", "# Shipping carriers\ncarrier rules\n");
    const { entries } = buildAdoptionEntries(control, ["docs"]);
    const index: any = { schema_version: 1, repo_id: "svc", mode: "index", enrich_authorized: false, sources: ["docs"], generated_at: "2026-12-06T00:00:00Z", truncated: false, entries };
    write(control, adoptionIndexRelative(".atlas-project", "svc"), renderAdoptionIndex(index));
    const input: any = { controlRoot: control, namespace: "atlas", project: { repo: { id: "svc" }, context: { mode: "knowledge-aware" } }, local: {}, taskId: "T-1", phase: "analysis",
      repositories: { primary: "svc", supporting: [] }, contextMode: "knowledge-aware", changedPaths: [], topics: ["refunds"], now: "2026-12-06T00:00:00Z" };
    const result = resolveTaskContext(input);
    assert.deepEqual(result.selected_context.map((e) => e.relative_path), ["docs/refunds.md"]);
    assert.equal(result.selected_context[0]!.trust, "draft");
    assert.equal(result.telemetry.document_bodies_loaded, 1);
    write(control, "docs/refunds.md", "# Refund handling\nEDITED after indexing\n");
    const stale = resolveTaskContext(input);
    assert.equal(stale.selected_context[0]!.trust, "stale");
  });
});
