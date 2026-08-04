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
    "3. From that contract, resolve required context and the effective guardrail set; run every mandatory check block at its point of action.",
    "4. Verify all contract preconditions before acting. If any fails, stop and report the contract-defined failure.",
    options.automaticEligible
      ? "5. Follow the loaded contract through its artifact and exit criteria, then apply the authoritative execution-mode transition policy."
      : "5. Follow the loaded contract through its artifact and exit criteria, then stop and recommend—never start—another workflow.",
    ...(options.automaticEligible ? [
      "6. In Auto Mode, render the complete agent-facing progress checklist from persisted manifest phase statuses at phase start and after every transition, pause, resume, cancellation, or completion.",
      "7. When the transition is `continue`, immediately load and execute the next phase contract in this same active task. Do not stop, ask the human to invoke the next command, or treat a native phase command as the hand-off.",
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
      ? "In manual mode stop here. In Auto Mode, after persisted authorization and pause-policy evaluation, a `continue` transition starts the next phase in the same active task; only a persisted pause, cancellation, or final human review returns control to the human."
      : "Stop here. Do not begin another workflow.",
    "",
    "## Failure behavior",
    "",
    getSection(contract, "Failure behavior"),
    "",
  ];
}
