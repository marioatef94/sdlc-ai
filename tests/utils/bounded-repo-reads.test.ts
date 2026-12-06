import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "../test-api.js";
import { inferRepoId } from "../../src/config/scope.js";
import { MAX_REPOSITORY_TEXT_BYTES } from "../../src/utils/filesystem.js";

describe("bounded repository reads", () => {
  it("does not read an oversized package.json when inferring identity", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-bounded-"));
    const dir = path.join(root, "fallback-name");
    fs.mkdirSync(dir);
    const filler = "x".repeat(MAX_REPOSITORY_TEXT_BYTES + 10);
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "huge-name", filler }));
    expect(inferRepoId(dir)?.evidence).toBe("repo directory name");
  });

  it("still reads a normal package.json", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-bounded-"));
    const dir = path.join(root, "fallback-name");
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "real-name" }));
    expect(inferRepoId(dir)?.evidence).toBe("package.json name");
  });
});
