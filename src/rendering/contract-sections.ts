/** Parse a neutral contract markdown file into heading → body sections. */

export interface ParsedContract {
  frontmatter: string;
  title: string;
  sections: Map<string, string>;
}

export function parseContract(text: string): ParsedContract {
  let body = text;
  let frontmatter = "";
  if (body.startsWith("---\n")) {
    const end = body.indexOf("\n---", 4);
    frontmatter = body.slice(4, end);
    body = body.slice(body.indexOf("\n", end + 1) + 1);
  }
  const lines = body.split("\n");
  const sections = new Map<string, string>();
  let title = "";
  let current: string | null = null;
  let buf: string[] = [];
  const flush = () => {
    if (current !== null) sections.set(current, buf.join("\n").trim());
    buf = [];
  };
  for (const line of lines) {
    if (line.startsWith("# ") && !title) {
      title = line.slice(2).trim();
    } else if (line.startsWith("## ")) {
      flush();
      current = normalizeHeading(line.slice(3).trim());
    } else if (current !== null) {
      buf.push(line);
    }
  }
  flush();
  return { frontmatter, title, sections };
}

/** Section lookups ignore parenthetical qualifiers, e.g. "Allowed writes (previewed…)". */
function normalizeHeading(h: string): string {
  return h.replace(/\s*\(.*\)\s*$/, "").trim();
}

export function getSection(c: ParsedContract, heading: string): string {
  const v = c.sections.get(heading);
  if (v === undefined) throw new Error(`Contract section missing: "## ${heading}"`);
  return v;
}

export function getOptionalSection(c: ParsedContract, heading: string): string | undefined {
  return c.sections.get(heading);
}

export function firstSentence(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const m = flat.match(/^(.+?[.!?])(\s|$)/);
  return (m ? m[1]! : flat).trim();
}

export interface ThinWorkflowSkillOptions {
  heading: string;
  invocation: string[];
  authoritativeContractPath: string;
  automaticEligible?: boolean;
  lifecycleRouter?: boolean;
}

/**
 * Render the shared, deliberately thin workflow launcher body.
 *
 * The workflow contract remains the single source for allowed/prohibited actions,
 * selected context, guardrails, approvals, exit criteria, and transitions.
 */
export function renderThinWorkflowSkillBody(
  contract: ParsedContract,
  options: ThinWorkflowSkillOptions,
): string[] {
  const contractUsage = getOptionalSection(contract, "Usage");
  const contextStrategy = getOptionalSection(contract, "Context strategy");
  const beforeStartup = getOptionalSection(contract, "Before startup");
  // A native handoff must not also instruct the agent to start host-side
  // phase commands, delegate work, or write task artifacts in this checkout.
  if (beforeStartup) return [
    `# ${options.heading}`, "", "## Before startup", "", beforeStartup,
    "", "## Purpose", "", firstSentence(getSection(contract, "Purpose")),
    "", "## Invocation ownership", "", getSection(contract, "Invocation ownership"),
    "", "## Usage", "", ...options.invocation.map(value => `- \`${value}\``),
    ...(contractUsage ? ["", contractUsage] : []),
    "", "## Authoritative workflow", "",
    `The isolated workflow follows \`${options.authoritativeContractPath}\` within its granted capabilities.`,
    "", "## Startup action", "",
    "Show the human the launch instructions above and stop. Never start the worker from this native conversation.",
    "", "## Critical precondition summary", "",
    "Inside the worker, apply the effective guardrail set and every mandatory check block. Stop when required evidence or scope is unavailable.",
    "", "## Output artifact", "",
    "Only the private draft may change. Report missing artifacts, verification gaps and unresolved decisions.",
    "", "## Stop condition", "",
    ...(options.automaticEligible ? [
      "The human-controlled lifecycle still requires poimen context phase-start and poimen context phase-end evidence before a transition.",
      "Follow \`SHOW\`: paste the Markdown phase summary unchanged when supplied. Obey the final \`NEXT\` line.",
      "If that evidence is unavailable, leave the phase pending. Never run these commands from the native handoff or private worker.",
    ] : ["After the handoff, recommend—never start—another workflow."]),
    "", "## Failure behavior", "",
    "If the isolated launch is unavailable, preserve the session and stop. Never switch to direct edits or shell execution.", "",
  ];
  if (options.lifecycleRouter) return [
    `# ${options.heading}`, "", "## Purpose", "", firstSentence(getSection(contract, "Purpose")),
    "", "## Invocation ownership", "", getSection(contract, "Invocation ownership"),
    "", "## Usage", "", ...options.invocation.map((value) => `- \`${value}\``),
    ...(contractUsage ? ["", contractUsage] : []),
    "", "## Authoritative workflow", "",
    `Load \`${options.authoritativeContractPath}\` at startup. It is the sole authority for this router.`,
    "", "## Startup action", "",
    "1. Confirm the human invoked this router with one selected command.",
    "2. Validate the selected command against the router's exact allowed list; stop before work if invalid.",
    "3. Load only the selected command's catalog contract and forward its remaining arguments unchanged.",
    "4. Follow the selected contract's context, effective guardrail set, mandatory check block, approvals, artifacts, transitions, and stop condition. The router creates no separate lifecycle authorization.",
    "", "## Critical precondition summary", "", getSection(contract, "Preconditions"),
    "", "## Output artifact", "", getSection(contract, "Artifact ownership"),
    "", "## Stop condition", "", getSection(contract, "Stop condition"),
    "", "## Failure behavior", "", getSection(contract, "Failure behavior"), "",
  ];
  return [
    `# ${options.heading}`,
    "",
    "## Purpose",
    "",
    firstSentence(getSection(contract, "Purpose")),
    "",
    "## Invocation ownership",
    "",
    getSection(contract, "Invocation ownership"),
    "",
    "## Usage",
    "",
    ...options.invocation.map((value) => `- \`${value}\``),
    ...(contractUsage ? ["", contractUsage] : []),
    ...(contextStrategy ? ["", "## Context strategy", "", contextStrategy] : []),
    "",
    "## Authoritative workflow",
    "",
    `Load \`${options.authoritativeContractPath}\` at startup. It is the sole authority for this workflow's behavior.`,
    "Do not substitute this launcher for the loaded contract or copy policy bodies into it.",
    "",
    "## Startup action",
    "",
    options.automaticEligible
      ? "1. Confirm this entry point was human-invoked, or load persisted task-local auto authorization before a continued phase."
      : "1. Confirm this workflow was human-invoked and no other workflow is being started.",
    "2. Load the authoritative workflow contract above.",
    ...(options.automaticEligible ? [
      "3. Before the phase's first file write, run `poimen context phase-start --task <active-task-id> --phase <active-phase>` with Requirements repository roots when no manifest exists and every resolved approved source-write path as `--authorized-write <repo-id=relative-glob>`. On resume use `--resume`; never replace an unfinished baseline.",
      "4. Before semantic phase work, run `poimen context resolve --task <active-task-id> --phase <active-phase> --json`. Stop on a blocked result; use only the exact selected paths and reasons it persists.",
      "5. Consume `knowledge_reconciliation_check` when present: Implementation stops for an invalid Plan decision; Testing records invalid reconciliation as an honest gap; Review treats it as BLOCKED and cannot return PASS.",
      "6. Load the mandatory lifecycle references, the effective guardrail set, and only the selected project knowledge returned by the resolver; run each mandatory check block and never bulk-load the knowledge tree.",
    ] : ["3. From that contract, resolve required context and the effective guardrail set; run every mandatory check block at its point of action."]),
    `${options.automaticEligible ? "7" : "4"}. Verify all contract preconditions before acting. If any fails, stop and report the contract-defined failure.`,
    options.automaticEligible
      ? "8. In success, failure, pause, cancellation, and interruption finalization, run `poimen context phase-end --task <active-task-id> --phase <active-phase> --status <manifest-phase-status>` after the last phase write. Follow `SHOW`: paste the Markdown phase summary unchanged into visible assistant text before another tool call. At a stop, begin the final reply with that summary, recovering it with `poimen task summary --last` if needed. Obey the final `NEXT` line."
      : "5. Follow the loaded contract through its artifact and exit criteria, then stop and recommend—never start—another workflow.",
    ...(options.automaticEligible ? [
      "9. In Auto Mode, render the complete agent-facing progress checklist from persisted manifest phase statuses at phase start and after every transition, pause, resume, cancellation, or completion.",
      "10. On `NEXT (auto)`, immediately load and execute the next phase contract in this same active task. Do not stop, ask the human to invoke the next command, or treat a native phase command as the hand-off.",
    ] : []),
    "",
    "## Critical precondition summary",
    "",
    getSection(contract, "Preconditions"),
    "",
    "## Output artifact",
    "",
    getSection(contract, "Artifact ownership"),
    "",
    "## Stop condition",
    "",
    getSection(contract, "Stop condition"),
    "",
    options.automaticEligible
      ? "Use the final `NEXT` directive to continue in the same task or hand control back to the engineer."
      : "Stop here. Do not begin another workflow.",
    "",
    "## Failure behavior",
    "",
    getSection(contract, "Failure behavior"),
    "",
  ];
}
