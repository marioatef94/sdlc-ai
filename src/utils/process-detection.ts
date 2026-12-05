import { spawnSync, type SpawnSyncOptionsWithStringEncoding } from "node:child_process";
import * as path from "node:path";

export interface VersionProbeResult {
  ok: boolean;
  output: string;
}

interface ProcessProbeDependencies {
  platform: NodeJS.Platform;
  spawnSync: typeof spawnSync;
  comSpec?: string;
  /** Directory whose executables must never be trusted (defaults to process.cwd()). */
  untrustedDir?: string;
}

const WINDOWS_LAUNCHER_EXTENSIONS = new Set([".exe", ".cmd", ".bat"]);
const SPAWN_OPTIONS: SpawnSyncOptionsWithStringEncoding = {
  timeout: 5000,
  encoding: "utf8",
  stdio: ["ignore", "pipe", "pipe"],
};

/**
 * Build a safe, non-interactive runtime probe. The dependency boundary makes
 * platform and process execution deterministic in tests.
 */
export function createVersionProbe(
  overrides: Partial<ProcessProbeDependencies> = {},
): (command: string, args?: readonly string[]) => VersionProbeResult {
  const deps: ProcessProbeDependencies = {
    platform: process.platform,
    spawnSync,
    comSpec: process.env.ComSpec,
    ...overrides,
  };

  return (command: string, args: readonly string[] = ["--version"]): VersionProbeResult => {
    if (!/^[a-z][a-z0-9-]*$/i.test(command)) {
      return { ok: false, output: "refused unsafe command name" };
    }
    if (!args.every((arg) => /^--?[a-z0-9][a-z0-9-]*$/i.test(arg))) {
      return { ok: false, output: "refused unsafe command argument" };
    }

    try {
      const candidates = resolveCommandCandidates(command, deps);
      for (const candidate of candidates) {
        const result = runVersionProbe(candidate, args, deps);
        if (result.status === 0 && result.error === undefined) {
          return { ok: true, output: outputOf(result.stdout) };
        }
      }
      return { ok: false, output: "version command did not complete successfully" };
    } catch {
      return { ok: false, output: "version command could not be executed" };
    }
  };
}

/** Default production probe. */
export const probeVersion = createVersionProbe();

function resolveCommandCandidates(command: string, deps: ProcessProbeDependencies): string[] {
  if (deps.platform !== "win32") return [command];

  const where = deps.spawnSync("where.exe", [command], {
    timeout: 3000,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (where.status !== 0 || where.error !== undefined) {
    // Preserve the pre-existing fallback when command discovery itself is unavailable.
    return [command];
  }

  const candidates = excludeUntrustedCandidates(
    normalizeWindowsCandidates(outputOf(where.stdout)),
    deps.untrustedDir ?? process.cwd(),
  );
  const supportedLaunchers = candidates.filter((candidate) =>
    WINDOWS_LAUNCHER_EXTENSIONS.has(path.win32.extname(candidate).toLowerCase()) &&
    (!/\.(cmd|bat)$/i.test(candidate) || isSafeCmdLauncher(candidate)),
  );
  const extensionlessExecutables = candidates.filter((candidate) =>
    path.win32.extname(candidate) === "",
  );

  // Prefer launchers with known Windows execution semantics. Some native CLIs
  // (including packaged Codex builds) are also exposed without an extension;
  // try those directly only after the known launchers have failed. Direct
  // execution does not involve a shell, while unsupported shims such as .ps1
  // remain excluded.
  return [...supportedLaunchers, ...extensionlessExecutables];
}

/**
 * `where.exe` searches the current directory before PATH, so a repository could
 * plant claude.cmd/codex.exe and have it executed. Drop any candidate located in
 * (or below) the untrusted directory; only PATH-resolved binaries are probed.
 */
export function excludeUntrustedCandidates(candidates: readonly string[], untrustedDir: string): string[] {
  const root = path.win32.resolve(untrustedDir).toLowerCase().replace(/[\/]+$/, "");
  return candidates.filter((candidate) => {
    const resolved = path.win32.resolve(candidate).toLowerCase();
    return !(resolved === root || resolved.startsWith(root + "\\"));
  });
}

/** Normalize `where.exe` output while preserving candidate order. */
export function normalizeWindowsCandidates(output: string): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const unquoted =
      trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')
        ? trimmed.slice(1, -1).trim()
        : trimmed;
    if (!unquoted) continue;
    const candidate = path.win32.normalize(unquoted);
    const key = candidate.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(candidate);
  }
  return normalized;
}

function runVersionProbe(
  command: string,
  args: readonly string[],
  deps: ProcessProbeDependencies,
) {
  if (deps.platform === "win32" && /\.(cmd|bat)$/i.test(command)) {
    // cmd.exe parses metacharacters even when Node is invoked with shell:false.
    // Candidate paths come from where.exe, so reject shell-significant names and pass
    // one fully quoted command line with delayed expansion disabled.
    if (!isSafeCmdLauncher(command)) return { status: 1, stdout: "", stderr: "unsafe launcher path" } as any;
    const commandLine = `""${command}" ${args.join(" ")}"`;
    return deps.spawnSync(
      deps.comSpec ?? "cmd.exe",
      ["/d", "/v:off", "/s", "/c", commandLine],
      { ...SPAWN_OPTIONS, windowsVerbatimArguments: true },
    );
  }
  return deps.spawnSync(command, [...args], SPAWN_OPTIONS);
}

function isSafeCmdLauncher(candidate: string): boolean {
  return path.win32.isAbsolute(candidate) && !/["&|<>^%!\r\n]/.test(candidate);
}

function outputOf(value: string | Buffer | null | undefined): string {
  return typeof value === "string" ? value.trim() : value?.toString("utf8").trim() ?? "";
}
