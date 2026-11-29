import { describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { applyStaged, readBoundedText, resolveManagedPath, writeContainedFile } from "../../src/utils/filesystem.js";

// SEC-01 / SEC-04 regression: managed writes must never escape the repo through a
// symlinked ancestor, including one sitting above directories that do not exist yet.

function fixture(): { root: string; outside: string; cleanup: () => void } {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-contain-"));
  const root = path.join(base, "repo");
  const outside = path.join(base, "outside");
  fs.mkdirSync(root);
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, "sentinel.txt"), "untouched");
  return { root, outside, cleanup: () => fs.rmSync(base, { recursive: true, force: true }) };
}

function link(target: string, at: string): boolean {
  try {
    fs.symlinkSync(target, at, process.platform === "win32" ? "junction" : "dir");
    return true;
  } catch {
    return false; // symlink privileges are not universal on Windows
  }
}

function listing(dir: string): string[] {
  return fs.readdirSync(dir, { recursive: true }).map(String).sort();
}

describe("managed write containment", () => {
  it("rejects a write below a not-yet-created directory under an out-of-root symlink", () => {
    const { root, outside, cleanup } = fixture();
    try {
      if (!link(outside, path.join(root, "linked"))) return;
      expect(() => resolveManagedPath(root, "linked/new/deeper/file.md")).toThrow(/symlink outside the repo/);
      expect(() => applyStaged(root, [{ relPath: "linked/new/file.md", content: "x" }])).toThrow(/symlink outside the repo/);
      expect(listing(outside)).toEqual(["sentinel.txt"]);
    } finally {
      cleanup();
    }
  });

  it("rejects an out-of-root symlink at the leaf", () => {
    const { root, outside, cleanup } = fixture();
    try {
      try {
        fs.symlinkSync(path.join(outside, "sentinel.txt"), path.join(root, "AGENTS.md"));
      } catch {
        return;
      }
      expect(() => applyStaged(root, [{ relPath: "AGENTS.md", content: "overwrite" }])).toThrow(/symlink outside the repo/);
      expect(fs.readFileSync(path.join(outside, "sentinel.txt"), "utf8")).toBe("untouched");
    } finally {
      cleanup();
    }
  });

  it("still allows symlinks that stay inside the repo", () => {
    const { root, cleanup } = fixture();
    try {
      fs.mkdirSync(path.join(root, "real"));
      if (!link(path.join(root, "real"), path.join(root, "alias"))) return;
      applyStaged(root, [{ relPath: "alias/new/file.md", content: "ok" }]);
      expect(fs.readFileSync(path.join(root, "real/new/file.md"), "utf8")).toBe("ok");
    } finally {
      cleanup();
    }
  });

  it("rollback restores only committed targets and never writes through a leaf symlink", () => {
    const { root, outside, cleanup } = fixture();
    try {
      fs.writeFileSync(path.join(root, "a.md"), "original-a");
      let calls = 0;
      expect(() =>
        applyStaged(root, [
          { relPath: "a.md", content: "new-a" },
          { relPath: "b.md", content: "new-b" },
        ], {
          renameSync: (from, to) => {
            calls += 1;
            if (calls === 2) {
              const err = new Error("injected") as NodeJS.ErrnoException;
              err.code = "EIO";
              throw err;
            }
            fs.renameSync(from, to);
          },
        }),
      ).toThrow(/rolled back/);
      expect(fs.readFileSync(path.join(root, "a.md"), "utf8")).toBe("original-a");
      expect(fs.existsSync(path.join(root, "b.md"))).toBe(false);
      expect(listing(root).filter((f) => f.includes("poimen-tmp"))).toEqual([]);
      expect(listing(outside)).toEqual(["sentinel.txt"]);
    } finally {
      cleanup();
    }
  });

  it("writeContainedFile refuses ancestors that alias outside the root", () => {
    const { root, outside, cleanup } = fixture();
    try {
      if (!link(outside, path.join(root, ".poimen-local"))) return;
      expect(() => writeContainedFile(root, path.join(root, ".poimen-local/tasks/T-1/backup.patch"), "x")).toThrow(/symlink outside the repo|outside/);
      expect(listing(outside)).toEqual(["sentinel.txt"]);
      writeContainedFile(root, path.join(root, "state/ok.txt"), "fine");
      expect(fs.readFileSync(path.join(root, "state/ok.txt"), "utf8")).toBe("fine");
    } finally {
      cleanup();
    }
  });
  it("readBoundedText rejects oversized repository-controlled files (SEC-11)", () => {
    const { root, cleanup } = fixture();
    try {
      const file = path.join(root, "catalog.yaml");
      fs.writeFileSync(file, "a: 1\n");
      expect(readBoundedText(file, 64, "catalog")).toBe("a: 1\n");
      fs.writeFileSync(file, "x".repeat(65));
      expect(() => readBoundedText(file, 64, "catalog")).toThrow(/too large/);
    } finally {
      cleanup();
    }
  });
  it("updates an in-repo leaf symlink through to its target instead of replacing the link", () => {
    const { root, cleanup } = fixture();
    try {
      fs.writeFileSync(path.join(root, "AGENTS.md"), "shared\n");
      try { fs.symlinkSync("AGENTS.md", path.join(root, "CLAUDE.md")); } catch { return; }
      applyStaged(root, [{ relPath: "CLAUDE.md", content: "updated\n" }]);
      expect(fs.lstatSync(path.join(root, "CLAUDE.md")).isSymbolicLink()).toBe(true);
      expect(fs.readFileSync(path.join(root, "AGENTS.md"), "utf8")).toBe("updated\n");
    } finally {
      cleanup();
    }
  });

  it("rollback restores a file without touching an untouched leaf symlink that points outside", () => {
    const { root, outside, cleanup } = fixture();
    try {
      fs.writeFileSync(path.join(root, "a.md"), "original-a");
      try { fs.symlinkSync(path.join(outside, "sentinel.txt"), path.join(root, "external-link")); } catch { return; }
      let calls = 0;
      expect(() => applyStaged(root, [{ relPath: "a.md", content: "new-a" }, { relPath: "b.md", content: "new-b" }], {
        renameSync: (from, to) => { calls += 1; if (calls === 2) { const err = new Error("injected") as NodeJS.ErrnoException; err.code = "EIO"; throw err; } fs.renameSync(from, to); },
      })).toThrow(/rolled back/);
      expect(fs.readFileSync(path.join(root, "a.md"), "utf8")).toBe("original-a");
      expect(fs.lstatSync(path.join(root, "external-link")).isSymbolicLink()).toBe(true);
      expect(fs.readFileSync(path.join(outside, "sentinel.txt"), "utf8")).toBe("untouched");
    } finally {
      cleanup();
    }
  });

  it("allows a first path segment that merely starts with two dots", () => {
    const { root, cleanup } = fixture();
    try {
      applyStaged(root, [{ relPath: "..notes/file.md", content: "ok" }]);
      expect(fs.readFileSync(path.join(root, "..notes/file.md"), "utf8")).toBe("ok");
      expect(() => resolveManagedPath(root, "../escape.md")).toThrow(/unsafe managed path/i);
    } finally {
      cleanup();
    }
  });

  it("readBoundedText refuses a FIFO instead of blocking (SEC-11)", () => {
    if (process.platform === "win32") return;
    const { root, cleanup } = fixture();
    try {
      const fifo = path.join(root, "catalog.yaml");
      const made = spawnSync("mkfifo", [fifo]);
      if (made.status !== 0) return;
      expect(() => readBoundedText(fifo, 64, "catalog")).toThrow(/not a regular file/);
    } finally {
      cleanup();
    }
  });
});
