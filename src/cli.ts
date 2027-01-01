#!/usr/bin/env node
// Entry point. The Claude Code summary hook runs on every Bash tool call, so it takes a fast path
// that skips loading the full CLI unless the call could have ended a phase.
const args = process.argv.slice(2);
if (args.length === 4 && args[0] === "iterate" && args[1] === "hook" && args[2] === "--agent" && !args[3]!.startsWith("-")) {
  const { handleIterateHook } = await import("./commands/iterate-hook.js");
  await handleIterateHook(args[3]!);
} else if (args.length === 2 && args[0] === "context" && args[1] === "summary-hook") {
  const { readBoundedInput } = await import("./commands/summary-hook-input.js");
  // Bounded read (1 MiB): an oversized or unreadable payload is dropped unparsed, quietly.
  const input = process.stdin.isTTY ? "" : readBoundedInput(0) ?? "";
  if (input.includes("phase-end") && input.includes("NEXT")) {
    const { phaseSummaryHook } = await import("./commands/summary-hook.js");
    const message = phaseSummaryHook(input);
    if (message) process.stdout.write(`${message}\n`);
  }
} else {
  await import("./cli-main.js");
}
