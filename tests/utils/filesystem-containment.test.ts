import { describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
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

  // R12 regression: a managed replacement must never broaden an existing file's mode.
  it("preserves an existing private file mode on replacement and rollback (POSIX)", () => {
    if (process.platform === "win32") return;
    const { root, cleanup } = fixture();
    const previous = process.umask(0o022);
    try {
      const privateFile = path.join(root, "state.yaml");
      fs.writeFileSync(privateFile, "v1\n", { mode: 0o600 });
      fs.chmodSync(privateFile, 0o600);
      applyStaged(root, [{ relPath: "state.yaml", content: "v2\n" }]);
      expect(fs.readFileSync(privateFile, "utf8")).toBe("v2\n");
      expect(fs.statSync(privateFile).mode & 0o777).toBe(0o600);

      let calls = 0;
      expect(() =>
        applyStaged(root, [
          { relPath: "state.yaml", content: "v3\n" },
          { relPath: "other.md", content: "x" },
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
      expect(fs.readFileSync(privateFile, "utf8")).toBe("v2\n");
      expect(fs.statSync(privateFile).mode & 0o777).toBe(0o600);

      // A deliberately shared file keeps its broader mode, and new files honor a requested mode.
      const shared = path.join(root, "shared.md");
      fs.writeFileSync(shared, "a");
      fs.chmodSync(shared, 0o664);
      applyStaged(root, [{ relPath: "shared.md", content: "b" }, { relPath: ".poimen-local/new.yaml", content: "n", mode: 0o600 }]);
      expect(fs.statSync(shared).mode & 0o777).toBe(0o664);
      expect(fs.statSync(path.join(root, ".poimen-local/new.yaml")).mode & 0o777).toBe(0o600);
    } finally {
      process.umask(previous);
      cleanup();
    }
  });

  it("refuses two different planned writes to the same file and writes identical ones once", () => {
    const { root, cleanup } = fixture();
    try {
      expect(() => applyStaged(root, [{ relPath: "a.md", content: "1" }, { relPath: "a.md", content: "2" }])).toThrow(/two different planned writes/);
      expect(fs.existsSync(path.join(root, "a.md"))).toBe(false);
      applyStaged(root, [{ relPath: "b.md", content: "same" }, { relPath: "b.md", content: "same" }]);
      expect(fs.readFileSync(path.join(root, "b.md"), "utf8")).toBe("same");
    } finally {
      cleanup();
    }
  });

  it("re-checks containment before a retried rename", () => {
    const { root, outside, cleanup } = fixture();
    try {
      fs.mkdirSync(path.join(root, "dir"));
      let calls = 0;
      expect(() => applyStaged(root, [{ relPath: "dir/f.md", content: "x" }], {
        retryDelayMs: 0,
        renameSync: (from, to) => {
          calls += 1;
          if (calls === 1) {
            // Swap the parent for a link outside the repo, then report a retryable error.
            fs.renameSync(path.join(root, "dir"), path.join(root, "dir-moved"));
            fs.symlinkSync(outside, path.join(root, "dir"), process.platform === "win32" ? "junction" : "dir");
            const err = new Error("busy") as NodeJS.ErrnoException; err.code = "EBUSY"; throw err;
          }
          fs.renameSync(from, to);
        },
      })).toThrow();
      expect(fs.readdirSync(outside)).toEqual(["sentinel.txt"]);
    } finally {
      cleanup();
    }
  });

  it("detects two parent aliases that resolve to the same destination (re-review H1)", () => {
    const { root, cleanup } = fixture();
    try {
      fs.mkdirSync(path.join(root, "real"));
      if (!link(path.join(root, "real"), path.join(root, "alias"))) return;
      expect(() => applyStaged(root, [{ relPath: "real/f.md", content: "1" }, { relPath: "alias/f.md", content: "2" }])).toThrow(/two different planned writes/);
      expect(fs.existsSync(path.join(root, "real/f.md"))).toBe(false);
    } finally {
      cleanup();
    }
  });
  it("refuses to manage a symlinked file and changes nothing (re-review 2)", () => {
    const { root, cleanup } = fixture();
    try {
      fs.mkdirSync(path.join(root, ".git"));
      fs.writeFileSync(path.join(root, ".git/config"), "[core]\n");
      fs.writeFileSync(path.join(root, "AGENTS.md"), "shared\n");
      try { fs.symlinkSync(".git/config", path.join(root, "CLAUDE.md")); fs.symlinkSync("AGENTS.md", path.join(root, "GEMINI.md")); } catch { return; }
      expect(() => applyStaged(root, [{ relPath: "new.md", content: "n" }, { relPath: "CLAUDE.md", content: "managed\n" }])).toThrow(/symbolic link|Git metadata/);
      expect(() => applyStaged(root, [{ relPath: "GEMINI.md", content: "managed\n" }])).toThrow(/symbolic link/);
      expect(fs.lstatSync(path.join(root, "CLAUDE.md")).isSymbolicLink()).toBe(true);
      expect(fs.readFileSync(path.join(root, ".git/config"), "utf8")).toBe("[core]\n");
      expect(fs.readFileSync(path.join(root, "AGENTS.md"), "utf8")).toBe("shared\n");
      expect(fs.existsSync(path.join(root, "new.md"))).toBe(false);
    } finally {
      cleanup();
    }
  });

  it("never writes into Git metadata, directly or through an in-repo parent alias (re-review 2)", () => {
    const { root, cleanup } = fixture();
    try {
      fs.mkdirSync(path.join(root, ".git/hooks"), { recursive: true });
      expect(() => applyStaged(root, [{ relPath: ".git/hooks/pre-commit", content: "x" }])).toThrow(/Git metadata/);
      if (!link(path.join(root, ".git"), path.join(root, "meta"))) return;
      expect(() => applyStaged(root, [{ relPath: "meta/hooks/pre-commit", content: "x" }])).toThrow(/Git metadata/);
      expect(fs.existsSync(path.join(root, ".git/hooks/pre-commit"))).toBe(false);
    } finally {
      cleanup();
    }
  });
  it("never writes into a nested repository's .git (re-review 3 B1)", () => {
    const { root, cleanup } = fixture();
    try {
      fs.mkdirSync(path.join(root, "vendor/lib/.git"), { recursive: true });
      expect(() => applyStaged(root, [{ relPath: "vendor/lib/.git/config", content: "x" }])).toThrow(/Git metadata/);
      expect(fs.existsSync(path.join(root, "vendor/lib/.git/config"))).toBe(false);
    } finally {
      cleanup();
    }
  });

  it("assertNoSymlinkTargets refuses a planned symlink target before anything is written (re-review 3 B2)", async () => {
    const { assertNoSymlinkTargets } = await import("../../src/utils/filesystem.js");
    const { root, cleanup } = fixture();
    try {
      fs.writeFileSync(path.join(root, "AGENTS.md"), "a\n");
      try { fs.symlinkSync("AGENTS.md", path.join(root, "CLAUDE.md")); } catch { return; }
      expect(() => assertNoSymlinkTargets(root, ["AGENTS.md", "CLAUDE.md"])).toThrow(/CLAUDE.md is a symbolic link/);
      expect(() => assertNoSymlinkTargets(root, ["AGENTS.md", "missing.md"])).not.toThrow();
    } finally {
      cleanup();
    }
  });
});
