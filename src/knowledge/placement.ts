import * as path from "node:path";

/**
 * Single source of truth for where repository knowledge lives (BUG-01).
 *  - standalone repository:            `.<namespace>-project/knowledge`
 *  - workspace control repository:     `.<namespace>-project/knowledge`
 *  - workspace member (target-repo):   `knowledge`
 *  - workspace member (reference-only): no permanent knowledge writes
 */
export type KnowledgeRole = "standalone" | "control" | "member";
export type KnowledgePlacementPolicy = "target-repo" | "reference-only";

export function projectDirFor(namespace: string): string { return `.${namespace}-project`; }

/** Repository-relative knowledge root, or null when the placement forbids permanent writes. */
export function knowledgeRootRelative(role: KnowledgeRole, projectDir: string, policy: KnowledgePlacementPolicy = "target-repo"): string | null {
  if (role === "member") return policy === "target-repo" ? "knowledge" : null;
  return `${projectDir}/knowledge`;
}

/** Repository-relative knowledge index path, or null for reference-only placement. */
export function knowledgeIndexRelative(role: KnowledgeRole, projectDir: string, policy: KnowledgePlacementPolicy = "target-repo"): string | null {
  const root = knowledgeRootRelative(role, projectDir, policy);
  return root ? `${root}/index.md` : null;
}

/** Absolute knowledge root inside a repository root, or null when no persistent root exists. */
export function knowledgeRootFor(repoRoot: string, role: KnowledgeRole, projectDir: string, policy: KnowledgePlacementPolicy = "target-repo"): string | null {
  const rel = knowledgeRootRelative(role, projectDir, policy);
  return rel ? path.join(repoRoot, ...rel.split("/")) : null;
}

/** Knowledge role of a repository from its runtime-manifest identity (standalone when absent). */
export function knowledgeRoleOf(identity?: { mode: "standalone" | "workspace"; workspace?: { role: "root" | "member" } }): KnowledgeRole {
  if (identity?.mode !== "workspace") return "standalone";
  return identity.workspace?.role === "member" ? "member" : "control";
}
