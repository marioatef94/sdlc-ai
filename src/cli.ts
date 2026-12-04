#!/usr/bin/env node
// Entry point. The Claude Code summary hook runs on every Bash tool call, so it takes a fast path
// that skips loading the full CLI unless the call could have ended a phase.
const args = process.argv.slice(2);
if (args.length === 2 && args[0] === "context" && args[1] === "summary-hook") {
  const { readFileSync } = await import("node:fs");
  const input = process.stdin.isTTY ? "" : readFileSync(0, "utf8");
  if (input.includes("phase-end") && input.includes("NEXT")) {
    const { phaseSummaryHook } = await import("./commands/summary-hook.js");
    const message = phaseSummaryHook(input);
    if (message) process.stdout.write(`${message}\n`);
  }
} else {
  await import("./cli-main.js");
}
