import { describe, expect, it } from "../test-api.js";
import {
  appendSection,
  findSection,
  replaceSection,
} from "../../src/materialization/managed-sections.js";
import { deepMergeOwned, jsonEquals, Json } from "../../src/materialization/merge-engine.js";
import { applyStaged, resolveManagedPath, snapshotDir } from "../../src/utils/filesystem.js";
import { CliError } from "../../src/types/index.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { hashManagedMarkers, managedMarkers } from "../../src/framework/paths.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const ns = buildNamespaceContext("poimen");
const MARKDOWN_MARKERS = managedMarkers(ns);
const HASH_MARKERS = hashManagedMarkers(ns);

describe("managed sections", () => {
  const section = `${MARKDOWN_MARKERS.start}\nPOIMEN CONTENT\n${MARKDOWN_MARKERS.end}`;

  it("replaces only the marked section, preserving surrounding bytes exactly", () => {
    const user = `user before\n\n${MARKDOWN_MARKERS.start}\nold\n${MARKDOWN_MARKERS.end}\n\nuser after\n`;
    const out = replaceSection(user, MARKDOWN_MARKERS, section);
    expect(out.startsWith("user before\n\n")).toBe(true);
    expect(out.endsWith("\n\nuser after\n")).toBe(true);
    expect(out).toContain("POIMEN CONTENT");
    expect(out).not.toContain("old");
  });

  it("appends a section to user content without altering it", () => {
    const out = appendSection("user text\n", section);
    expect(out.startsWith("user text\n")).toBe(true);
    expect(findSection(out, MARKDOWN_MARKERS).kind).toBe("present");
  });

  it("detects malformed (duplicate) markers", () => {
    const bad = `${MARKDOWN_MARKERS.start}\nx\n${MARKDOWN_MARKERS.end}\n${MARKDOWN_MARKERS.start}\ny\n${MARKDOWN_MARKERS.end}`;
    expect(findSection(bad, MARKDOWN_MARKERS).kind).toBe("malformed");
  });

  it("supports hash-comment markers for .gitignore", () => {
    const s = `${HASH_MARKERS.start}\n.poimen-local/\n${HASH_MARKERS.end}`;
    const out = appendSection("node_modules/\n", s);
    expect(findSection(out, HASH_MARKERS).kind).toBe("present");
    expect(out.startsWith("node_modules/\n")).toBe(true);
  });
});

describe("JSON deep merge", () => {
  it("adds Poimen-owned keys and preserves unrelated user keys", () => {
    const user: Json = { permissions: { allow: ["Bash(ls:*)"] }, hooks: { PreToolUse: [] } };
    const owned: Json = { permissions: { deny: [] } };
    const merged = deepMergeOwned(user, owned, { onlyIfMissing: true }) as Record<string, Json>;
    expect(merged.permissions).toEqual({ allow: ["Bash(ls:*)"], deny: [] });
    expect(merged.hooks).toEqual({ PreToolUse: [] });
  });

  it("is idempotent", () => {
    const owned: Json = { permissions: { deny: [] } };
    const once = deepMergeOwned({}, owned, { onlyIfMissing: true });
    const twice = deepMergeOwned(once, owned, { onlyIfMissing: true });
    expect(jsonEquals(once, twice)).toBe(true);
  });
});

describe("filesystem safety boundary", () => {
  function retryableError(code: "EPERM" | "EBUSY" | "EACCES"): NodeJS.ErrnoException {
    return Object.assign(new Error(`injected ${code}`), { code });
  }

  it("rejects path traversal and absolute paths", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-fs-"));
    try {
      expect(() => resolveManagedPath(root, "../outside.txt")).toThrow(CliError);
      expect(() => resolveManagedPath(root, path.join(os.tmpdir(), "abs.txt"))).toThrow(CliError);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("applyStaged rolls back on failure (no partial writes)", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-fs-"));
    try {
      fs.writeFileSync(path.join(root, "a.txt"), "original-a");
      const before = snapshotDir(root);
      expect(() =>
        applyStaged(root, [
          { relPath: "a.txt", content: "new-a" },
          { relPath: "../escape.txt", content: "x" }, // triggers failure mid-plan
        ]),
      ).toThrow(CliError);
      const after = snapshotDir(root);
      expect(after.get("a.txt")).toBe("original-a");
      expect(after.size).toBe(before.size); // no temp/partial files left behind
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("retries a transient rename error and succeeds without temp files", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-fs-"));
    let attempts = 0;
    try {
      applyStaged(root, [{ relPath: "a.txt", content: "new-a" }], {
        retryDelayMs: 0,
        renameSync(oldPath, newPath) {
          attempts += 1;
          if (attempts === 1) throw retryableError("EPERM");
          fs.renameSync(oldPath, newPath);
        },
      });
      expect(attempts).toBe(2);
      expect(fs.readFileSync(path.join(root, "a.txt"), "utf8")).toBe("new-a");
      expect([...snapshotDir(root).keys()]).toEqual(["a.txt"]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("fails after bounded retry exhaustion, restores content, and cleans temp files", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-fs-"));
    let attempts = 0;
    try {
      fs.writeFileSync(path.join(root, "a.txt"), "original-a");
      expect(() =>
        applyStaged(root, [{ relPath: "a.txt", content: "new-a" }], {
          retryCount: 2,
          retryDelayMs: 0,
          renameSync() {
            attempts += 1;
            throw retryableError("EBUSY");
          },
        }),
      ).toThrow(/EBUSY/);
      expect(attempts).toBe(3);
      expect(fs.readFileSync(path.join(root, "a.txt"), "utf8")).toBe("original-a");
      expect([...snapshotDir(root).keys()]).toEqual(["a.txt"]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("does not retry a non-retryable rename error", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-fs-"));
    let attempts = 0;
    try {
      expect(() =>
        applyStaged(root, [{ relPath: "a.txt", content: "new-a" }], {
          retryDelayMs: 0,
          renameSync() {
            attempts += 1;
            throw Object.assign(new Error("injected EINVAL"), { code: "EINVAL" });
          },
        }),
      ).toThrow(/EINVAL/);
      expect(attempts).toBe(1);
      expect(snapshotDir(root).size).toBe(0);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("uses unique temporary names across repeated operations", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-fs-"));
    // applyStaged resolves the root through realpath (see resolveManagedPath),
    // so on macOS the staged temp paths sit under /private/var, not /var.
    const realRoot = fs.realpathSync(root);
    const temporaryNames: string[] = [];
    try {
      for (const content of ["one", "two"]) {
        applyStaged(root, [{ relPath: "a.txt", content }], {
          renameSync(oldPath, newPath) {
            temporaryNames.push(oldPath);
            fs.renameSync(oldPath, newPath);
          },
        });
      }
      expect(new Set(temporaryNames).size).toBe(2);
      expect(temporaryNames.every((name) => path.dirname(name) === realRoot)).toBe(true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("rolls back an earlier file when a later replacement fails", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-fs-"));
    let replacements = 0;
    try {
      fs.writeFileSync(path.join(root, "a.txt"), "original-a");
      fs.writeFileSync(path.join(root, "b.txt"), "original-b");
      expect(() =>
        applyStaged(root, [
          { relPath: "a.txt", content: "new-a" },
          { relPath: "b.txt", content: "new-b" },
        ], {
          retryCount: 0,
          renameSync(oldPath, newPath) {
            replacements += 1;
            if (replacements === 2) throw retryableError("EACCES");
            fs.renameSync(oldPath, newPath);
          },
        }),
      ).toThrow(/EACCES/);
      expect(fs.readFileSync(path.join(root, "a.txt"), "utf8")).toBe("original-a");
      expect(fs.readFileSync(path.join(root, "b.txt"), "utf8")).toBe("original-b");
      expect([...snapshotDir(root).keys()].sort()).toEqual(["a.txt", "b.txt"]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
