import { describe, expect, it } from "../test-api.js";
import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readBoundedInput, SUMMARY_HOOK_INPUT_LIMIT } from "../../src/commands/summary-hook-input.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(HERE, "..", "..", "dist", "cli.js");

function withFile<T>(content: string | Buffer, run: (fd: number) => T): T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-hook-input-"));
  const file = path.join(dir, "input");
  fs.writeFileSync(file, content);
  const fd = fs.openSync(file, "r");
  try { return run(fd); } finally { fs.closeSync(fd); fs.rmSync(dir, { recursive: true, force: true }); }
}

function hook(stdin: string | Buffer) {
  const { CLAUDECODE: _a, POIMEN_SUMMARY_HOOK: _b, ...env } = process.env;
  return spawnSync(process.execPath, [CLI, "context", "summary-hook"], { input: stdin, encoding: "utf8", timeout: 30_000, env, maxBuffer: 16 * 1024 * 1024 });
}

describe("summary hook input budget (P-03)", () => {
  it("documents a 1 MiB budget", () => {
    expect(SUMMARY_HOOK_INPUT_LIMIT).toBe(1024 * 1024);
  });

  it("returns input at the limit and drops input one byte above it", () => {
    expect(withFile(Buffer.alloc(100, "a"), (fd) => readBoundedInput(fd, 100))?.length).toBe(100);
    expect(withFile(Buffer.alloc(101, "a"), (fd) => readBoundedInput(fd, 100))).toBe(undefined);
    expect(withFile("", (fd) => readBoundedInput(fd, 100))).toBe("");
    expect(withFile(Buffer.alloc(SUMMARY_HOOK_INPUT_LIMIT + 1, "a"), (fd) => readBoundedInput(fd))).toBe(undefined);
  });

  it("never consumes more than one byte past the limit", () => {
    withFile(Buffer.alloc(10_000, "a"), (fd) => {
      expect(readBoundedInput(fd, 100)).toBe(undefined);
      const rest = Buffer.alloc(20_000);
      expect(fs.readSync(fd, rest, 0, rest.length, null)).toBe(10_000 - 101);
    });
  });

  it("exits quietly for oversize, malformed and empty input through the CLI entry point", () => {
    const oversize = JSON.stringify({ tool_name: "Bash", tool_input: { command: "poimen context phase-end --task T-1 --phase requirements" }, tool_response: { stdout: `NEXT ${"x".repeat(SUMMARY_HOOK_INPUT_LIMIT)}` } });
    for (const input of [oversize, "{not json", "", "[]", "null"]) {
      const result = hook(input);
      expect(result.status).toBe(0);
      expect(result.stdout).toBe("");
      expect(result.stderr).toBe("");
    }
  });

  it("keeps a valid payload whose writer pauses longer than five seconds (R-09)", async () => {
    const module = pathToFileURL(path.resolve(HERE, "..", "..", "dist", "commands", "summary-hook-input.js")).href;
    // Touching process.stdin.isTTY, as the CLI does, puts the pipe in non-blocking mode.
    const script = `const { readBoundedInput } = await import(${JSON.stringify(module)}); process.stdin.isTTY; process.stdout.write(String(readBoundedInput(0)));`;
    const child = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (data) => { out += data; });
    child.stdin.on("error", () => {});
    child.stdin.write("first-");
    setTimeout(() => child.stdin.end("second"), 7_000);
    await new Promise((resolve) => child.on("close", resolve));
    expect(out).toBe("first-second");
  });

  // Windows pipe reads block, so the reader cannot time out there; the host's own hook timeout applies.
  if (process.platform !== "win32") {
    it("gives up on a stalled writer after the budget in elapsed time, not more (N-6)", async () => {
      const module = pathToFileURL(path.resolve(HERE, "..", "..", "dist", "commands", "summary-hook-input.js")).href;
      const budget = 2_000;
      const script = `const { readBoundedInput } = await import(${JSON.stringify(module)}); process.stdin.isTTY; const start = Date.now(); const result = readBoundedInput(0, 1024, ${budget}); process.stdout.write(JSON.stringify({ result: result ?? null, elapsed: Date.now() - start }));`;
      const child = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: ["pipe", "pipe", "pipe"] });
      let out = "";
      child.stdout.on("data", (data) => { out += data; });
      child.stdin.on("error", () => {});
      child.stdin.write("partial");
      await new Promise((resolve) => child.on("close", resolve));
      child.stdin.destroy();
      const { result, elapsed } = JSON.parse(out) as { result: string | null; elapsed: number };
      expect(result).toBe(null);
      expect(elapsed >= budget).toBe(true);
      // Counting 5 ms waits overran by about 25 % (2.5 s here); a deadline stays within scheduling noise.
      expect(elapsed < budget + 300).toBe(true);
    });
  }

  it("exits quietly for a payload exactly at the limit", () => {
    const base = JSON.stringify({ tool_name: "Read", pad: "" });
    const payload = JSON.stringify({ tool_name: "Read", pad: "p".repeat(SUMMARY_HOOK_INPUT_LIMIT - Buffer.byteLength(base)) });
    expect(Buffer.byteLength(payload)).toBe(SUMMARY_HOOK_INPUT_LIMIT);
    const result = hook(payload);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("");
  });
});
