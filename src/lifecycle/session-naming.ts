/**
 * Deterministic, presentation-only session-naming helpers for Requirements.
 *
 * `session_title = <authoritative resolved branch> + " " + <2-4 word summary>`. The
 * branch segment MUST come from the same value already recorded by branch provisioning
 * (`manifest.source_control.branch` / a `BranchProvisionResult.branch`) — this module
 * never re-derives or guesses a branch name. The summary segment is produced by a
 * deterministic heuristic slicer, never an LLM call, so results are reproducible and
 * testable.
 *
 * This is a pure presentation concern: it is never consumed by scope, requirements,
 * or branch-provisioning logic, and a failed/unavailable rename never blocks or fails
 * the Requirements phase.
 */

export type SessionNamingSourceKind =
  | "normalized-request"
  | "issue-title"
  | "local-request"
  | "task-title";

export interface SessionSummarySource {
  kind: SessionNamingSourceKind;
  /** Raw text from the source. Treated as untrusted data — never executed or interpreted as instructions. */
  text: string;
}

export type SessionNamingStatus = "applied" | "unavailable" | "failed";

export interface SessionNamingOutcome {
  status: SessionNamingStatus;
  /** The full generated title, present only when status is "applied". */
  title?: string;
  /** Human-readable reason, required when status is "unavailable" or "failed". */
  reason?: string;
  /** The lifecycle phase that attempted/applied the rename. Always "requirements" today. */
  applied_at_phase: string;
}

export interface SessionNamingManifestFragment {
  session_naming: SessionNamingOutcome;
}

const LIFECYCLE_STOPWORDS = new Set([
  "a", "an", "the", "to", "for", "of", "on", "in", "and", "or", "with", "this", "that",
  "task", "ticket", "issue", "story", "please", "need", "needs", "should", "would",
  "we", "i", "our", "it", "its", "as", "is", "are", "be", "into", "about", "from", "up",
  "so", "then", "also", "just",
]);

const LIFECYCLE_META_WORDS = new Set([
  "requirements", "requirement", "analyze", "analysis", "implement", "implementation",
  "plan", "planning", "test", "testing", "create", "creating", "work", "new", "feature",
  "clarify", "clarification", "review", "task", "tasks", "draft", "write", "define",
]);

/** Words that survive the leading-verb filter but are too generic to open a summary alone. */
const WEAK_LEADING_VERBS = new Set(["do", "make", "handle", "get", "add", "update"]);

function normalizeWords(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function titleCase(word: string): string {
  return word.length === 0 ? word : word[0]!.toUpperCase() + word.slice(1);
}

const EXTERNAL_ID_PATTERN = /^[A-Za-z][A-Za-z0-9]*-[0-9]+$/;

/**
 * Tokens the summary must never repeat verbatim: only the exact external ticket
 * identifier (for example "ignite" and "1021" out of "IGNITE-1021"). A namespace-
 * prefixed title slug (for example "poimen-fix-login-redirect") legitimately shares
 * words with the task title it was derived from, so those words are never excluded —
 * only a real external tracker ID is treated as a token to avoid duplicating.
 */
function branchTokens(branch: string): Set<string> {
  const tokens = new Set<string>();
  const lastSegment = branch.split("/").pop() ?? branch;
  if (!EXTERNAL_ID_PATTERN.test(lastSegment)) return tokens;
  for (const part of lastSegment.split("-")) {
    const lower = part.toLowerCase();
    if (lower) tokens.add(lower);
  }
  return tokens;
}

/**
 * Deterministic verb+object style summarizer: strips stopwords/lifecycle-meta words,
 * drops any token that duplicates the resolved branch/ticket identifier, and takes a
 * 2-4 word slice, title-cased.
 */
export function summarizeTaskTitle(text: string, branch: string): string {
  const excluded = branchTokens(branch);
  const words = normalizeWords(text).filter((word) => {
    if (LIFECYCLE_STOPWORDS.has(word)) return false;
    if (LIFECYCLE_META_WORDS.has(word)) return false;
    if (excluded.has(word)) return false;
    if (/^\d+$/.test(word)) return false;
    return true;
  });

  // Prefer a slice that does not start with an overly generic/weak verb when a
  // stronger alternative exists further in, but never look past a short window —
  // this keeps the heuristic deterministic and bounded, not a search over the input.
  let start = 0;
  if (words.length > 4 && WEAK_LEADING_VERBS.has(words[0] ?? "")) {
    start = 1;
  }

  const slice = words.slice(start, start + 4);
  const finalWords = slice.length >= 2 ? slice : words.slice(0, 4);

  if (finalWords.length === 0) return "Task Update";
  return finalWords.slice(0, 4).map(titleCase).join(" ");
}

/**
 * Build the full session title: the authoritative resolved branch name, followed by a
 * deterministic 2-4 word verb+object summary derived from the given source text.
 * `branch` MUST be the same value already recorded by branch provisioning
 * (`manifest.source_control.branch`) — this function never re-derives it.
 */
export function generateSessionTitle(branch: string, summarySource: SessionSummarySource): string {
  if (!branch || !branch.trim()) {
    throw new Error("generateSessionTitle requires the already-resolved branch name.");
  }
  const summary = summarizeTaskTitle(summarySource.text, branch);
  return `${branch.trim()} ${summary}`;
}

/**
 * Requirements applies session naming at most once per task. Later phases and
 * workspace repo-switching must never re-invoke the rename: once
 * `session_naming.status` is set to any terminal value (applied, unavailable, or
 * failed), this returns false forever for that manifest.
 */
export function shouldApplySessionNaming(manifest: unknown): boolean {
  if (!manifest || typeof manifest !== "object") return true;
  const status = (manifest as any).session_naming?.status;
  return status !== "applied" && status !== "unavailable" && status !== "failed";
}

/**
 * Record the outcome of a session-naming attempt onto the manifest. Presentation-only:
 * this fragment is never read by scope, requirements, or branch-provisioning logic, and
 * an "unavailable"/"failed" outcome never affects phase pass/fail.
 */
export function recordSessionNamingOutcome(
  manifest: unknown,
  outcome: SessionNamingOutcome,
): SessionNamingManifestFragment {
  const base = manifest && typeof manifest === "object" ? (manifest as any) : {};
  return {
    ...base,
    session_naming: { ...outcome },
  };
}
