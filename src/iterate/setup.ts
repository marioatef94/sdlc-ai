import * as path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { CliError } from "../types/index.js";
import { applyStaged, assertNoSymlinkTargets, readTextIfExists } from "../utils/filesystem.js";

const settings = new Map([
  ["codex", ".codex/hooks.json"],
  ["claude-code", ".claude/settings.json"],
  ["gemini-cli", ".gemini/settings.json"],
]);

type ObjectValue = Record<string, unknown>;
function object(value: unknown): value is ObjectValue {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function registrations(agent: string) {
  const gemini = agent === "gemini-cli";
  const events = gemini ? ["BeforeAgent", "BeforeTool", "AfterTool", "AfterAgent"]
    : ["UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop"];
  return events.map(event => {
    const name = "poimen-iterate-" + event.toLowerCase();
    // Convert even command-not-found and unexpected nonzero exits to the host's explicit block code.
    const hook = {
      type: "command",
      command: `poimen iterate hook --agent ${agent} || exit 2`,
      timeout: gemini ? 10000 : 10,
      ...(gemini ? { name } : {}),
      ...(agent === "claude-code" ? { onFailure: "block" } : {}),
    };
    return { event, name, group: { ...(event.includes("Tool") ? { matcher: ".*" } : {}), hooks: [hook] } };
  });
}

function inspect(cwd: string, agent: string) {
  const file = settings.get(agent);
  if (!file) throw new CliError("Choose an Iterate agent from codex, claude-code or gemini-cli.");
  assertNoSymlinkTargets(cwd, [path.dirname(file), file]);
  const text = readTextIfExists(path.join(cwd, file));
  let doc: unknown;
  try { doc = JSON.parse(text ?? "{}"); }
  catch { throw new CliError(`Invalid JSON in ${file}. Repair the file before installing Iterate.`); }
  if (!object(doc)) throw new CliError(`Expected a JSON object in ${file}.`);
  if (doc.hooks === undefined) doc.hooks = {};
  const hooks = doc.hooks;
  if (!object(hooks)) throw new CliError(`Invalid hooks object in ${file}.`);
  const problems: string[] = [];
  const missing: string[] = [];
  const config = doc.hooksConfig;
  if (agent === "claude-code" && doc.disableAllHooks === true) problems.push("Claude Code hooks are disabled.");
  if (agent === "gemini-cli" && config !== undefined && !object(config)) problems.push("Invalid Gemini hooksConfig.");
  if (agent === "gemini-cli" && object(config) && config.enabled === false) problems.push("Gemini hooks are disabled.");
  for (const { event, name, group } of registrations(agent)) {
    if (agent === "gemini-cli" && object(config) && Array.isArray(config.disabled) && config.disabled.includes(name)) {
      problems.push(`${event} is disabled in hooksConfig.`);
    }
    const list = hooks[event] === undefined ? [] : hooks[event];
    if (!Array.isArray(list) || !list.every(item => object(item) && Array.isArray(item.hooks))) {
      problems.push(`Invalid ${event} registrations in ${file}.`);
      continue;
    }
    const candidates = list.filter(item => item.hooks.some((hook: unknown) => object(hook) &&
      (hook.name === name || (typeof hook.command === "string" && hook.command.includes("poimen iterate hook")))));
    if (!candidates.length) {
      missing.push(`Missing ${event} in ${file}.`);
      hooks[event] = [...list, group];
    } else if (candidates.length !== 1 || !isDeepStrictEqual(candidates[0], group)) {
      problems.push(`Changed or duplicate ${event} registration in ${file}. Review the matcher and command.`);
    }
  }
  return { file, doc, missing, problems };
}

export function setupIterate(cwd: string, agent: string): { changed: boolean; path: string } {
  const { file, doc, missing, problems } = inspect(cwd, agent);
  if (problems.length) throw new CliError(problems.join(" "));
  if (missing.length) applyStaged(cwd, [{ relPath: file, content: JSON.stringify(doc, null, 2) + "\n" }]);
  return { changed: !!missing.length, path: file };
}

/** Static project registration only. Native trust and actual delivery require a live probe. */
export function checkIterate(cwd: string, agent: string): { ok: boolean; problems: string[] } {
  try {
    const { missing, problems } = inspect(cwd, agent);
    return { ok: !missing.length && !problems.length, problems: [...problems, ...missing] };
  } catch (error) {
    return { ok: false, problems: [error instanceof Error ? error.message : "Could not inspect Iterate settings."] };
  }
}

/** Used by both the uninstall preview and execution. Keep modified and shared groups intact. */
export function removeIterateEntries(file: string, doc: ObjectValue): boolean {
  const agent = [...settings].find(([, rel]) => file === rel)?.[0];
  if (!agent || !object(doc.hooks)) return false;
  let changed = false;
  for (const { event, group } of registrations(agent)) {
    const list = doc.hooks[event];
    if (!Array.isArray(list)) continue;
    const kept = list.filter(item => !isDeepStrictEqual(item, group));
    if (kept.length === list.length) continue;
    changed = true;
    if (kept.length) doc.hooks[event] = kept;
    else delete doc.hooks[event];
  }
  if (changed && !Object.keys(doc.hooks).length) delete doc.hooks;
  return changed;
}
