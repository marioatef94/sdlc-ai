import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { fixture, dirs } from "../models/routing-fixture.js";
import { runKnowledgeAdoptCommand } from "../../src/commands/knowledge-adopt-command.js";

test("knowledge adopt command", async (t) => {
  t.after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
  const { root, t: harness } = await fixture("manual", false);
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs/design.md"), "# Design notes\ncontent\n");
  const out: string[] = [];
  const deps: any = { ...harness.deps, out: (l: string) => out.push(l), isInteractive: () => false };
  const base = { dirs: [], dryRun: false, yes: false, json: true };
  const indexFile = () => fs.readdirSync(path.join(root, ".poimen-project"), { recursive: true }).map(String).filter((f) => f.includes("knowledge-adoption"));

  await t.test("requires an explicit mode when non-interactive and writes nothing", async () => {
    await assert.rejects(runKnowledgeAdoptCommand(root, base, deps), /--mode/);
    assert.deepEqual(indexFile(), []);
  });
  await t.test("rejects invalid modes", async () => assert.rejects(runKnowledgeAdoptCommand(root, { ...base, mode: "nope" }, deps), /Invalid --mode/));
  await t.test("cancel and dry-run never write", async () => {
    assert.equal(await runKnowledgeAdoptCommand(root, { ...base, mode: "cancel" }, deps), 0);
    assert.equal(await runKnowledgeAdoptCommand(root, { ...base, mode: "index", dryRun: true }, deps), 0);
    assert.deepEqual(indexFile(), []);
  });
  await t.test("writing the index needs --yes and leaves documents untouched", async () => {
    await assert.rejects(runKnowledgeAdoptCommand(root, { ...base, mode: "index" }, deps), /--yes/);
    assert.equal(await runKnowledgeAdoptCommand(root, { ...base, mode: "index", yes: true }, deps), 0);
    assert.equal(indexFile().length > 0, true);
    assert.equal(fs.readFileSync(path.join(root, "docs/design.md"), "utf8"), "# Design notes\ncontent\n");
  });
  await t.test("migrate copies without removing originals or overwriting", async () => {
    assert.equal(await runKnowledgeAdoptCommand(root, { ...base, mode: "migrate", yes: true }, deps), 0);
    assert.equal(fs.existsSync(path.join(root, "docs/design.md")), true);
    assert.equal(fs.existsSync(path.join(root, ".poimen-project/knowledge/adopted/docs/design.md")), true);
  });
});
