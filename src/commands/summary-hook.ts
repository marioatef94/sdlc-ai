import * as path from "node:path";
import { loadPhaseSummary, renderPhaseSummaryMarkdown } from "../reporting/phase-summary.js";

const PHASE_END = /\bpoimen\s+context\s+phase-end\b[^;&|\n]*/g;

function option(command: string, name: string): string | undefined {
  return new RegExp(`--${name}[ =]+["']?([A-Za-z0-9._-]+)["']?(?:\\s|$)`).exec(command)?.[1];
}

/**
 * Claude Code PostToolUse hook: shows each ended phase's summary to the engineer directly, so it
 * does not depend on the model repeating it. The text is rebuilt from the task records rather than
 * copied from tool output. Any unexpected input yields nothing: a hook must never disrupt the session.
 */
export function phaseSummaryHook(input: string, env: Record<string, string | undefined> = process.env): string | undefined {
  try {
    if (env.POIMEN_SUMMARY_HOOK === "off") return undefined;
    const event = JSON.parse(input);
    if (event?.tool_name !== "Bash") return undefined;
    const command = String(event.tool_input?.command ?? "").replace(/\\\r?\n/g, " ");
    if (!String(event.tool_response?.stdout ?? "").includes("NEXT")) return undefined;
    const cd = /^\s*cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))\s*(?:&&|;|\n)/.exec(command);
    const root = path.resolve(String(event.cwd ?? process.cwd()), cd?.[1] ?? cd?.[2] ?? cd?.[3] ?? ".");
    const summaries: string[] = [];
    for (const [segment] of command.matchAll(PHASE_END)) {
      const task = option(segment, "task");
      const phase = option(segment, "phase");
      if (!task || !phase) continue;
      summaries.push(renderPhaseSummaryMarkdown(loadPhaseSummary(root, task, { phase, phaseEnd: true })));
    }
    return summaries.length ? JSON.stringify({ systemMessage: summaries.join("\n\n") }) : undefined;
  } catch {
    return undefined;
  }
}
