import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { readBoundedYaml, parseYamlText } from "../../src/utils/yaml-files.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-yaml-"));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test("bounded YAML loading", async (t) => {
  await t.test("parses valid YAML", () => {
    const file = path.join(dir, "ok.yaml"); fs.writeFileSync(file, "a: 1\n");
    assert.deepEqual(readBoundedYaml(file), { a: 1 });
  });
  await t.test("reports malformed YAML with the file and a recovery hint", () => {
    const file = path.join(dir, "bad.yaml"); fs.writeFileSync(file, "a: [unclosed\n");
    assert.throws(() => readBoundedYaml(file, "project.yaml"), /project\.yaml is not valid YAML.*nothing was changed/s);
  });
  await t.test("rejects oversized files", () => {
    const file = path.join(dir, "big.yaml"); fs.writeFileSync(file, "a: " + "x".repeat(2048));
    assert.throws(() => readBoundedYaml(file, "big.yaml", 1024), /too large/);
  });
  await t.test("does not follow symlinks", { skip: process.platform === "win32" }, () => {
    const secret = path.join(dir, "secret.txt"); fs.writeFileSync(secret, "token: leaked\n");
    const link = path.join(dir, "link.yaml"); fs.symlinkSync(secret, link);
    assert.throws(() => readBoundedYaml(link, "link.yaml"));
  });
  await t.test("rejects directories and alias bombs", () => {
    assert.throws(() => readBoundedYaml(dir, "dir"));
    const bomb = "a: &a [x]\n" + Array.from({ length: 200 }, (_, i) => `k${i}: *a`).join("\n");
    assert.throws(() => parseYamlText(bomb, "bomb.yaml"), /not valid YAML/);
  });
});

import { readContainedTextIfExists, readTextIfExists } from "../../src/utils/filesystem.js";

test("filesystem reads for previews stay inside the repository", async (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-contain-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  fs.writeFileSync(path.join(repo, "inside.txt"), "hello");
  const outside = path.join(dir, "outside-secret.txt"); fs.writeFileSync(outside, "SECRET");
  await t.test("missing files read as undefined", () => assert.equal(readTextIfExists(path.join(repo, "nope")), undefined));
  await t.test("contained files are readable", () => assert.equal(readContainedTextIfExists(repo, "inside.txt"), "hello"));
  await t.test("symlinks to outside content are never disclosed", { skip: process.platform === "win32" }, () => {
    fs.symlinkSync(outside, path.join(repo, "leak.txt"));
    assert.equal(readContainedTextIfExists(repo, "leak.txt"), undefined);
  });
  await t.test("traversal is refused", () => assert.equal(readContainedTextIfExists(repo, "../outside-secret.txt"), undefined));
});
