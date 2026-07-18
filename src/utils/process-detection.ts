import { spawnSync } from "node:child_process";

/**
 * Safe, non-interactive runtime probe: `<cmd> --version` with a hard timeout.
 * Never opens an interactive session; absence is a normal, honest result.
 */
export function probeVersion(cmd: string): { ok: boolean; output: string } {
  if (!/^[a-z][a-z0-9-]*$/i.test(cmd)) return { ok: false, output: "refused unsafe command name" };
  try {
    const resolved = resolveCommand(cmd);
    const res = runVersionProbe(resolved, ["--version"]);
    if (res.status === 0) return { ok: true, output: (res.stdout ?? "").trim() };
    return { ok: false, output: (res.stderr ?? res.stdout ?? "").trim() };
  } catch (e) {
    return { ok: false, output: String(e) };
  }
}

function resolveCommand(cmd: string): string {
  if (process.platform !== "win32") return cmd;
  const where = spawnSync("where.exe", [cmd], {
    timeout: 3000,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (where.status !== 0) return cmd;
  return (where.stdout ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) ?? cmd;
}

function runVersionProbe(command: string, args: string[]) {
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(command)) {
    const quoted = `"${command.replace(/"/g, '""')}" ${args.join(" ")}`;
    return spawnSync(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", quoted], {
      timeout: 5000,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  }
  return spawnSync(command, args, {
    timeout: 5000,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}
