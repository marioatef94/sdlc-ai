import { existsSync } from "node:fs";
import * as path from "node:path";
import type { NamespaceContext } from "../framework/namespace.js";
import { localPath } from "../framework/paths.js";

export function taskTestingReportPath(root: string, ns: NamespaceContext, taskId: string): string {
  const filename = "reports/testing-results.json";
  const local = path.join(root, localPath(ns, `tasks/${taskId}/${filename}`));
  // Older tracked task histories may still have the report next to the task manifest.
  return existsSync(local) ? local : path.join(root, ns.tasksDir, taskId, filename);
}
