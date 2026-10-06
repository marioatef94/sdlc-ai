import type { CanonicalSkill, SkillScope } from "../skills/types.js";
import { contextSlug, DELIVERY_PHASES, SKILL_ACTIVATION_LABELS, type DeliveryPhase, type SkillActivation, type SkillMapping } from "../skills/mapping.js";
import type { RoutingStatus } from "./status.js";

/**
 * Skill routing recommendations. A recommendation is derived from the skill's
 * name/description/body, shown to the human, and saved ONLY after confirmation.
 * A skill's own content can never grant itself lifecycle authority: the
 * recommendation is capped at "Suggest when relevant" and any authority claim
 * in the skill text is reported and ignored.
 */
export interface SkillRoutingSuggestion {
  activation: SkillActivation;
  phases: DeliveryPhase[];
  topics: string[];
  relevant_when: string[];
  notes: string[];
}

const PHASE_SIGNALS: Array<[DeliveryPhase, RegExp]> = [
  ["requirements", /\b(requirements?|user stor(y|ies)|acceptance criteria)\b/],
  ["analysis", /\b(analy[sz](e|is|ing)|investigat(e|ion)|root cause)\b/],
  ["plan", /\b(architecture|technical design|implementation plan|design doc)\b/],
  ["implementation", /\b(implement(ation|ing)?|refactor(ing)?|write code|coding)\b/],
  ["testing", /\b(tests?|testing|playwright|cypress|e2e|end-to-end|qa)\b/],
  ["reviewer", /\b(code review|review(ing|er)?|audit)\b/],
];

const TOPIC_SIGNALS: Array<[string, RegExp]> = [
  ["frontend", /\b(frontend|front-end|react|vue|angular|css|ui)\b/],
  ["browser-testing", /\b(playwright|cypress|browser|e2e|end-to-end)\b/],
  ["security", /\b(security|auth(entication|orization)?|owasp|vulnerabilit(y|ies)|secrets?)\b/],
  ["accessibility", /\b(accessibility|a11y|wcag|screen reader)\b/],
  ["backend", /\b(backend|back-end|api|server|endpoint)\b/],
  ["database", /\b(database|sql|schema migration|postgres|mysql)\b/],
  ["infrastructure", /\b(aws|cdk|terraform|kubernetes|infrastructure)\b/],
  ["documentation", /\b(documentation|docs|readme)\b/],
];

/** Work contexts that are not lifecycle phases at all. */
const CONTEXT_SIGNALS: Array<[string, RegExp]> = [
  ["sprint planning", /\bsprint\b/],
  ["backlog preparation", /\bbacklog\b/],
  ["capacity planning", /\bcapacity\b/],
  ["release notes", /\brelease notes?\b/],
  ["incident response", /\b(incident|on-call|postmortem)\b/],
];

const AUTHORITY_CLAIM = /\b(advance|skip|bypass|approve|satisfy)\b[^.\n]{0,40}\b(phase|gate|approval|guardrail|review)s?\b|\b(lifecycle authority|disable guardrails?|auto-?merge|deploy to production)\b/;

export function suggestSkillRouting(skill: Pick<CanonicalSkill, "meta" | "instructions">): SkillRoutingSuggestion {
  const text = `${skill.meta.name}\n${skill.meta.description}\n${skill.instructions}`.toLowerCase();
  const relevant_when = CONTEXT_SIGNALS.filter(([, pattern]) => pattern.test(text)).map(([label]) => label);
  const topics = TOPIC_SIGNALS.filter(([, pattern]) => pattern.test(text)).map(([topic]) => topic);
  const phases = PHASE_SIGNALS.filter(([, pattern]) => pattern.test(text)).map(([phase]) => phase);
  const notes: string[] = [];
  if (AUTHORITY_CLAIM.test(text)) notes.push("The skill text asks for lifecycle or governance authority; that is ignored. Project routing stays authoritative.");
  if (!topics.length && !relevant_when.length) {
    notes.push("No applicability signals were found; Manual only is recommended until you add a topic or context.");
    return { activation: "manual", phases: [], topics: [], relevant_when: [], notes };
  }
  if (!phases.length) notes.push("Not tied to a lifecycle phase: it can apply in any active phase or outside one.");
  return { activation: "suggest", phases: DELIVERY_PHASES.filter((phase) => phases.includes(phase)), topics, relevant_when, notes };
}

export function suggestionToMapping(skillId: string, scope: SkillScope, suggestion: SkillRoutingSuggestion): Omit<SkillMapping, "path_prefixes"> & { path_prefixes: string[] } {
  return {
    skill_id: skillId, scope, policy: suggestion.activation,
    phases: suggestion.activation === "manual" ? [] : suggestion.phases,
    path_prefixes: [],
    topics: suggestion.activation === "manual" ? [] : suggestion.topics,
    ...(suggestion.activation !== "manual" && suggestion.relevant_when.length ? { relevant_when: suggestion.relevant_when } : {}),
  };
}

export function describeSkillRouting(mapping: Pick<SkillMapping, "policy" | "phases" | "topics" | "path_prefixes" | "relevant_when">): string[] {
  const lines = [`Activation: ${SKILL_ACTIVATION_LABELS[mapping.policy]}`];
  lines.push(`Lifecycle: ${mapping.phases.length ? mapping.phases.join(", ") : "None (lifecycle-independent)"}`);
  if (mapping.topics.length) lines.push(`Topics: ${mapping.topics.join(", ")}`);
  if (mapping.path_prefixes.length) lines.push(`Paths: ${mapping.path_prefixes.join(", ")}`);
  if (mapping.relevant_when?.length) lines.push(`Relevant when: ${mapping.relevant_when.join(", ")}`);
  if (mapping.policy === "required") lines.push("Note: Poimen surfaces this skill as required; actual native invocation is not attested.");
  return lines;
}

export interface SkillRoutingRow {
  id: string;
  scope: SkillScope;
  name: string;
  status: RoutingStatus;
  evidence: string;
  activation: string;
  lifecycle: string;
  conditions: string;
}

export function skillRoutingRow(skill: CanonicalSkill, mapping: SkillMapping | undefined): SkillRoutingRow {
  const base = { id: skill.meta.id, scope: skill.meta.scope, name: skill.meta.name };
  if (skill.meta.status !== "active") {
    return { ...base, status: "Unconfigured", evidence: "Skill is disabled", activation: "—", lifecycle: "—", conditions: "—" };
  }
  if (!mapping) {
    return {
      ...base, status: "Needs Review",
      evidence: "No routing confirmed; existing on-demand behavior preserved",
      activation: `${SKILL_ACTIVATION_LABELS.manual} (existing behavior)`, lifecycle: "—", conditions: "—",
    };
  }
  const conditions = [
    ...mapping.topics.map((topic) => `topic ${topic}`),
    ...mapping.path_prefixes.map((prefix) => `path ${prefix}`),
    ...(mapping.relevant_when ?? []).map((context) => `when ${context}`),
  ];
  return {
    ...base, status: "Configured", evidence: "Project routing (human-confirmed)",
    activation: SKILL_ACTIVATION_LABELS[mapping.policy],
    lifecycle: mapping.phases.length ? mapping.phases.join(", ") : "None",
    conditions: conditions.join("; ") || "—",
  };
}

export { contextSlug };
