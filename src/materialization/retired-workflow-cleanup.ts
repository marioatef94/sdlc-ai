import * as path from "node:path";
import type { FrameworkContext, PlanEntry, TargetRepoContext } from "../types/index.js";
import type { NamespaceContext } from "../framework/namespace.js";
import { renderTokens } from "../framework/paths.js";
import { readTextIfExists } from "../utils/filesystem.js";

interface RetiredFile {
  path: string;
  owner: string;
  managedMarker?: string;
  exactContent?: string;
}

/** Remove only retired files whose existing managed contract can be proven. */
export function planRetiredWorkflowCleanup(
  ctx: FrameworkContext,
  target: TargetRepoContext,
  ns: NamespaceContext,
): PlanEntry[] {
  const policy = ctx.readText("adapters/codex/templates/skill-policy-openai.yaml");
  const files: RetiredFile[] = [
    {
      path: `.claude/skills/${ns.skillPrefix}-init/SKILL.md`,
      owner: "claude-code",
      managedMarker: "poimen:generated source=.poimen/workflows/init.md",
    },
    {
      path: `.agents/skills/${ns.skillPrefix}-init/SKILL.md`,
      owner: "core",
      managedMarker: "poimen:generated source=.poimen/workflows/init.md",
    },
    {
      path: `.agents/skills/${ns.skillPrefix}-init/agents/openai.yaml`,
      owner: "codex",
      exactContent: policy,
    },
    {
      path: `.gemini/commands/${ns.skillPrefix}-init.toml`,
      owner: "gemini-cli",
      managedMarker: "poimen:generated source=.poimen/workflows/init.md",
    },
  ];

  return files.flatMap<PlanEntry>((file) => {
    const relPath = renderTokens(file.path, ns, `retired workflow path ${file.path}`);
    const existing = readTextIfExists(path.join(target.root, relPath));
    if (existing === undefined) return [];
    const provenManaged = file.exactContent !== undefined
      ? existing === file.exactContent
      : existing.includes(file.managedMarker!);
    if (provenManaged) {
      return [{ path: relPath, owner: file.owner, action: "DELETE" as const, reason: "remove retired Poimen-managed init workflow materialization" }];
    }
    return [{ path: relPath, owner: file.owner, action: "CONFLICT" as const, reason: "retired init path exists without its exact Poimen-managed ownership contract; refusing to delete" }];
  });
}
