import * as path from "node:path";
import type { NamespaceContext } from "../framework/namespace.js";
import { CliError } from "../types/index.js";
import { assertNoSymlinkTargets, resolveManagedPath } from "../utils/filesystem.js";

export interface NativeEvent {
  hook_event_name: string;
  session_id: string;
  prompt?: string;
  tool_name?: string;
  tool_use_id?: string;
  tool_input?: Record<string, unknown> | string;
}

export function shellCommand(event: NativeEvent): string | undefined {
  if (!/^(bash|shell|exec_command|shell_command|run_shell_command)$/i.test(event.tool_name ?? "")) return;
  const input = event.tool_input;
  const command = typeof input === "string" ? input : input?.command ?? input?.cmd;
  return typeof command === "string" ? command.trim() : undefined;
}

const protectedPaths = /(?:^|[\s"'=/\\])(?:\.(?:git|gitignore|codex|claude|gemini|agents|env(?:\.[\w-]+)?|ssh|npmrc)|AGENTS\.md|CLAUDE\.md|GEMINI\.md|id_rsa|credentials\.json)(?:$|[\s"'/\\])/i;
const prohibited = /\b(?:git\s+(?:-[cC]\s+\S+\s+|--\S+\s+)*(?:push|merge|switch|pull|reset|clean|checkout|restore|rebase|commit|worktree)|gh\s+pr\s+merge|deploy|publish|terraform\s+(?:apply|destroy)|kubectl\s+(?:apply|delete)|rm\s+-\w*[rf]|poimen\s+(?:approve|task|knowledge\s+(?:approve|revoke|adopt|refresh)|context\s+phase-(?:start|end)|config|uninstall|upgrade|iterate\s+(?:hook|setup)))\b/i;

function protectedTarget(ns: NamespaceContext, value: string): boolean {
  return protectedPaths.test(value) || [ns.runtimeDir, ns.localDir, ns.projectDir].some(dir =>
    value.toLowerCase().includes(dir + "/") || value.toLowerCase().endsWith(dir));
}

export function checkedPath(root: string, ns: NamespaceContext, file: string): string {
  if (!file || file.length > 1024 || /[\x00-\x1f]/.test(file) || file.split(/[\\/]/).includes("..")) {
    throw new CliError("Unsafe iterate path.");
  }
  const relative = path.relative(root, path.resolve(root, file)).replaceAll("\\", "/");
  if (!relative || protectedTarget(ns, relative)) throw new CliError("Protected iterate target.");
  resolveManagedPath(root, relative);
  const segments = relative.split("/");
  assertNoSymlinkTargets(root, segments.map((_, i) => segments.slice(0, i + 1).join("/")));
  return relative;
}

// Validate straightforward redirections and file operands. Unknown commands
// still require native permissions and post-tool change reconciliation.
function checkShellTargets(root: string, ns: NamespaceContext, command: string, workdir: string): string[] {
  const paths: string[] = [];
  const words = command.match(/"[^"]*"|'[^']*'|\d*>&\d+(?=$|[\s|;&<>])|>>?|[|;&\n]|[^\s"'|;&>]+/g) ?? [];
  let writing = "";
  let redirect = false;
  for (const word of words) {
    if (/^\d*>&\d+$/.test(word)) continue; // Duplicate an open descriptor, e.g. 2>&1 or >&2.
    if (/^[|;&\n]$/.test(word)) { writing = ""; continue; }
    if (word.startsWith(">")) { redirect = true; continue; }
    if (/^(?:tee|touch|mkdir|mv|cp|rm|truncate|install|chmod|chown|ln|cd)$/.test(word)) { writing = word; continue; }
    if (!redirect && (!writing || word.startsWith("-"))) continue;
    const file = word.replace(/^["']|["']$/g, "");
    if (file !== "/dev/null" && file !== "." && file !== root) {
      if (/^[~$]/.test(file)) throw new CliError("Use a repository-relative write target.");
      const relative = checkedPath(root, ns, path.resolve(workdir, file));
      if (writing === "cd") workdir = path.join(root, relative);
      else paths.push(relative);
    }
    redirect = false;
  }
  return paths;
}

export function shellDirectory(root: string, ns: NamespaceContext, event: NativeEvent): string {
  const input = event.tool_input;
  if (!input || typeof input !== "object") return root;
  const dir = input.workdir ?? input.dir_path ?? input.cwd ?? input.directory;
  if (dir === undefined || dir === "." || dir === root) return root;
  if (typeof dir !== "string") throw new CliError("Invalid shell working directory.");
  return path.join(root, checkedPath(root, ns, dir));
}

// Native hooks are a policy checkpoint, not a shell parser or a sandbox.
export function checkTool(root: string, ns: NamespaceContext, event: NativeEvent): string[] {
  const name = event.tool_name ?? "";
  const input = event.tool_input;
  const command = shellCommand(event);
  if (command) {
    const workdir = shellDirectory(root, ns, event);
    const unquoted = command.replace(/'[^']*'|"[^"$\x60]*"/g, "value");
    if (/^poimen iterate (?:record|status|end) --token [a-f0-9]{96}(?:\s+--[a-z]+\s+[\w./-]+)*$/.test(unquoted)) return [];
    if (command.startsWith("cat ")) {
      const policies = new Set([
        "AGENTS.md", "CLAUDE.md", "GEMINI.md", ns.projectDir + "/project.yaml", ns.projectDir + "/guardrails.md",
        ns.runtimeDir + "/workflows/iterate.md", ns.runtimeDir + "/guardrails/core.md", ns.runtimeDir + "/guardrails/core.yaml",
        ".agents/skills/" + ns.id + "-iterate/SKILL.md", ".claude/skills/" + ns.id + "-iterate/SKILL.md",
        ".gemini/commands/" + ns.id + "-iterate.toml",
      ]);
      const files = command.slice(4).trim().split(/[ \t]+/).map(file => file.replace(/^\.\//, ""));
      if (files.every(file => policies.has(file))) {
        for (const file of files) resolveManagedPath(root, file);
        return [];
      }
    }
    const paths = checkShellTargets(root, ns, command, workdir);
    if (prohibited.test(command) || protectedTarget(ns, command) || /(?:^|[\s"'])\.\.[/\\]/.test(command)) {
      throw new CliError("Prohibited operation or protected target. Stop and ask the human.");
    }
    return paths;
  }
  if (/^(read|read_file|read_many_files)$/i.test(name)) {
    if (/(?:^|["/\\])(?:\.env\b|\.ssh\b|id_rsa\b|credentials\.json\b|\.npmrc\b)/i.test(JSON.stringify(input ?? {}))) {
      throw new CliError("Protected credential file. Do not read secrets.");
    }
    return [];
  }
  if (/^(list_directory|ls|glob|grep|search_file_content|websearch|webfetch|update_plan|todowrite|askuserquestion)$/i.test(name)) return [];
  const args = typeof input === "object" ? input : undefined;
  const file = args?.file_path ?? args?.path ?? args?.notebook_path;
  if (/^(write|edit|multiedit|notebookedit|write_file|replace|edit_file)$/i.test(name) && typeof file === "string") {
    return [checkedPath(root, ns, file)];
  }
  const patch = typeof input === "string" ? input : args?.patch ?? args?.input ?? args?.command;
  if (name === "apply_patch" && typeof patch === "string") {
    const edits = [...patch.matchAll(/^\*\*\* (?:Update File|Delete File|Add File|Move to): (.+)$/gm)];
    if (edits.length) return edits.map(match => checkedPath(root, ns, match[1]!.trim()));
  }
  throw new CliError("Unrecognized iterate tool or target. Use a supported local editing tool.");
}
