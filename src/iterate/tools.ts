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

const protectedPaths = /(?:^|[\s"'=/\\])(?:\.(?:git|gitignore|codex|claude|gemini|agents|env(?:\.[\w-]+)?|ssh|npmrc)|AGENTS\.md|CLAUDE\.md|GEMINI\.md|id_rsa|credentials\.json)(?:$|[\s"'/\\])/i;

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
