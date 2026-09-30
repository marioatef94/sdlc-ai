/** Poimen custom skills have exactly two scopes: no other values are valid. */
export type SkillScope = "global" | "project";

export const SKILL_SCOPE_VALUES = ["global", "project"] as const;

export type SkillStatus = "active" | "disabled";

/**
 * Canonical, agent-neutral skill metadata (`skill.yaml`). Deliberately does
 * not use Claude's SKILL.md frontmatter shape as the canonical format — this
 * is the source of truth that every configured coding agent's native
 * surface is materialized *from*, never the other way around.
 *
 * Never store credentials or secrets here or in the paired instructions body.
 */
export interface CanonicalSkillMeta {
  id: string;
  name: string;
  description: string;
  scope: SkillScope;
  status: SkillStatus;
  /** Present only when a request/notes string was supplied at import/add time. */
  request?: string;
  invocation: {
    /**
     * Whether the skill should be excluded from an agent's automatic,
     * model-driven invocation where the adapter supports such a setting.
     * Not every adapter can honor this; materializers report the limitation
     * honestly rather than asserting an unverified restriction.
     */
    explicit_only: boolean;
  };
  source?: {
    imported_from: string;
    imported_at: string;
    /** Optional upstream location the imported copy was taken from (e.g. a catalog or repository URL). */
    upstream_url?: string;
    /** Optional pinned upstream version or source revision of the imported copy. */
    revision?: string;
  };
}

export interface CanonicalSkill {
  meta: CanonicalSkillMeta;
  /** Skill body (agent-neutral instructions), plus any preserved --request notes. */
  instructions: string;
  /** Bounded imported files, keyed by safe POSIX relative path; encoded to preserve binary assets. */
  files?: Record<string, string>;
}

export function isSkillScope(value: unknown): value is SkillScope {
  return value === "global" || value === "project";
}
