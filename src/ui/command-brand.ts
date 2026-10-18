import { renderWordmark, type WordmarkOptions } from "./brand.js";

const DESCRIPTIONS: Record<string, string> = {
  config: "Inspect and manage project configuration",
  status: "Workspace readiness and next action",
  upgrade: "Review and upgrade existing Poimen workspaces",
  integration: "Manage integrations and native readiness",
  agent: "Manage AI coding agents",
  repo: "Manage registered repositories",
  model: "Manage machine-local model mappings",
  profile: "Manage technology profiles",
  skill: "Manage skills and project routing",
  knowledge: "Inspect and refresh repository knowledge",
  setup: "Configure a new Poimen workspace",
};

const AGENT_NATIVE_COMMANDS = new Set(["lifecycle", "phase", "approve", "context"]);

/** Do not pollute machine output, redirected streams, help, or version checks. */
export function shouldShowCommandBrand(
  argv: readonly string[],
  options: { isTty: boolean; env?: NodeJS.ProcessEnv },
): boolean {
  if (!options.isTty || options.env?.CI || options.env?.POIMEN_NO_BANNER === "1") return false;
  if (!argv.length || argv[0]?.startsWith("-")) return false;
  if (argv.includes("--help") || argv.includes("-h") || argv.includes("--version") || argv.includes("-V")) return false;
  if (argv.includes("--json") || argv.some(value => /^--(?:format|output)=(?:json|yaml|html)$/.test(value))) return false;
  if (argv.some((value, index) => (value === "--format" || value === "--output") && ["json", "yaml", "html"].includes(argv[index + 1] ?? ""))) return false;
  if (AGENT_NATIVE_COMMANDS.has(argv[0]!)) return false;
  return true;
}

export function renderCommandBrand(
  argv: readonly string[],
  options: WordmarkOptions & { isTty: boolean },
): string[] {
  if (!shouldShowCommandBrand(argv, options)) return [];
  const wordmark = renderWordmark(options);
  if (!wordmark) return [];
  const description = DESCRIPTIONS[argv[0]!] ?? "AI-assisted engineering delivery";
  return [
    wordmark,
    ...(wordmark.includes("AI-assisted engineering delivery") ? [] : ["AI-assisted engineering delivery"]),
    description,
    "",
  ];
}
