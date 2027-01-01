import { readBoundedInput } from "./summary-hook-input.js";

/** Never print a banner or help to the host's JSON stream. */
export async function handleIterateHook(agent: string): Promise<void> {
  try {
    const input = process.stdin.isTTY ? undefined : readBoundedInput(0, 2 * 1024 * 1024, 2000);
    if (!input) throw new Error("Missing or oversized hook input");
    const { runIterateHook } = await import("../iterate/runtime.js");
    const result = runIterateHook(process.cwd(), agent, input);
    if (result.stdout) process.stdout.write(result.stdout + "\n");
    if (result.stderr) process.stderr.write(result.stderr + "\n");
    process.exitCode = result.code;
  } catch {
    process.stderr.write("Poimen could not verify the Iterate hook event. Check the installation and restart the client.\n");
    process.exitCode = 2;
  }
}
