import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { readBoundedText } from "../../src/utils/filesystem.js";
import { validateKnowledgeRoot } from "../../src/knowledge/validator.js";
import { defaultContextResolverIo } from "../../src/context/index-reader.js";

// R11: bounded reads use one descriptor, refuse non-regular files without blocking,
// and cap both per-file and aggregate bytes.

const dirs: string[] = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true }); });
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-bounded-")); dirs.push(d); return d;
}
const posix = process.platform !== "win32";

function doc(extra = ""): string {
  return `---\nstatus: draft\n---\n# T\n${extra}\n`;
}

function knowledge(root: string, docs: Record<string, string>): string {
  const k = path.join(root, "knowledge");
  fs.mkdirSync(k, { recursive: true });
  fs.writeFileSync(path.join(k, "index.md"), "# Index\n");
  for (const [name, text] of Object.entries(docs)) fs.writeFileSync(path.join(k, name), text);
  return k;
}

describe("bounded repository reads (R11)", () => {
  it.each([posix])("refuses a FIFO quickly without hanging", (isPosix: boolean) => {
    if (!isPosix) return;
    const fifo = path.join(tmp(), "pipe.md");
    execFileSync("mkfifo", [fifo]);
    // Run in a child with a hard timeout so an unfixed (blocking) read cannot hang the suite.
    const moduleUrl = pathToFileURL(path.resolve(import.meta.dirname, "../../src/utils/filesystem.js")).href;
    const indexUrl = pathToFileURL(path.resolve(import.meta.dirname, "../../src/context/index-reader.js")).href;
    const script = `
      const { readBoundedText } = await import(${JSON.stringify(moduleUrl)});
      const { defaultContextResolverIo } = await import(${JSON.stringify(indexUrl)});
      const f = ${JSON.stringify(fifo)};
      const io = defaultContextResolverIo();
      for (const fn of [() => readBoundedText(f, 1024, "pipe"), () => io.readIndex(f), () => io.readDocument(f), () => io.readFrontmatter(f)]) {
        try { fn(); console.log("READ"); } catch (e) { console.log(/not a regular file/.test(String(e.message)) ? "REFUSED" : "OTHER " + e.message); }
      }`;
    const started = Date.now();
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8", timeout: 5000 });
    expect(result.error).toBeUndefined();
    expect(result.stdout.trim().split("\n")).toEqual(["REFUSED", "REFUSED", "REFUSED", "REFUSED"]);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("refuses a directory and caps a file that exceeds the limit", () => {
    const d = tmp();
    expect(() => readBoundedText(d, 1024, "dir")).toThrow(/not a regular file/);
    const f = path.join(d, "a.txt");
    fs.writeFileSync(f, "x".repeat(65));
    expect(() => readBoundedText(f, 64, "a")).toThrow(/too large/);
    fs.writeFileSync(f, "x".repeat(64));
    expect(readBoundedText(f, 64, "a")).toHaveLength(64);
  });

  it("refuses oversized knowledge documents through the validator", () => {
    const k = knowledge(tmp(), { "big.md": doc("x".repeat(2 * 1024 * 1024 + 10)) });
    expect(() => validateKnowledgeRoot(k, "repo")).toThrow(/too large/);
  });

  it("refuses oversized index and document bodies through context resolution IO", () => {
    const k = knowledge(tmp(), {});
    const big = path.join(k, "big.md");
    fs.writeFileSync(big, "x".repeat(2 * 1024 * 1024 + 1));
    fs.writeFileSync(path.join(k, "index.md"), "x".repeat(2 * 1024 * 1024 + 1));
    const io = defaultContextResolverIo();
    expect(() => io.readIndex(path.join(k, "index.md"))).toThrow(/too large/);
    expect(() => io.readDocument(big)).toThrow(/too large/);
  });

  it("enforces an aggregate byte budget across a validation run", () => {
    const docs: Record<string, string> = {};
    for (let i = 0; i < 5; i++) docs[`d${i}.md`] = doc("y".repeat(200));
    const k = knowledge(tmp(), docs);
    expect(() => (validateKnowledgeRoot as (...a: unknown[]) => unknown)(k, "repo", false, "knowledge", { aggregateLimitBytes: 600 })).toThrow(/aggregate read budget/);
    expect(() => (validateKnowledgeRoot as (...a: unknown[]) => unknown)(k, "repo", false, "knowledge", { aggregateLimitBytes: 1024 * 1024 })).not.toThrow();
  });
});
