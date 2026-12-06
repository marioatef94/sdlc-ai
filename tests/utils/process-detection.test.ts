import { describe, expect, it } from "../test-api.js";
import type { spawnSync } from "node:child_process";
import {
  createVersionProbe,
  excludeUntrustedCandidates,
  normalizeWindowsCandidates,
} from "../../src/utils/process-detection.js";

type SpawnCall = {
  command: string;
  args: readonly string[];
  options: Record<string, unknown>;
};

function result(status: number | null, stdout = "", error?: NodeJS.ErrnoException) {
  return { status, stdout, stderr: "", error } as any;
}

function fakeSpawn(
  implementation: (call: SpawnCall) => ReturnType<typeof result>,
): { spawn: typeof spawnSync; calls: SpawnCall[] } {
  const calls: SpawnCall[] = [];
  const spawn = ((command: string, args: readonly string[], options: Record<string, unknown>) => {
    const call = { command, args, options };
    calls.push(call);
    return implementation(call);
  }) as typeof spawnSync;
  return { spawn, calls };
}

describe("runtime process detection", () => {
  it("normalizes and case-insensitively deduplicates all Windows candidates", () => {
    expect(
      normalizeWindowsCandidates(
        '  "C:\\Program Files\\nodejs\\claude.cmd"  \r\n' +
          "C:\\Program Files\\nodejs\\.\\claude.cmd\n" +
          "c:\\PROGRAM FILES\\nodejs\\claude.CMD\n\n",
      ),
    ).toEqual(["C:\\Program Files\\nodejs\\claude.cmd"]);
  });

  it("skips an extensionless shim and executes the following .cmd path with spaces", () => {
    const f = fakeSpawn(({ command }) =>
      command === "where.exe"
        ? result(
            0,
            "C:\\Program Files\\nodejs\\claude\r\n" +
              "C:\\Program Files\\nodejs\\claude.cmd\r\n",
          )
        : result(0, "2.1.205 (Claude Code)\r\n"),
    );
    const probe = createVersionProbe({
      platform: "win32",
      spawnSync: f.spawn,
      comSpec: "C:\\Windows\\System32\\cmd.exe",
    });

    expect(probe("claude", ["--version"])).toEqual({
      ok: true,
      output: "2.1.205 (Claude Code)",
    });
    expect(f.calls.map((call) => call.command)).toEqual([
      "where.exe",
      "C:\\Windows\\System32\\cmd.exe",
    ]);
    expect(f.calls[1]!.args).toEqual([
      "/d",
      "/v:off",
      "/s",
      "/c",
      '""C:\\Program Files\\nodejs\\claude.cmd" --version"',
    ]);
    expect(f.calls[1]!.options).not.toHaveProperty("shell", true);
    expect(f.calls[1]!.options).toHaveProperty("windowsVerbatimArguments", true);
  });

  it("detects Codex when Windows exposes only an extensionless native launcher", () => {
    const launcher = "C:\\Program Files\\WindowsApps\\OpenAI.Codex\\codex";
    const f = fakeSpawn(({ command }) =>
      command === "where.exe"
        ? result(0, `${launcher}\r\n`)
        : result(0, "codex-cli 0.146.0\r\n"),
    );
    const probe = createVersionProbe({ platform: "win32", spawnSync: f.spawn });

    expect(probe("codex", ["--version"])).toEqual({
      ok: true,
      output: "codex-cli 0.146.0",
    });
    expect(f.calls.map((call) => call.command)).toEqual(["where.exe", launcher]);
    expect(f.calls[1]!.options).not.toHaveProperty("shell", true);
  });

  it("tries the next compatible Windows candidate after an earlier failure", () => {
    const f = fakeSpawn(({ command }) => {
      if (command === "where.exe") {
        return result(
          0,
          "C:\\Tools\\agent.exe\nC:\\Program Files\\Agent\\agent.cmd\n",
        );
      }
      if (command === "C:\\Tools\\agent.exe") return result(1, "", undefined);
      return result(0, "agent 1.2.3");
    });
    const probe = createVersionProbe({
      platform: "win32",
      spawnSync: f.spawn,
      comSpec: "cmd.exe",
    });

    expect(probe("agent").ok).toBe(true);
    expect(f.calls.map((call) => call.command)).toEqual([
      "where.exe",
      "C:\\Tools\\agent.exe",
      "cmd.exe",
    ]);
  });

  it.each([
    [".exe", false],
    [".cmd", true],
    [".bat", true],
  ])("handles compatible Windows %s launchers", (extension, throughCmd) => {
    const launcher = `C:\\Program Files\\Agent\\agent${extension}`;
    const f = fakeSpawn(({ command }) =>
      command === "where.exe" ? result(0, launcher) : result(0, "1.2.3"),
    );
    const probe = createVersionProbe({
      platform: "win32",
      spawnSync: f.spawn,
      comSpec: "cmd.exe",
    });

    expect(probe("agent").ok).toBe(true);
    expect(f.calls[1]!.command).toBe(throughCmd ? "cmd.exe" : launcher);
    if (throughCmd) expect(f.calls[1]!.args[4]).toBe(`""${launcher}" --version"`);
  });

  it("does not execute PowerShell shims when discovery succeeds", () => {
    const f = fakeSpawn(({ command }) =>
      command === "where.exe"
        ? result(0, "C:\\Tools\\agent.ps1\n")
        : result(0, "should not run"),
    );
    const probe = createVersionProbe({ platform: "win32", spawnSync: f.spawn });

    expect(probe("agent").ok).toBe(false);
    expect(f.calls).toHaveLength(1);
  });

  it("refuses cmd launchers whose discovered paths contain shell metacharacters", () => {
    const f = fakeSpawn(({ command }) => command === "where.exe"
      ? result(0, "C:\\Tools\\safe&whoami\\agent.cmd\r\n")
      : result(0, "must not run"));
    const probe = createVersionProbe({ platform: "win32", spawnSync: f.spawn });
    expect(probe("agent").ok).toBe(false);
    expect(f.calls).toHaveLength(1);
  });

  it("treats non-zero exit and timeout as failures", () => {
    const nonZero = fakeSpawn(() => result(7, "1.2.3"));
    const timedOut = fakeSpawn(() => {
      const error = new Error("timed out") as NodeJS.ErrnoException;
      error.code = "ETIMEDOUT";
      return result(null, "", error);
    });

    expect(
      createVersionProbe({ platform: "linux", spawnSync: nonZero.spawn })("agent").ok,
    ).toBe(false);
    expect(
      createVersionProbe({ platform: "linux", spawnSync: timedOut.spawn })("agent").ok,
    ).toBe(false);
  });

  it("preserves Linux direct execution and explicit argument passing", () => {
    const f = fakeSpawn(() => result(0, "agent 4.5.6"));
    const probe = createVersionProbe({ platform: "linux", spawnSync: f.spawn });

    expect(probe("agent", ["--version"])).toEqual({
      ok: true,
      output: "agent 4.5.6",
    });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]!.command).toBe("agent");
    expect(f.calls[0]!.args).toEqual(["--version"]);
  });

  it("rejects unsafe command names and arguments before process execution", () => {
    const f = fakeSpawn(() => result(0, "unexpected"));
    const probe = createVersionProbe({ platform: "linux", spawnSync: f.spawn });

    expect(probe("agent && whoami").ok).toBe(false);
    expect(probe("agent", ["--version;whoami"]).ok).toBe(false);
    expect(f.calls).toHaveLength(0);
  });
});

describe("untrusted current-directory executables (SEC-01)", () => {
  it("drops candidates located in or below the working directory", () => {
    const repo = "C:\\work\\repo";
    expect(excludeUntrustedCandidates([
      "C:\\work\\repo\\claude.cmd",
      "C:\\WORK\\Repo\\bin\\codex.exe",
      "C:\\work\\repo-other\\claude.exe",
      "C:\\Program Files\\nodejs\\claude.cmd",
    ], repo)).toEqual(["C:\\work\\repo-other\\claude.exe", "C:\\Program Files\\nodejs\\claude.cmd"]);
  });

  it("never launches a planted launcher returned first by where.exe", () => {
    const launched: string[] = [];
    const f = fakeSpawn((call) => {
      if (call.command === "where.exe") return result(0, "C:\\work\\repo\\claude.cmd\r\nC:\\bin\\claude.exe\r\n");
      launched.push(call.command === "cmd.exe" ? String(call.args[4]) : call.command);
      return result(0, "1.0.0");
    });
    const probe = createVersionProbe({ platform: "win32", spawnSync: f.spawn, untrustedDir: "C:\\work\\repo" } as any);
    expect(probe("claude").ok).toBe(true);
    expect(launched).toEqual(["C:\\bin\\claude.exe"]);
  });
});
