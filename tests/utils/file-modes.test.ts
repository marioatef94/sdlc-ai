import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { applyStaged } from "../../src/utils/filesystem.js";
import { applyPlanWithValidation } from "../../src/materialization/executor.js";
import { cleanup, makeRepo } from "../helpers.js";

const posix = process.platform !== "win32";
const roots: string[] = [];
afterEach(() => { while (roots.length) cleanup(roots.pop()!); });

describe("file permission preservation (F09)", () => {
  it("replacing a sticky 01755 file keeps the sticky bit and rwx bits", () => {
    if (!posix) return;
    const root = makeRepo(); roots.push(root);
    const file = path.join(root, "sticky.txt");
    fs.writeFileSync(file, "old");
    fs.chmodSync(file, 0o1755);
    applyStaged(root, [{ relPath: "sticky.txt", content: "new" }]);
    expect(fs.readFileSync(file, "utf8")).toBe("new");
    expect(fs.statSync(file).mode & 0o7777).toBe(0o1755);
  });

  it("replacing a setuid/setgid file deliberately drops the set-id bits", () => {
    if (!posix) return;
    const root = makeRepo(); roots.push(root);
    const file = path.join(root, "setid.txt");
    fs.writeFileSync(file, "old");
    fs.chmodSync(file, 0o6755);
    applyStaged(root, [{ relPath: "setid.txt", content: "new" }]);
    expect(fs.statSync(file).mode & 0o7777).toBe(0o755);
  });

  it("rollback after deleting a 0600 file recreates it as 0600 under umask 022", () => {
    if (!posix) return;
    const root = makeRepo(); roots.push(root);
    const rel = ".poimen-project/secret.yaml";
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "private: true\n");
    fs.chmodSync(file, 0o600);
    const savedUmask = process.umask(0o022);
    try {
      expect(() => applyPlanWithValidation({ root }, { entries: [{
        path: rel, action: "DELETE", owner: "core", reason: "test rollback mode",
      }] }, () => { throw new Error("post-write validation failed"); })).toThrow(/post-write validation failed/);
    } finally { process.umask(savedUmask); }
    expect(fs.readFileSync(file, "utf8")).toBe("private: true\n");
    expect(fs.statSync(file).mode & 0o7777).toBe(0o600);
  });
});
