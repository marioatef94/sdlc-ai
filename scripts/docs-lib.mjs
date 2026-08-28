import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { parse as parseYaml } from "yaml";

export const SOURCE_PRECEDENCE = [
  "Current executable command definitions",
  "Current framework catalogs and contracts",
  "Approved decision log",
  "Current README and design documentation",
  "Examples",
];

const PUBLIC_COMMAND_ORDER = [
  "poimen",
  "poimen setup",
  "poimen status",
  "poimen config",
  "poimen config validate",
  "poimen agent", "poimen agent list", "poimen agent add", "poimen agent remove", "poimen agent status", "poimen agent verify",
  "poimen knowledge",
  "poimen knowledge validate",
  "poimen knowledge status",
  "poimen knowledge refresh",
  "poimen context",
  "poimen context resolve",
  "poimen context phase-start",
  "poimen context phase-end",
  "poimen repo",
  "poimen repo list",
  "poimen repo add",
  "poimen repo update",
  "poimen repo enable", "poimen repo disable", "poimen repo remove",
  "poimen integration",
  "poimen integration list",
  "poimen integration add",
  "poimen integration remove",
  "poimen integration status",
  "poimen integration enable", "poimen integration disable",
  "poimen model", "poimen model list", "poimen model set", "poimen model remove",
  "poimen profile", "poimen profile list", "poimen profile recommend", "poimen profile enable", "poimen profile disable",
  "poimen skill", "poimen skill add", "poimen skill list", "poimen skill remove",
  "poimen approve",
];

const COMMAND_GUIDANCE = {
  "poimen": {
    purpose: "Show the public command catalog and first-run guidance.",
    preconditions: ["None."],
    writes: ["None."],
    nonActions: ["Does not configure a repo or begin a lifecycle phase."],
    confirmation: "None.",
    output: "Human-readable help. No structured JSON or YAML mode is declared.",
    examples: ["poimen", "poimen --help", "poimen --version"],
    errors: ["Unknown commands are rejected with Commander help."],
    nextAction: "Run poimen setup for guided configuration.",
  },
  "poimen setup": {
    purpose: "Interactively configure namespace, workspace identity, AI coding agents, repos, and optional integration intent.",
    preconditions: ["Run inside the repo to configure.", "An interactive terminal is required unless using dry-run-compatible injected automation."],
    writes: ["Generated framework contracts.", "Tracked project configuration.", "Gitignored local configuration.", "Selected agent materializations."],
    nonActions: ["Does not analyze source code.", "Does not initialize knowledge.", "Does not discover, install, authenticate, or verify MCPs.", "Does not start requirements."],
    confirmation: "One reviewed plan must be approved before writes.",
    output: "Human-readable review, mutation preview, validation, and native next actions.",
    examples: ["poimen setup", "poimen setup --dry-run"],
    errors: ["No supported AI coding agent detected.", "Non-interactive terminal.", "Invalid namespace or workspace identity.", "Plan conflict."],
    nextAction: "Invoke the generated init workflow in an enabled AI coding agent.",
  },
  "poimen status": {
    purpose: "Read persisted Poimen readiness and derive the next action without changing state.",
    preconditions: ["None; an unconfigured repository is reported with setup guidance."],
    writes: ["None."],
    nonActions: ["Does not scan source, invoke agents, contact integrations, or advance a lifecycle phase."],
    confirmation: "None.",
    output: "Required blockers, optional enhancements, agent-local readiness, repository knowledge, active task state, and one next action.",
    examples: ["poimen status"],
    errors: ["A rendered blocker or not-ready state still exits 0. Non-zero is reserved for failure to inspect or render safely."],
    nextAction: "Run the single state-derived terminal or agent-native action shown.",
  },
  "poimen config": {
    purpose: "Show the complete read-only configuration dashboard.",
    preconditions: ["Run in a configured target repo."],
    writes: ["None in normal usage."],
    nonActions: ["Does not answer the state-derived next-action question; use poimen status.", "Does not run Init or a delivery phase.", "Legacy mutation flags are compatibility aliases and are not the preferred management interface."],
    confirmation: "None for the dashboard.",
    output: "Complete tracked and machine-local configuration dashboard.",
    examples: ["poimen config"],
    errors: ["Conflicting namespace or unreadable persisted configuration."],
    nextAction: "Use poimen status for orientation or a focused resource command for management.",
  },
  "poimen knowledge": {
    purpose: "Group read-only project-knowledge inspection commands.",
    preconditions: ["A configured Poimen repository for validation."],
    writes: ["None."],
    nonActions: ["Does not analyze source files.", "Does not generate, repair, or approve knowledge."],
    confirmation: "None.",
    output: "Commander subcommand help.",
    examples: ["poimen knowledge --help"],
    errors: ["Unknown knowledge subcommand."],
    nextAction: "Use poimen knowledge validate.",
  },
  "poimen knowledge validate": {
    purpose: "Deterministically validate the configured repository knowledge tree.",
    preconditions: ["A configured namespace, repository identity, and project knowledge directory."],
    writes: ["None."],
    nonActions: ["Does not read product source code.", "Does not infer missing content.", "Does not promote approval status."],
    confirmation: "None.",
    output: "Human-readable findings or stable JSON with status, identity, coverage, revision, hashes, errors, and warnings.",
    examples: ["poimen knowledge validate", "poimen knowledge validate --json", "poimen knowledge validate --approval-ready --json"],
    errors: ["Missing required system or service documents.", "Invalid metadata, coverage, references, aggregate status, or unresolved conflicts."],
    nextAction: "Repair knowledge through the human-invoked init workflow, or approve only after approval-ready validation succeeds.",
  },
  "poimen context": {
    purpose: "Group deterministic task-context runtime commands.",
    preconditions: ["A configured standalone or workspace control repo."],
    writes: ["None until context resolve is selected."],
    nonActions: ["Does not execute or advance a lifecycle phase."],
    confirmation: "None.",
    output: "Commander subcommand help.",
    examples: ["poimen context --help"],
    errors: ["Unavailable in an unconfigured repo or workspace member."],
    nextAction: "Lifecycle launchers use poimen context resolve before semantic phase work.",
  },
  "poimen context resolve": {
    purpose: "Resolve, persist, and report deterministic index-selected context for one active task phase.",
    preconditions: ["A configured standalone/control repo.", "An active task manifest.", "Explicit repository scope and valid local bindings."],
    writes: ["Structured task-manifest context.", "Gitignored context telemetry.", "An optional validated worker envelope."],
    nonActions: ["Does not execute, advance, or chain lifecycle phases.", "Does not bulk-load knowledge.", "Does not authorize repository scope expansion."],
    confirmation: "None; blocked or unavailable inputs stop before semantic work.",
    output: "Human-readable paths/reasons or stable JSON.",
    examples: ["poimen context resolve --task TASK-42 --phase analysis --topic refunds --changed-path src/payments/RefundService.ts --json"],
    errors: ["Unregistered/disabled repo.", "Missing or invalid local binding.", "Missing index.", "Traversal/symlink escape.", "Invalid worker boundary."],
    nextAction: "The active native lifecycle launcher loads only the returned mandatory and selected paths.",
  },
  "poimen repo": {
    purpose: "Group commands that manage workspace repo registrations.",
    preconditions: ["A configured workspace control repo."],
    writes: ["None until a child mutation command is selected."],
    nonActions: ["Does not inspect, initialize, or modify registered source repos."],
    confirmation: "Depends on the child command.",
    output: "Commander subcommand help.",
    examples: ["poimen repo --help"],
    errors: ["Unavailable outside a configured workspace control repo."],
    nextAction: "Use poimen repo list or poimen repo add.",
  },
  "poimen repo list": {
    purpose: "List every registered source repo and its portable and machine-local state.",
    preconditions: ["A configured workspace control repo with a registry."],
    writes: ["None."],
    nonActions: ["Does not inspect source content.", "Does not validate a remote.", "Does not initialize knowledge."],
    confirmation: "None.",
    output: "A human-readable repo table with placement, binding, and initialization status.",
    examples: ["poimen repo list"],
    errors: ["Not configured.", "Workspace member or standalone repo.", "Registry unavailable."],
    nextAction: "Add a repo or invoke its generated init workflow.",
    exampleOutput: `Example output — no repository was accessed.
REPO ID   NAME              TYPE              PLACEMENT    STATUS
api       Public API        Backend service   Target repo  Initialized
web       Customer portal   Web application   Target repo  Not initialized

2 repos`,
  },
  "poimen repo add": {
    purpose: "Register one or more source repos through the shared workspace registration flow.",
    preconditions: ["A configured workspace control repo.", "A local Git repo path for each registration."],
    writes: ["Portable repo registry entries.", "Gitignored canonical local bindings."],
    nonActions: ["Does not scan source files.", "Does not initialize knowledge.", "Does not write into registered repos."],
    confirmation: "The reviewed registration plan must be approved.",
    output: "Registration review, mutations, validation, and agent-native init handoff.",
    examples: ["poimen repo add", "poimen repo add --dry-run"],
    errors: ["Duplicate ID or canonical path.", "Missing or non-Git path.", "Reference-only placement not confirmed."],
    nextAction: "Initialize registered repo knowledge from an enabled AI coding agent.",
  },
  "poimen repo update": {
    purpose: "Update tracked repository metadata/policy or its machine-local binding.",
    preconditions: ["A configured workspace control repo.", "The repo ID is registered."],
    writes: ["Applicable tracked display name, repository type, base branch, or knowledge placement.", "The machine-local path binding when --path is supplied."],
    nonActions: ["Does not scan or initialize the registered worktree.", "Does not create, fetch, push, or switch a branch."],
    confirmation: "The reviewed configuration change must be approved; --yes skips the prompt.",
    output: "A concise reviewed change preview and validated apply result.",
    examples: ["poimen repo update api-service --path /path/to/api-service", "poimen repo update api-service --knowledge-placement target-repo", "poimen repo update api-service --display-name \"API service\" --repo-type service --base-branch main --dry-run"],
    errors: ["Unknown repo ID.", "Unavailable binding path.", "Invalid repository type, placement, or branch name.", "Unavailable outside a workspace control repo."],
    nextAction: "Run poimen status to confirm readiness and the next action.",
  },
  "poimen integration": {
    purpose: "Group commands for project integration intent and stored readiness.",
    preconditions: ["A configured Poimen repo."],
    writes: ["None until add or remove is selected."],
    nonActions: ["Does not perform native MCP discovery or configuration."],
    confirmation: "Depends on the child command.",
    output: "Commander subcommand help.",
    examples: ["poimen integration --help"],
    errors: ["Not configured."],
    nextAction: "List the catalog or add integration intent.",
  },
  "poimen integration list": {
    purpose: "List declarative providers, capabilities, selection, and stored native status.",
    preconditions: ["A configured Poimen repo."],
    writes: ["None."],
    nonActions: ["Does not discover native MCPs.", "Catalog presence is not availability evidence."],
    confirmation: "None.",
    output: "A filterable human-readable catalog table.",
    examples: ["poimen integration list", "poimen integration list --filter git"],
    errors: ["Not configured.", "No catalog entries match the filter."],
    nextAction: "Use poimen integration add to record project intent.",
  },
  "poimen integration add": {
    purpose: "Select provider intent from the flat catalog and apply restrictive governance defaults.",
    preconditions: ["A configured repo with at least one enabled AI coding agent."],
    writes: ["Tracked project integration intent.", "Gitignored pending readiness for applicable agents."],
    nonActions: ["Does not install, authenticate, discover, or verify an MCP.", "Does not recommend or preselect a new provider."],
    confirmation: "The computed intent and policy must be reviewed and approved.",
    output: "Integration review, mutation preview, and agent-native configuration handoff.",
    examples: ["poimen integration add", "poimen integration add --dry-run"],
    errors: ["Unknown provider.", "No enabled applicable agent.", "Invalid custom catalog."],
    nextAction: "Invoke the native Poimen config workflow in each enabled agent.",
  },
  "poimen integration remove": {
    purpose: "Remove only Poimen project intent for one selected provider.",
    preconditions: ["The integration ID must already be selected."],
    writes: ["Tracked intent and corresponding Poimen-owned local readiness."],
    nonActions: ["Does not uninstall or alter native MCP configuration.", "Does not revoke provider authentication."],
    confirmation: "The removal preview must be approved.",
    output: "Intent review, mutation preview, and explicit native-state boundary notice.",
    examples: ["poimen integration remove github", "poimen integration remove github --dry-run"],
    errors: ["Unknown or unselected integration ID."],
    nextAction: "Review native configuration independently if it is no longer needed.",
  },
  "poimen integration status": {
    purpose: "Show selected project intent and non-secret agent-written readiness.",
    preconditions: ["A configured repo.", "An optional ID must be selected in project intent."],
    writes: ["None."],
    nonActions: ["Does not execute discovery or verification.", "Does not treat stale evidence as current."],
    confirmation: "None.",
    output: "Stored readiness and the correct adapter-native next command.",
    examples: ["poimen integration status", "poimen integration status github"],
    errors: ["Unknown or unselected integration ID.", "No integration intent exists."],
    nextAction: "Use the enabled agent's native Poimen config workflow for pending or stale items.",
  },
};

export function readYaml(root, relativePath) {
  return parseYaml(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

export function publicPath(contractPath) {
  return String(contractPath).replace(/^\.poimen\//, "framework/");
}

export function relativeSource(root, file) {
  const relative = path.relative(root, file).replaceAll("\\", "/");
  if (relative.startsWith("../") || path.isAbsolute(relative)) {
    throw new Error(`Source path escapes repository root: ${file}`);
  }
  return relative;
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function assertUniqueIds(entries, label) {
  const seen = new Set();
  for (const entry of entries) {
    if (!entry?.id) throw new Error(`${label} contains an entry without an ID.`);
    if (seen.has(entry.id)) throw new Error(`Duplicate ${label} ID: ${entry.id}`);
    seen.add(entry.id);
  }
}

export function assertReferencedFile(root, source, reference) {
  const resolved = path.join(root, publicPath(reference));
  if (!fs.existsSync(resolved)) {
    throw new Error(`Missing referenced contract from ${source}: ${reference}`);
  }
}

export function validateNamespaceTemplate(value, source) {
  if (!String(value).includes("{{commands.skill_prefix}}")) {
    throw new Error(`Adapter invocation in ${source} does not use the namespace placeholder: ${value}`);
  }
}

function literal(node) {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(literal);
  return undefined;
}

function chainCalls(expression) {
  const calls = [];
  let current = expression;
  while (ts.isCallExpression(current) && ts.isPropertyAccessExpression(current.expression)) {
    calls.unshift({
      method: current.expression.name.text,
      receiver: current.expression.expression,
      args: current.arguments,
    });
    current = current.expression.expression;
  }
  return calls;
}

function commandFromCalls(calls, parentNames) {
  const commandCall = calls.find((call) => call.method === "command");
  if (!commandCall) return null;
  const name = literal(commandCall.args[0]);
  if (typeof name !== "string") return null;
  const receiver = commandCall.receiver;
  const receiverName = ts.isIdentifier(receiver) ? receiver.text : "program";
  const parent = parentNames.get(receiverName) ?? "";
  const token = name.split(/\s+/)[0];
  const commandName = ["program", ""].includes(receiverName) ? `poimen ${token}` : `poimen ${parent} ${token}`;
  const descriptionCall = calls.find((call) => call.method === "description");
  const argumentCalls = calls.filter((call) => call.method === "argument");
  const options = calls.filter((call) => call.method === "option" || call.method === "requiredOption").map((call) => ({
    flags: literal(call.args[0]),
    description: literal(call.args[1]),
    default: call.args.length > 2 ? literal(call.args.at(-1)) : undefined,
    repeatable: String(literal(call.args[0]) ?? "").includes("<") &&
      call.args.some((arg) => ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)),
  }));
  return {
    id: commandName,
    command: commandName,
    declaration: name,
    syntax: [commandName, ...argumentCalls.map((call) => literal(call.args[0]))].filter(Boolean).join(" "),
    description: literal(descriptionCall?.args[0]) ?? "",
    options,
    source: "src/cli.ts",
  };
}

export function extractCliCommands(root) {
  const sourcePath = path.join(root, "src/cli.ts");
  const source = ts.createSourceFile(
    sourcePath,
    fs.readFileSync(sourcePath, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const parentNames = new Map([["program", ""]]);
  const commands = [{
    id: "poimen",
    command: "poimen",
    declaration: "poimen",
    syntax: "poimen [options] [command]",
    description: "Configure Poimen workspaces, AI coding agents, and repos.",
    options: [
      { flags: "-V, --version", description: "output the version number" },
      { flags: "-h, --help", description: "display help for command", repeatable: false },
    ],
    source: "src/cli.ts",
  }];
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
        const calls = chainCalls(declaration.initializer);
        const command = commandFromCalls(calls, parentNames);
        if (!command) continue;
        const child = command.command.replace(/^poimen\s+/, "");
        parentNames.set(declaration.name.text, child);
        commands.push(command);
      }
      continue;
    }
    if (!ts.isExpressionStatement(statement)) continue;
    const calls = chainCalls(statement.expression);
    const command = commandFromCalls(calls, parentNames);
    if (command) commands.push(command);
  }
  const byId = new Map(commands.map((entry) => [entry.id, entry]));
  const omitted = [...byId.keys()].filter((id) => !PUBLIC_COMMAND_ORDER.includes(id));
  if (omitted.length) throw new Error(`Executable public commands are missing from the generated reference inventory: ${omitted.join(", ")}`);
  const normalized = PUBLIC_COMMAND_ORDER.map((id) => {
    const command = byId.get(id);
    if (!command) throw new Error(`Expected public command is missing from src/cli.ts: ${id}`);
    const guidance = COMMAND_GUIDANCE[id] ?? {
      purpose: command.description || `Run ${id}.`,
      preconditions: ["Poimen must be configured unless this is a command-group help request."],
      writes: [/\b(list|status|verify|validate|recommend)$/.test(id) ? "None." : "Only the reviewed tracked or machine-local Poimen state declared by this resource."],
      nonActions: ["Never writes credentials, starts a lifecycle phase, or modifies registered source repositories."],
      confirmation: /\b(add|set|remove|enable|disable|update)$/.test(id) ? "Explicit approval is required and defaults to No; --yes approves the reviewed change." : "None.",
      output: "Human-readable command output; --json is available where declared in executable options.",
      examples: [id],
      errors: ["Invalid identifiers, unavailable prerequisites, or persisted-state validation failures stop before writes."],
      nextAction: "Run poimen config validate after a mutation, or use the corresponding status/list command.",
    };
    return {
      ...command,
      ...guidance,
      options: id === "poimen config" ? [] : command.options,
      exampleOutput: guidance.exampleOutput ??
        `Example output — no command was executed.\n${guidance.output}`,
    };
  });
  assertUniqueIds(normalized, "command");
  return normalized;
}

export function markdownSections(markdown) {
  const result = {};
  let current = "intro";
  for (const line of String(markdown).split(/\r?\n/)) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      current = heading[1].trim().toLocaleLowerCase("en-US");
      result[current] = [];
    } else {
      (result[current] ??= []).push(line);
    }
  }
  return Object.fromEntries(Object.entries(result).map(([key, lines]) => [
    key,
    cleanMarkdown(lines.join("\n")),
  ]));
}

function cleanMarkdown(value) {
  return String(value ?? "")
    .replace(/^---[\s\S]*?---\s*/, "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/\*\*/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function titleFromMarkdown(markdown, fallback) {
  return /^#\s+(.+)$/m.exec(markdown)?.[1]?.replace(/\{\{[^}]+\}\}/g, "Poimen").trim() ?? fallback;
}

function loadContract(root, contractPath) {
  const source = publicPath(contractPath);
  assertReferencedFile(root, "catalog", contractPath);
  const markdown = fs.readFileSync(path.join(root, source), "utf8");
  return { source, markdown, sections: markdownSections(markdown) };
}

function buildWorkflows(root) {
  const catalog = readYaml(root, "framework/workflows/catalog.yaml").workflows;
  const entries = Object.entries(catalog).map(([id, value]) => {
    const contract = loadContract(root, value.contract);
    validateNamespaceTemplate(value.claude_invocation, "framework/workflows/catalog.yaml");
    validateNamespaceTemplate(value.codex_invocation, "framework/workflows/catalog.yaml");
    return {
      id,
      title: id.split("-").map((part) => part[0].toUpperCase() + part.slice(1)).join(" "),
      kind: value.kind,
      phase: value.phase ?? null,
      // Neutral command placeholders are authoring metadata, not public docs.
      invocations: {
        "claude-code": value.claude_invocation.replaceAll("{{commands.skill_prefix}}", "poimen"),
        codex: value.codex_invocation.replaceAll("{{commands.skill_prefix}}", "poimen"),
      },
      purpose: contract.sections.purpose || "See the workflow contract.",
      inputs: contract.sections.inputs || "See the workflow contract.",
      role: contract.sections["required role"] || "Not declared.",
      workers: contract.sections["required workers"] || "None declared.",
      reads: contract.sections["allowed reads"] || "See the workflow contract.",
      writes: contract.sections["allowed writes"] || "See the workflow contract.",
      prohibited: contract.sections["prohibited actions"] || "See the workflow contract.",
      approval: contract.sections["approval gate"] || "No explicit gate declared.",
      output: contract.sections["output artifact"] || contract.sections["artifact ownership"] || "See the workflow contract.",
      stop: contract.sections["stop condition"] || "Stops at its declared workflow boundary.",
      source: contract.source,
    };
  });
  assertUniqueIds(entries, "workflow");
  return entries.sort((a, b) => {
    const kind = { adoption: 0, outcome: 1, delivery: 2, maintenance: 3 };
    return (kind[a.kind] - kind[b.kind]) || ((a.phase ?? 99) - (b.phase ?? 99)) || a.id.localeCompare(b.id);
  });
}

function buildAdapters(root, workflows) {
  const catalog = readYaml(root, "framework/adapters/catalog.yaml").adapters;
  const capabilities = readYaml(root, "framework/adapters/capabilities.yaml").adapters;
  const entries = Object.entries(catalog).filter(([, value]) => value.release_support === "beta").map(([id, value]) => {
    assertReferencedFile(root, "framework/adapters/catalog.yaml", value.descriptor);
    const descriptorSource = publicPath(value.descriptor);
    const descriptor = readYaml(root, descriptorSource);
    const integrationInvocation = descriptor.integration_workflow?.invocation;
    const requirementsInvocation = descriptor.requirements_file_input?.invocation;
    if (!integrationInvocation) throw new Error(`Missing adapter integration invocation: ${id}`);
    if (!requirementsInvocation) throw new Error(`Missing adapter requirements file invocation: ${id}`);
    validateNamespaceTemplate(integrationInvocation, descriptorSource);
    validateNamespaceTemplate(requirementsInvocation, descriptorSource);
    const workflowInvocations = Object.fromEntries(workflows.map((workflow) => [
      workflow.id,
      workflow.invocations[id] ?? `${value.native_invocation_prefix}{{commands.skill_prefix}}-${workflow.id}`,
    ]));
    return {
      id,
      product: value.product,
      provider: value.provider,
      specificationStatus: value.specification_status,
      materializerStatus: value.materializer_status,
      runtimeValidationStatus: value.runtime_validation_status,
      releaseSupport: value.release_support,
      lifecycleParity: capabilities[id]?.status?.lifecycle_parity ?? "not-declared",
      nativePrefix: value.native_invocation_prefix,
      integrationInvocation: integrationInvocation.replaceAll("{{commands.skill_prefix}}", "poimen"),
      requirementsFileInvocation: requirementsInvocation.replaceAll("{{commands.skill_prefix}}", "poimen"),
      workflowInvocations: Object.fromEntries(Object.entries(workflowInvocations).map(([workflowId, invocation]) => [
        workflowId,
        String(invocation).replaceAll("{{commands.skill_prefix}}", "poimen"),
      ])),
      source: descriptorSource,
    };
  });
  assertUniqueIds(entries, "adapter");
  return entries.sort((a, b) => a.product.localeCompare(b.product));
}

function buildIntegrations(root) {
  const catalog = readYaml(root, "framework/integrations/catalog.yaml").capabilities;
  const capabilities = Object.entries(catalog).map(([id, value]) => ({
    id,
    title: value.display_name ?? id,
    purpose: value.purpose,
    status: value.status,
    permissions: value.default_permissions ?? {},
    fallback: value.default_fallback ?? null,
    source: "framework/integrations/catalog.yaml",
  }));
  const providers = new Map();
  for (const [capabilityId, capability] of Object.entries(catalog)) {
    assertReferencedFile(root, "framework/integrations/catalog.yaml", capability.capability_contract);
    for (const provider of capability.providers ?? []) {
      assertReferencedFile(root, "framework/integrations/catalog.yaml", provider.provider_contract);
      const current = providers.get(provider.id) ?? {
        id: provider.id,
        displayName: provider.display_name ?? provider.id,
        capabilities: [],
        bindings: {},
        transports: [],
        contracts: [],
        permissions: {},
        fallbacks: [],
        source: "framework/integrations/catalog.yaml",
      };
      current.capabilities.push(capabilityId);
      current.transports.push(...(provider.supported_transports ?? []));
      current.contracts.push(publicPath(provider.provider_contract));
      current.permissions = { ...current.permissions, ...(capability.default_permissions ?? {}) };
      if (capability.default_fallback) current.fallbacks.push(capability.default_fallback);
      for (const [agent, transports] of Object.entries(provider.supported_bindings ?? {})) {
        current.bindings[agent] = [...new Set([...(current.bindings[agent] ?? []), ...transports])];
      }
      providers.set(provider.id, current);
    }
  }
  const providerEntries = [...providers.values()].map((entry) => ({
    ...entry,
    capabilities: [...new Set(entry.capabilities)].sort(),
    transports: [...new Set(entry.transports)].sort(),
    contracts: [...new Set(entry.contracts)].sort(),
  })).sort((a, b) => a.displayName.localeCompare(b.displayName));
  assertUniqueIds(capabilities, "integration capability");
  assertUniqueIds(providerEntries, "integration provider");
  return { capabilities, providers: providerEntries };
}

function extractSetupSimulatorContract(root, adapters, integrations) {
  const namespaceSource = fs.readFileSync(path.join(root, "src/framework/namespace.ts"), "utf8");
  const scopeSource = fs.readFileSync(path.join(root, "src/config/scope.ts"), "utf8");
  const repoSource = fs.readFileSync(path.join(root, "src/workspace/repo-registration.ts"), "utf8");
  const setupSource = fs.readFileSync(path.join(root, "src/commands/setup-command.ts"), "utf8");
  const namespacePattern = /const NAMESPACE_SHAPE = \/([^/]+)\//.exec(namespaceSource)?.[1];
  const identifierPattern = /const ID = \/([^/]+)\//.exec(scopeSource)?.[1];
  const reservedBlock = /RESERVED_NAMESPACES[^=]*= new Set\(\[([\s\S]*?)\]\)/.exec(namespaceSource)?.[1] ?? "";
  const publicAgentIds = new Set(adapters.map((adapter) => adapter.id));
  const internalAgentIds = new Set(Object.entries(readYaml(root, "framework/adapters/catalog.yaml").adapters)
    .filter(([id, value]) => value.release_support !== "beta" && !publicAgentIds.has(id)).map(([id]) => id));
  const internalAgentNamespaceAliases = new Set([
    ...internalAgentIds,
    ...[...internalAgentIds].map((id) => id.replace(/-cli$/, "")),
  ]);
  const reservedNamespaces = [...reservedBlock.matchAll(/"([^"]+)"/g)]
    .map((match) => match[1])
    .filter((id) => !internalAgentNamespaceAliases.has(id));
  const choices = (name) => {
    const block = new RegExp(`export const ${name} = \\[([\\s\\S]*?)\\] as const;`).exec(repoSource)?.[1] ?? "";
    return [...block.matchAll(/\{\s*value:\s*"([^"]+)"[\s\S]*?label:\s*"([^"]+)"\s*\}/g)].map((match) => ({ value: match[1], label: match[2] }));
  };
  const stages = ["Namespace", "Workspace", "AI coding agents", "Repos", "Integrations", "Review and apply"];
  stages.forEach((title, index) => {
    if (!setupSource.includes(`[${index + 1}/6] ${title}`)) throw new Error(`Setup simulator drift: CLI stage ${index + 1} (${title}) is missing.`);
  });
  if (!namespacePattern || !identifierPattern || reservedNamespaces.length === 0) throw new Error("Setup simulator drift: canonical setup validators could not be derived.");
  return {
    command: "poimen setup",
    stages: stages.map((title, index) => ({ id: slug(title), title, number: index + 1 })),
    validators: { namespacePattern, identifierPattern, reservedNamespaces },
    modes: [{ value: "standalone", label: "Standalone repository — recommended for one Git repository" }, { value: "workspace", label: "Workspace / multi-repository project" }],
    workspaceRoles: [{ value: "root", label: "Control repo" }],
    repoTypes: choices("repoTypeChoices"),
    knowledgePlacements: choices("knowledgePlacementChoices"),
    agents: adapters.filter((adapter) => adapter.releaseSupport === "beta").map((adapter) => ({ id: adapter.id, product: adapter.product, releaseSupport: adapter.releaseSupport, demoStatus: "beta-detected" })),
    integrations: integrations.providers.map(({ id, displayName, capabilities }) => ({ id, displayName, capabilities })),
    sources: ["src/commands/setup-command.ts", "src/framework/namespace.ts", "src/config/scope.ts", "src/workspace/repo-registration.ts", "framework/adapters/catalog.yaml", "framework/integrations/catalog.yaml"],
  };
}

function buildWorkers(root) {
  const catalog = readYaml(root, "framework/workers/catalog.yaml").workers;
  const publicAgentIds = new Set(Object.entries(readYaml(root, "framework/adapters/catalog.yaml").adapters)
    .filter(([, value]) => value.release_support === "beta").map(([id]) => id));
  const entries = Object.entries(catalog).map(([id, value]) => {
    const contract = loadContract(root, value.contract);
    return {
      id,
      title: titleFromMarkdown(contract.markdown, id),
      group: value.group,
      defaultCapability: value.default_capability,
      integrationCapability: value.integration_capability ?? null,
      provider: value.provider ?? null,
      scope: contract.sections["context boundary"] || contract.sections["allowed operation categories"] || "Bounded by its generated context envelope.",
      returnContract: contract.sections["return contract"] || "STATUS, SUMMARY, DETAILS.",
      allowedPhases: value.allowed_phases,
      activation: value.activation,
      awaitPolicy: value.await_policy,
      parallelism: value.parallelism,
      writeMode: value.write_mode,
      fallback: value.fallback,
      adapterSupport: Object.fromEntries(Object.entries(value.adapter_support ?? {}).filter(([id]) => publicAgentIds.has(id))),
      source: contract.source,
    };
  });
  assertUniqueIds(entries, "worker");
  return entries.sort((a, b) => a.group.localeCompare(b.group) || a.id.localeCompare(b.id));
}

function buildGuardrails(root) {
  const catalog = readYaml(root, "framework/guardrails/catalog.yaml");
  const categories = catalog.categories.map((value) => {
    const source = `framework/guardrails/${value.file}`;
    if (!fs.existsSync(path.join(root, source))) throw new Error(`Missing guardrail category: ${source}`);
    const category = readYaml(root, source);
    return {
      id: value.id,
      title: value.title,
      kernel: Boolean(value.kernel),
      ruleCount: Array.isArray(category.rules) ? category.rules.length : 0,
      source,
    };
  });
  assertUniqueIds(categories, "guardrail category");
  return {
    kernel: catalog.kernel,
    categories,
    precedence: "The core kernel is always selected. Technology and project guardrails may tighten behavior; the most restrictive applicable rule wins.",
    evidenceLimit: "Catalog declarations are governance contracts, not proof of technical enforcement.",
    source: "framework/guardrails/catalog.yaml",
  };
}

function buildRoles(root) {
  const catalog = readYaml(root, "framework/roles/catalog.yaml").roles ?? {};
  assertUniqueIds(Object.entries(catalog).map(([id, role]) => ({ id: role.id ?? id })), "role");
  return Object.entries(catalog).map(([id, role]) => {
    const source = `framework/roles/${role.contract_path}`;
    const markdown = fs.readFileSync(path.join(root, source), "utf8");
    return {
      id,
      title: titleFromMarkdown(markdown, id),
      summary: markdownSections(markdown).purpose || cleanMarkdown(markdown).slice(0, 280),
      type: role.type,
      binding: role.binding,
      applicableWorkflows: role.applicable_workflows ?? [],
      source,
    };
  }).sort((a, b) => a.id.localeCompare(b.id));
}

function buildProfiles(root) {
  const catalog = readYaml(root, "framework/profiles/catalog.yaml").profiles ?? {};
  return Object.entries(catalog).map(([id, value]) => ({
    id,
    title: value.display_name ?? value.name ?? id,
    summary: value.description ?? value.purpose ?? "Optional technology-specific guidance.",
    source: "framework/profiles/catalog.yaml",
  })).sort((a, b) => a.id.localeCompare(b.id));
}

function buildLifecycle(workflows) {
  const delivery = workflows.filter((entry) => entry.kind === "delivery")
    .sort((a, b) => a.phase - b.phase)
    .map((entry) => ({
      ...entry,
      recommendedNext: entry.id === "review" ? "Human review" : null,
      automatic: "conditional-auto",
    }));
  for (let index = 0; index < delivery.length - 1; index += 1) {
    delivery[index].recommendedNext = delivery[index + 1].title.replace(/^Workflow contract:\s*/i, "");
  }
  delivery.push({
    id: "human-review",
    title: "Human review",
    kind: "authority",
    phase: 8,
    purpose: "Final authority: approve, request changes, or reject.",
    inputs: "Independent review artifact, task evidence, and the proposed change.",
    role: "Human.",
    workers: "None.",
    reads: "Review artifact, task artifacts, evidence, and change context.",
    writes: "The final human decision in the governed review surface.",
    prohibited: "Cannot be replaced by an AI approval.",
    approval: "This is the final approval authority.",
    output: "Approve, request changes, or reject.",
    stop: "Stops after the human decision. No deployment or merge is automatic.",
    recommendedNext: "Human-directed follow-up only.",
    automatic: false,
    source: "framework/governance/lifecycle.md",
  });
  return delivery;
}

function buildSearchIndex(data) {
  const entries = [];
  const add = (type, id, title, summary, location) => entries.push({
    id: `${type}:${id}`,
    type,
    title,
    summary: String(summary ?? "").slice(0, 240),
    location,
  });
  data.commands.forEach((item) => add("Command", item.id, item.syntax, `${item.description} ${item.purpose}`, `#command-${slug(item.id)}`));
  data.workflows.forEach((item) => add("Workflow", item.id, item.title, item.purpose,
    item.id === "add-guardrail" ? "#skills-guardrails" : `#workflow-${slug(item.id)}`));
  data.adapters.forEach((item) => add("Supported AI coding agent", item.id, item.product, "Checked-in adapter declaration", "#supported-agents"));
  data.workers.forEach((item) => add("Worker", item.id, item.id, `${item.group} ${item.scope}`, `#worker-${slug(item.id)}`));
  data.guardrails.categories.forEach((item) => add("Guardrail", item.id, item.title, `${item.ruleCount} declared rules`, "#skills-guardrails"));
  data.roles.forEach((item) => add("Role", item.id, item.title, item.summary, "#profiles-roles"));
  data.profiles.forEach((item) => add("Profile", item.id, item.title, item.summary, "#profiles-roles"));
  data.troubleshooting.forEach((item) => add("Troubleshooting", item.id, item.title, item.answer, "#troubleshooting"));
  data.glossary.forEach((item) => add("Glossary", item.id, item.term, item.definition, "#vocabulary"));
  return entries;
}

export function slug(value) {
  return String(value).toLocaleLowerCase("en-US").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function buildDocsData(root) {
  const commands = extractCliCommands(root);
  const workflows = buildWorkflows(root);
  const adapters = buildAdapters(root, workflows);
  const integrations = buildIntegrations(root);
  const workers = buildWorkers(root);
  const guardrails = buildGuardrails(root);
  const roles = buildRoles(root);
  const profiles = buildProfiles(root);
  const setupSimulator = extractSetupSimulatorContract(root, adapters, integrations);
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const lifecycle = buildLifecycle(workflows);
  const data = {
    schemaVersion: 1,
    generatedNotice: "Generated from repository sources. Do not edit .docs-dist/data/poimen-docs.json manually.",
    product: {
      name: "Poimen",
      version: packageJson.version,
      description: "Poimen is an open-source governance framework for running explicit, evidence-driven engineering workflows across AI coding agents.",
      repository: String(packageJson.repository?.url ?? "").replace(/^git\+/, "").replace(/\.git$/, ""),
      executable: "poimen",
      defaultNamespace: "poimen",
      namespacePattern: "^[a-z][a-z0-9-]{0,31}$",
      humanReviewFinal: true,
    },
    precedence: SOURCE_PRECEDENCE,
    commands,
    workflows,
    lifecycle,
    setupJourney: [
      { number: 1, title: "Namespace", body: "Choose the namespace used for generated directories, skills, and framework-facing names." },
      { number: 2, title: "Workspace", body: "Choose standalone or workspace mode, then confirm repo identity and workspace role/ID when applicable." },
      { number: 3, title: "Supported AI coding agents", body: "Poimen detects supported locally installed agents, shows only detected agents, supports multiple selections, and requires at least one." },
      { number: 4, title: "Repos", body: "From a workspace control repo, register repos explicitly. Registration does not scan or initialize source code." },
      { number: 5, title: "Integrations", body: "Optionally record project intent. Setup does not install, authenticate, discover, configure, or verify native MCPs." },
      { number: 6, title: "Review and apply", body: "Review the consolidated mutation plan. Nothing is written until human approval; dry-run remains available." },
    ],
    setupSimulator,
    adapters,
    integrations,
    workers,
    guardrails,
    roles,
    profiles,
    stateBoundaries: [
      { id: "runtime", title: "Framework/runtime", purpose: "Compact generated lifecycle, governance, schema, template, role, guardrail, and selected-adapter runtime contracts. It is not the full Poimen source repository.", suffix: "", secrets: "No credentials." },
      { id: "project", title: "Project/tracked", purpose: "Repo-specific configuration, knowledge, portable policy, and standalone lifecycle task artifacts. Intended to be committed with the repo.", suffix: "-project", secrets: "No credentials." },
      { id: "local", title: "Local/gitignored", purpose: "Machine paths, agent availability, model mappings, non-secret connection references, raw evidence, and the complete workspace-control task history. Never committed.", suffix: "-local", secrets: "No credentials, tokens, passwords, or private keys." },
    ],
    troubleshooting: [
      { id: "not-configured", title: "Poimen is not configured here", answer: "Run poimen setup from the repo you intend to configure. Resource commands require a discoverable generated namespace manifest." },
      { id: "workspace-member", title: "Repo registry is unavailable", answer: "Run repo management from the workspace control repo. A workspace member does not own the registry." },
      { id: "native-pending", title: "Integration remains pending", answer: "Invoke the adapter-native Poimen config workflow. The CLI intentionally does not discover, authenticate, or verify native MCPs." },
      { id: "requirements-file", title: "Requirements file is blocked", answer: "Supply exactly one readable regular text file. Relative paths resolve from the active repo; unsupported, empty, binary, or disallowed absolute paths remain blocked." },
      { id: "plan-conflict", title: "A mutation plan is blocked", answer: "Review the exact conflicting path and preserve user-owned content. Poimen does not overwrite an unresolved conflict." },
    ],
    glossary: [
      { id: "adapter", term: "Adapter", definition: "A declarative contract mapping neutral Poimen workflows to one AI coding agent's native surfaces." },
      { id: "control-repo", term: "Control repo", definition: "The workspace root that owns the portable registry and control-owned workspace knowledge." },
      { id: "intent", term: "Integration intent", definition: "Tracked selection and governance policy for a provider; it is separate from native configuration, authentication, and verification." },
      { id: "namespace", term: "Namespace", definition: "A stable lowercase identifier used in generated directories and workflow names. It does not rename the poimen executable." },
      { id: "role", term: "Role", definition: "Engineering responsibility and behavior for a workflow." },
      { id: "worker", term: "Worker", definition: "A bounded execution contract receiving a generated context envelope and returning STATUS, SUMMARY, and DETAILS." },
    ],
    sources: [
      "src/cli.ts",
      "framework/workflows/catalog.yaml",
      "framework/governance/lifecycle.md",
      "framework/adapters/catalog.yaml",
      "framework/adapters/capabilities.yaml",
      "framework/integrations/catalog.yaml",
      "framework/workers/catalog.yaml",
      "framework/guardrails/catalog.yaml",
      "framework/profiles/catalog.yaml",
      "framework/architecture/decision-log.md",
      "framework/architecture/source-audit.md",
      "README.md",
      "design/CLI_DESIGN_SYSTEM.md",
      "package.json",
    ],
  };
  sanitizePublicDocumentationValues(data);
  data.searchIndex = buildSearchIndex(data);
  validateDocsData(root, data);
  return data;
}

export function validateDocsData(root, data) {
  assertUniqueIds(data.commands, "command");
  assertUniqueIds(data.workflows, "workflow");
  assertUniqueIds(data.adapters, "adapter");
  assertUniqueIds(data.integrations.providers, "integration provider");
  assertUniqueIds(data.workers, "worker");
  const commandContract = (entry) => ({
    id: entry.id,
    command: entry.command,
    syntax: entry.syntax,
    arguments: entry.arguments,
    options: entry.options,
  });
  const executable = extractCliCommands(root).map(commandContract);
  const documented = data.commands.map(commandContract);
  if (JSON.stringify(executable) !== JSON.stringify(documented)) {
    throw new Error(
      `Documented command fields conflict with src/cli.ts (id, command, syntax, arguments, or options).`,
    );
  }
  const phaseIds = data.lifecycle.map((entry) => entry.id);
  const expected = ["requirements", "analysis", "clarification", "plan", "tasks", "implementation", "testing", "review", "human-review"];
  if (JSON.stringify(phaseIds) !== JSON.stringify(expected)) {
    throw new Error(`Lifecycle order conflicts with governance: ${phaseIds.join(" -> ")}`);
  }
  if (data.lifecycle.slice(0, -1).some((entry) => entry.automatic !== "conditional-auto") || data.lifecycle.at(-1).automatic !== false) {
    throw new Error("Lifecycle conditional-auto or final human stop semantics are invalid.");
  }
  const analysisWorkflow = data.workflows.find((entry) => entry.id === "analysis");
  const misspelledAnalysisSuffix = "an" + "aylze";
  if (!analysisWorkflow || Object.values(analysisWorkflow.invocations).some((invocation) => !String(invocation).includes("-analysis") || new RegExp(`-(?:analyze|${misspelledAnalysisSuffix})`, "i").test(String(invocation)))) {
    throw new Error("Analysis workflow invocations must use the canonical -analysis identifier.");
  }
  if (data.adapters.some((adapter) => Object.values(adapter.workflowInvocations ?? {}).some((invocation) => new RegExp(`-(?:analyze|${misspelledAnalysisSuffix})\\b`, "i").test(String(invocation))))) {
    throw new Error("Adapter workflow invocations contain a deprecated or misspelled analysis identifier.");
  }
  if (!data.product.humanReviewFinal || data.lifecycle.at(-1)?.id !== "human-review") {
    throw new Error("Human review is not represented as final authority.");
  }
  const serialized = JSON.stringify(data);
  if (/[A-Z]:[\\/](?:Users|Windows|Program Files|Grace Code)/i.test(serialized)) {
    throw new Error("Generated documentation leaks a machine-local absolute path.");
  }
  if (/(?:api[_-]?key|access[_-]?token|client[_-]?secret|password)\s*[:=]\s*["'][^"']+/i.test(serialized)) {
    throw new Error("Generated documentation contains secret-like data.");
  }
  return true;
}

function commandCard(command) {
  const formatDefault = (value) => {
    if (value === undefined) return "—";
    if (Array.isArray(value)) return JSON.stringify(value);
    return String(value);
  };
  const options = command.options.length
    ? `<div class="table-region" role="region" aria-label="${escapeHtml(command.syntax)} options" tabindex="0"><table><thead><tr><th>Flag</th><th>Value</th><th>Default</th><th>Repeatable</th><th>Description</th></tr></thead><tbody>${command.options.map((option) => {
      const value = /(<[^>]+>|\[[^\]]+\])/.exec(String(option.flags))?.[1] ?? "—";
      return `<tr><td data-label="Flag"><code>${escapeHtml(option.flags)}</code></td><td data-label="Value"><code>${escapeHtml(value)}</code></td><td data-label="Default">${escapeHtml(formatDefault(option.default))}</td><td data-label="Repeatable">${option.repeatable ? "Yes" : "No"}</td><td data-label="Description">${escapeHtml(option.description)}</td></tr>`;
    }).join("")}</tbody></table></div>`
    : `<p class="empty-state">No command-specific options.</p>`;
  const list = (label, values) => `<div><dt>${label}</dt><dd>${values.map(escapeHtml).join(" ")}</dd></div>`;
  const primary = command.examples[0];
  return `<article class="reference-card command-card" id="command-${slug(command.id)}" data-search-title="${escapeHtml(command.syntax)}">
    <div class="card-heading"><div><p class="eyebrow">CLI reference</p><h3>${escapeHtml(command.syntax)}</h3><p class="card-summary">${escapeHtml(command.purpose)}</p></div><div class="command-actions">${copyButton(primary)}</div></div>
    <details class="command-details"><summary>Show details</summary>
    ${options}
    <dl class="fact-grid">
      ${list("Preconditions", command.preconditions)}
      ${list("Writes", command.writes)}
      ${list("Never does", command.nonActions)}
      ${list("Confirmation", [command.confirmation])}
      ${list("Output", [command.output])}
      ${list("Common errors", command.errors)}
      ${list("Recommended next action", [command.nextAction])}
    </dl>
    <div class="examples"><h4>Examples</h4>${command.examples.map((example) => `<div class="code-row"><code>${escapeHtml(example)}</code>${copyButton(example)}</div>`).join("")}</div>
    <p class="source-note">Source: <code>${escapeHtml(command.source)}</code></p>
    </details>
  </article>`;
}

function sanitizePublicDocumentationValues(value) {
  if (typeof value === "string") return value
    .replaceAll("{{commands.skill_prefix}}", "poimen")
    .replaceAll("{{namespace.display_name}}", "Poimen")
    .replaceAll("{{paths.project}}", "the configured project path")
    .replace(/\{\{[^}]+\}\}/g, "configured Poimen value")
    .replace(/<native-[^>]+>/g, "agent-native workflow");
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) value[index] = sanitizePublicDocumentationValues(value[index]);
    return value;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) value[key] = sanitizePublicDocumentationValues(child);
  }
  return value;
}

const ICON_PATHS = {
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42"/>',
  moon: '<path d="M20.4 15.2A8.5 8.5 0 0 1 8.8 3.6 8.5 8.5 0 1 0 20.4 15.2Z"/>',
  github: '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3.3-.4 6.8-1.6 6.8-7.4A5.8 5.8 0 0 0 19.3 3 5.4 5.4 0 0 0 19.1 0S17.9-.4 15 1.5a14 14 0 0 0-6 0C6.1-.4 4.9 0 4.9 0a5.4 5.4 0 0 0-.2 3A5.8 5.8 0 0 0 3.2 7.1c0 5.8 3.5 7 6.8 7.4A4.8 4.8 0 0 0 9 18v4"/><path d="M9 19c-3 .9-3-1.5-4.2-2"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  shieldCheck: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
};

function icon(name, className = "") {
  if (!ICON_PATHS[name]) throw new Error(`Unknown documentation icon: ${name}`);
  return `<svg class="docs-icon${className ? ` ${className}` : ""}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICON_PATHS[name]}</svg>`;
}

function copyButton(value) {
  return `<button class="copy-button icon-only" type="button" data-copy="${escapeHtml(value)}" aria-label="Copy ${escapeHtml(value)} to clipboard" title="Copy command" data-tooltip="Copy command"><span data-copy-icon>${icon("copy")}</span><span data-copy-success hidden>${icon("check")}</span><span class="sr-only">Copy</span></button>`;
}

function commandRow(value, attributes = "") {
  return `<div class="code-row" ${attributes}><span class="command-prompt" aria-hidden="true">$</span><code>${escapeHtml(value)}</code>${copyButton(value)}</div>`;
}

function nativeCommand(adapter, workflowId, suffix = "") {
  const template = adapter.workflowInvocations[workflowId];
  if (!template) return "";
  const namespace = "poimen";
  const command = template.replaceAll("__NAMESPACE__", namespace);
  return `${command}${suffix}`;
}

function nativeCommandElement(adapter, workflowId, suffix = "") {
  const prefix = adapter.nativePrefix ?? "/";
  const command = nativeCommand(adapter, workflowId, suffix);
  return `<div class="invocation-row canonical-command" data-namespace-command="${escapeHtml(workflowId)}" data-agent-prefix="${escapeHtml(prefix)}" data-command-suffix="${escapeHtml(suffix)}"><span class="agent-label">${escapeHtml(adapter.product.toUpperCase())}</span><code>${escapeHtml(command)}</code>${copyButton(command)}</div>`;
}

function nativeCommandsForWorkflow(data, workflowId, suffix = "") {
  return data.adapters.filter((entry) => entry.releaseSupport === "beta")
    .map((adapter) => nativeCommandElement(adapter, workflowId, suffix)).join("");
}

function supportedAgentsTable(data) {
  return `<section class="doc-section supported-agents-section" id="supported-agents"><p class="eyebrow">AI coding-agent adapters</p><h2>Supported beta adapters</h2><p>Release support, adapter declaration, materialization, local availability, and native runtime verification are separate facts. Setup offers the currently supported beta adapters detected locally.</p><div class="table-region" role="region" aria-label="AI coding-agent adapter support" tabindex="0"><table class="agent-table"><thead><tr><th>Agent</th><th>Release support</th><th>Materializer</th><th>Native prefix</th><th>AI coding-agent command</th></tr></thead><tbody>${data.adapters.map((adapter) => {
    const prefix = adapter.nativePrefix ?? "/";
    return `<tr><td>${escapeHtml(adapter.product)}</td><td>${escapeHtml(adapter.releaseSupport)}</td><td>${escapeHtml(adapter.materializerStatus)}</td><td><code>${escapeHtml(prefix)}</code></td><td><code data-namespace-pattern data-agent-prefix="${escapeHtml(prefix)}">${escapeHtml(`${prefix}poimen-<workflow>`)}</code></td></tr>`;
  }).join("")}</tbody></table></div><p class="constraint">A checked-in adapter is declared; it does not prove local installation, authentication, availability, or native runtime verification.</p></section>`;
}

function goalDocumentation(data) {
  return `<section class="doc-section" id="goal"><p class="eyebrow">Bounded outcomes</p><h2>Goal: focused delivery outside the lifecycle</h2><p>Goal handles one focused, measurable repository outcome without creating or advancing lifecycle state. It is distinct from lifecycle auto mode: Goal has separate artifacts, statuses, budgets, suitability, and review, while auto mode continues approved delivery phases.</p><div class="workflow-invocations">${data.adapters.map((adapter) => {
    const command = nativeCommand(adapter, "goal", ' "fix the parser regression"');
    return `<div class="invocation-row"><span class="agent-label">${escapeHtml(adapter.product)}</span><code>${escapeHtml(command)}</code>${copyButton(command)}</div>`;
  }).join("")}</div><div class="comparison-grid"><article><h3>Eligible</h3><p>Bounded bug fixes, refactors, documentation, test repairs, UI corrections, and dependency maintenance with explicit local validation.</p></article><article><h3>Clarify or escalate</h3><p>Ambiguous outcomes wait for a human. Architecture, breaking contracts, risky migration, auth, production infrastructure, broad cross-repo work, or high/critical risk belong in requirements.</p></article><article><h3>Prohibited</h3><p>No deploy, merge, push, publication, destructive external action, credential change, secret write, or silent scope expansion.</p></article></div><h3>Artifacts and controls</h3><p>Each invocation owns <code>goals/GOAL-YYYY-NNN/goal.md</code> and <code>result.md</code>, never lifecycle task artifacts. Use <code>--from-file &lt;path&gt;</code>, <code>--dry-run</code>, <code>--resume GOAL-YYYY-NNN</code>, or <code>--risk low|medium|high|critical</code>. Completion requires satisfied criteria, honest validation evidence, guardrail compliance, bounded scope, and—when configured—a reviewer context distinct from implementation.</p><p class="constraint">Escalation may prepare a draft requirements seed, but Goal never starts requirements or changes lifecycle completion. Dry-run makes no implementation change and ends at <code>dry_run_completed</code>.</p></section>`;
}

function lifecycleCards(data) {
  return data.lifecycle.map((phase, index) => `<article class="phase-panel${index === 0 ? " is-active" : ""}" id="workflow-${slug(phase.id)}" data-phase-panel="${escapeHtml(phase.id)}">
    <p class="eyebrow">${phase.kind === "authority" ? "Final authority" : `Delivery phase ${phase.phase}`}</p>
    <h3>${escapeHtml(phase.title)}</h3>
    <p>${escapeHtml(phase.purpose)}</p>
    ${phase.id === "human-review" ? `<p class="constraint">Human review is guidance and final authority; it has no automatic command.</p>` : `<div class="workflow-invocations" aria-label="Supported AI coding agent commands">${nativeCommandsForWorkflow(data, phase.id)}</div>`}
    <dl class="fact-grid">
      <div><dt>Inputs</dt><dd>${escapeHtml(phase.inputs)}</dd></div>
      <div><dt>Role</dt><dd>${escapeHtml(phase.role)}</dd></div>
      <div><dt>Workers</dt><dd>${escapeHtml(phase.workers)}</dd></div>
      <div><dt>Reads</dt><dd>${escapeHtml(phase.reads)}</dd></div>
      <div><dt>Writes</dt><dd>${escapeHtml(phase.writes)}</dd></div>
      <div><dt>Prohibited</dt><dd>${escapeHtml(phase.prohibited)}</dd></div>
      <div><dt>Approval gate</dt><dd>${escapeHtml(phase.approval)}</dd></div>
      <div><dt>Output</dt><dd>${escapeHtml(phase.output)}</dd></div>
      <div><dt>Stop condition</dt><dd>${escapeHtml(phase.stop)}</dd></div>
    </dl>
    <div class="next-callout"><strong>Recommended next action</strong>${phase.id === "requirements" ? `<span class="recommended-command" data-namespace-command="analysis" data-agent-prefix="/"><code>/poimen-analysis</code>${copyButton("/poimen-analysis")}</span>` : `<span>${escapeHtml(phase.recommendedNext)}</span>`}<small>Manual stops; eligible auto continues after pause-policy evaluation</small></div>
  </article>`).join("");
}

function adoptionWorkflowCards(data) {
  return data.workflows.filter((workflow) => workflow.kind !== "delivery").map((workflow) => `<article class="reference-card workflow-card" id="workflow-${slug(workflow.id)}">
    <p class="eyebrow">${escapeHtml(workflow.kind)} workflow</p>
    <h3>${escapeHtml(workflow.title)}</h3>
    <p>${escapeHtml(workflow.purpose)}</p>
    <div class="workflow-invocations" aria-label="Supported AI coding agent commands">${nativeCommandsForWorkflow(data, workflow.id, workflow.id === "init" ? " --here --scan full" : "")}</div>
    <details><summary>Reads, writes, approval, and stop boundary</summary><dl class="fact-grid"><div><dt>Inputs</dt><dd>${escapeHtml(workflow.inputs)}</dd></div><div><dt>Role</dt><dd>${escapeHtml(workflow.role)}</dd></div><div><dt>Reads</dt><dd>${escapeHtml(workflow.reads)}</dd></div><div><dt>Writes</dt><dd>${escapeHtml(workflow.writes)}</dd></div><div><dt>Prohibited</dt><dd>${escapeHtml(workflow.prohibited)}</dd></div><div><dt>Approval</dt><dd>${escapeHtml(workflow.approval)}</dd></div><div><dt>Output</dt><dd>${escapeHtml(workflow.output)}</dd></div><div><dt>Stop</dt><dd>${escapeHtml(workflow.stop)}</dd></div></dl></details>
    <p class="source-note">Source: <code>${escapeHtml(workflow.source)}</code></p>
  </article>`).join("");
}

function explorerCards(items, type) {
  return items.map((item) => {
    if (type === "adapter") {
      return `<article class="mini-card" id="adapter-${slug(item.id)}"><p class="eyebrow">${escapeHtml(item.provider)}</p><h3>${escapeHtml(item.product)}</h3><p>Specification: ${escapeHtml(item.specificationStatus)} · Materializer: ${escapeHtml(item.materializerStatus)}</p><code>${escapeHtml(item.integrationInvocation)}</code><p class="constraint">Catalog metadata does not prove runtime availability.</p></article>`;
    }
    if (type === "provider") {
      return `<article class="mini-card" id="provider-${slug(item.id)}"><p class="eyebrow">Provider</p><h3>${escapeHtml(item.displayName)}</h3><p>${escapeHtml(item.capabilities.join(" · "))}</p><p>Bindings: ${escapeHtml(Object.keys(item.bindings).join(", ") || "Not declared")}</p><details><summary>Restrictive policy and fallback</summary><pre>${escapeHtml(JSON.stringify({ permissions: item.permissions, fallback: item.fallbacks }, null, 2))}</pre></details><p class="constraint">Selected intent is separate from configuration, authentication, and verification.</p></article>`;
    }
    return `<article class="mini-card" id="worker-${slug(item.id)}"><p class="eyebrow">${escapeHtml(item.group)} worker</p><h3>${escapeHtml(item.id)}</h3><p>${escapeHtml(item.scope)}</p><dl><dt>Default capability</dt><dd>${escapeHtml(item.defaultCapability)}</dd><dt>Integration dependency</dt><dd>${escapeHtml(item.integrationCapability ?? "None")}</dd><dt>Return</dt><dd>${escapeHtml(item.returnContract)}</dd></dl></article>`;
  }).join("");
}

function legacyRenderDocsHtml(data) {
  const embedded = JSON.stringify(data)
    .replaceAll("{{commands.skill_prefix}}", data.product.defaultNamespace)
    .replaceAll("{{namespace.display_name}}", "Poimen")
    .replaceAll("{{paths.project}}", "the configured project path")
    .replace(/\{\{[^}]+\}\}/g, "configured Poimen value")
    .replace(/<native-[^>]+>/g, "agent-native workflow")
    .replaceAll("<", "\\u003c");
  const nav = [
    ["Getting Started", [["overview", "Overview"], ["installation", "Installation"], ["quick-start", "Quick Start"]]],
    ["Setup Journey", [["setup-journey", "poimen setup"], ["agent-workflows", "Initialize Knowledge"], ["knowledge-review", "Review Knowledge"], ["goal", "Run a Goal"], ["start-lifecycle", "Start the Lifecycle"]]],
    ["Lifecycle", [["lifecycle", "Lifecycle"], ...data.lifecycle.map((phase) => [`workflow-${slug(phase.id)}`, phase.id === "review" ? "Independent AI review" : phase.title])]],
    ["CLI Reference", [["cli-reference", "CLI Reference"], ["command-poimen-setup", "poimen setup"], ["command-poimen-config", "poimen config"], ["command-poimen-repo", "poimen repo"], ["command-poimen-integration", "poimen integration"]]],
    ["Advanced", [["init-outputs", "Init outputs"], ["workspaces", "Workspaces and repos"], ["knowledge-placement", "Knowledge placement"], ["profiles-roles", "Profiles and roles"], ["skills-guardrails", "Skills and Guardrails"], ["workers", "Workers"], ["integrations", "Integrations"], ["state-boundaries", "State boundaries"], ["security", "Security model"]]],
    ["Reference", [["configuration-files", "Configuration files"], ["status-vocabulary", "Status vocabulary"], ["glossary", "Glossary"], ["supported-agents", "Supported AI Agents"], ["troubleshooting", "Troubleshooting"]]],
  ];
  const html = `<!doctype html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="${escapeHtml(data.product.description)}">
  <meta name="color-scheme" content="dark light">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests">
  <title>Poimen Documentation</title>
  <link rel="stylesheet" href="assets/docs.css">
  <script src="assets/docs.js" defer></script>
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to content</a>
  <header class="site-header">
    <button class="icon-button mobile-only" type="button" data-nav-toggle aria-expanded="false" aria-controls="primary-nav"><span aria-hidden="true">☰</span><span class="sr-only">Open navigation</span></button>
    <a class="brand" href="#overview" aria-label="Poimen documentation home"><span class="brand-mark" aria-hidden="true">P</span><span>POIMEN</span><small>Documentation</small></a>
    <button class="search-trigger" type="button" data-search-open><span aria-hidden="true">⌕</span><span>Search documentation</span><kbd>Ctrl K</kbd></button>
    <div class="header-actions">
      <button class="icon-button" type="button" data-theme-toggle aria-label="Switch to light theme"><span aria-hidden="true">◐</span></button>
      <a class="icon-button" href="${escapeHtml(data.product.repository)}" target="_blank" rel="noopener noreferrer" aria-label="Poimen repository on GitHub"><span aria-hidden="true">↗</span></a>
    </div>
  </header>
  <div class="terminal-prompt" aria-label="Current documentation location"><span class="prompt-identity">poimen@docs</span><span class="prompt-separator">:</span><span class="prompt-path" data-prompt-path>~/overview</span><span class="prompt-symbol" aria-hidden="true">$</span><span class="prompt-cursor" aria-hidden="true"></span></div>
  <div class="app-shell">
    <nav class="left-nav" id="primary-nav" aria-label="Documentation">${nav.map(([group, items]) => `<section><h2>${escapeHtml(group)}</h2>${items.map(([id, label]) => `<a href="#${escapeHtml(id)}">${escapeHtml(label)}</a>`).join("")}</section>`).join("")}</nav>
    <main id="main-content" tabindex="-1">
      <section class="hero doc-section" id="overview">
        <div class="hero-copy"><p class="eyebrow">Open-source engineering governance</p><h1>Explicit workflows.<br><span>Human authority.</span></h1><p>${escapeHtml(data.product.description)}</p><div class="hero-actions"><a class="button primary" href="#cli-reference">Explore commands</a><a class="button" href="#lifecycle">Understand the lifecycle</a></div><p class="final-authority"><span aria-hidden="true">✓</span> Human review is final in manual and auto modes.</p></div>
        <div class="terminal-card" aria-label="Documentation terminal simulator"><div class="terminal-bar"><span></span><span></span><span></span><p>poimen://docs terminal</p></div><div class="terminal-body"><p class="terminal-notice">No commands are executed.</p><label for="terminal-input">Enter a documented command</label><div class="terminal-input-row"><span aria-hidden="true">$</span><input id="terminal-input" value="poimen repo list" autocomplete="off" spellcheck="false"><button type="button" data-terminal-run>Inspect</button></div><div class="terminal-output" data-terminal-output aria-live="polite"><p><strong>poimen repo list</strong></p><p>Lists registered repos from documented project state.</p><p class="muted">Documentation simulation — no repository was accessed.</p></div><div class="terminal-actions"><button type="button" data-terminal-copy>Copy command</button><button type="button" data-terminal-reset>Reset</button></div></div>
      </section>
      <section class="doc-section" id="installation"><p class="eyebrow">Getting started</p><h2>Install and configure</h2><div class="split-grid"><article><h3>Install from this checkout</h3><p>This source package requires Node.js 22 or newer. From the repository root, install it globally from the trusted checkout.</p><div class="code-row"><code>npm install --global .</code><button class="copy-button compact" type="button" data-copy="npm install --global .">Copy</button></div><p class="constraint">Package-registry publication availability is not claimed by this source build.</p></article><article id="quick-start"><h3>Quick start</h3><ol class="steps"><li><code>poimen setup</code><span>Configure identity and materialize native workflows. Setup does not generate knowledge.</span></li></ol></article></div></section>
      <section class="doc-section" id="init-outputs"><p class="eyebrow">Init outputs</p><h2>Evidence-backed, repo-local knowledge</h2><p><code>poimen setup</code> installs the generated native init workflow; it does not create the project knowledge directory. Init requires separate selectable default-Yes confirmations before analysis and writes. The configured repository is already the service/project boundary, files are created only when evidence exists, and existing layouts are never silently migrated.</p><div class="table-wrap"><table><thead><tr><th>Knowledge type</th><th>Generated location</th></tr></thead><tbody><tr><td>System purpose and conventions</td><td><code>knowledge/system/overview.md</code></td></tr><tr><td>System topology and constraints</td><td><code>knowledge/system/architecture.md</code></td></tr><tr><td>Business rules and invariants</td><td><code>knowledge/business/&lt;feature-id&gt;.md</code></td></tr><tr><td>APIs, events, payloads, schemas</td><td><code>knowledge/contracts/&lt;feature-id&gt;.md</code></td></tr><tr><td>Components, flows, data models</td><td><code>knowledge/architecture/&lt;feature-id&gt;.md</code></td></tr><tr><td>Other data-oriented knowledge</td><td><code>knowledge/data/&lt;feature-id&gt;.md</code></td></tr><tr><td>Tests, fixtures, coverage focus</td><td><code>knowledge/testing/&lt;feature-id&gt;.md</code></td></tr><tr><td>Runtime, deployment, runbooks</td><td><code>knowledge/operations/&lt;feature-id&gt;.md</code></td></tr></tbody></table></div><p class="constraint">When no supporting evidence exists, init reports “No evidence found”; it does not create an empty placeholder or claim successful generation.</p></section>
      <section class="doc-section" id="core-concepts"><p class="eyebrow">Core concepts</p><h2>Deterministic configuration, agent-native delivery</h2><div class="principle-grid"><article><span>01</span><h3>CLI boundary</h3><p>The CLI plans, reviews, validates, and materializes deterministic configuration.</p></article><article><span>02</span><h3>Agent boundary</h3><p>Enabled AI coding agents run generated workflows through their native surfaces.</p></article><article><span>03</span><h3>Human boundary</h3><p>Humans explicitly start requirements and retain final review authority.</p></article></div></section>
      <section class="doc-section" id="cli-reference"><p class="eyebrow">CLI reference</p><h2>Executable commands</h2><p>Generated from <code>src/cli.ts</code>. The executable name remains <code>poimen</code> for every namespace.</p>
        <div class="namespace-builder"><div><label for="namespace-input">Generated framework namespace</label><p>Lowercase letters, numbers, and hyphens; 1–32 characters.</p></div><input id="namespace-input" value="poimen" maxlength="32" pattern="[a-z][a-z0-9-]{0,31}" aria-describedby="namespace-status"><button type="button" data-namespace-reset>Reset</button><p id="namespace-status" data-namespace-status aria-live="polite">Using the default namespace.</p><div class="namespace-results" data-namespace-results></div></div>
        <div class="stack">${data.commands.map(commandCard).join("")}</div>
      </section>
      <section class="doc-section" id="agent-workflows"><p class="eyebrow">Initialize Knowledge</p><h2>Supported AI coding agents</h2><p>Poimen exposes the same lifecycle semantics through each supported AI coding agent’s native command surface. Native syntax differs by agent, and these workflows must be invoked explicitly.</p><div class="stack">${adoptionWorkflowCards(data)}</div></section>
      ${goalDocumentation(data)}
      <section class="doc-section" id="lifecycle"><p class="eyebrow">Lifecycle explorer</p><h2>Manual by default, task-local auto by choice</h2><p><strong>Manual</strong> is the default and safest general-purpose mode: invoke one phase, review its gate, and stop. <strong>Auto</strong> is recommended only for small, bounded, low-risk bug fixes, focused refactors, documentation, and small test or configuration changes. It preserves every phase contract and stops for final human review.</p><div class="comparison-grid"><article><h3>Manual (default)</h3><p>Separate human invocation and existing requirements, scope, and plan approvals.</p></article><article><h3>Auto (opt-in)</h3><p>Continues eligible phases after explicit requirements authorization. It pauses for blocking questions, approval assumptions, contradictions, high/critical risk, scope growth, readiness failure, plan deviations, missing required evidence, protected operations, policy gates, context isolation, or material backward corrections.</p></article><article><h3>Never authorized</h3><p>Deployment, production mutation, merge, destructive action, credential bypass, silent scope expansion, or automatic final approval.</p></article></div><div class="phase-stepper" role="tablist" aria-label="Lifecycle phases">${data.lifecycle.map((phase, index) => `<button type="button" role="tab" aria-selected="${index === 0}" aria-controls="workflow-${slug(phase.id)}" data-phase="${escapeHtml(phase.id)}"><span>${phase.phase}</span>${escapeHtml(phase.id === "review" ? "AI review" : phase.title)}</button>`).join("")}</div><div class="phase-panels">${lifecycleCards(data)}</div></section>
      <section class="doc-section" id="workspaces"><p class="eyebrow">Framework</p><h2>Workspaces and repos</h2><div class="comparison-grid"><article><h3>Standalone</h3><p>Curated lifecycle artifacts remain tracked under <code data-namespace-path="-project/tasks">.poimen-project/tasks/</code>; runtime and raw evidence stay local.</p></article><article><h3>Workspace control repo</h3><p>Owns the registry and stores the complete task directory under the Git-ignored <code data-namespace-path="-local/tasks">.poimen-local/tasks/</code>. No tracked task index or completion summary is created.</p></article><article><h3>Workspace member</h3><p>Cannot create lifecycle task state. Run Requirements from the workspace control repo.</p></article></div><p class="constraint">Workspace task history is machine-local and does not travel through Git. External work items and task branches remain the durable shared references; legacy tracked workspace task files are ignored without migration or deletion.</p></section>
      <p class="constraint">Poimen uses deterministic index-first context selection and records task-scoped context decisions.</p>
      <section class="doc-section" id="knowledge-placement"><p class="eyebrow">Knowledge placement</p><h2>Federated knowledge ownership</h2><div class="placement-compare"><article class="recommended"><p class="badge">Managed member</p><h3>Target repo</h3><p>Detailed business and technical knowledge stays with the repository that owns it.</p><code>target-repo</code></article><article><h3>Reference only</h3><p>No permanent Poimen files. Explicit task scope permits read-only inspection and task-scoped findings only.</p><code>reference-only</code></article></div><h3>Context enforcement status</h3><div class="table-region" role="region" aria-label="Context architecture implementation status" tabindex="0"><table><thead><tr><th>Status</th><th>Boundary</th></tr></thead><tbody><tr><td>Implemented</td><td>Repository ID/binding routing, index-first deterministic selection, structured persistence, replay/invalidation, local telemetry, and worker-envelope validation.</td></tr><tr><td>Agent-guided</td><td>Meaningful task topics and changed paths, semantic knowledge drafting, and missing-context escalation decisions.</td></tr><tr><td>Adapter-dependent</td><td>Filesystem, sandbox, MCP/tool access, worker spawning, and native isolation.</td></tr><tr><td>Not yet proven</td><td>Universal token savings and real-world multi-repository performance; benchmark tokens are fixture estimates.</td></tr></tbody></table></div><p class="constraint">The control repo owns registry, routing, relationships, cross-repo architecture, and workspace task state. It does not duplicate managed-member detailed knowledge.</p></section>
      <section class="doc-section" id="profiles-roles"><p class="eyebrow">Profiles and roles</p><h2>Technology context and engineering responsibility</h2><p>Profiles add optional technology-specific guidance. Roles define responsibility and behavior; they are not executable workers.</p><div class="chip-cloud">${data.profiles.map((item) => `<span>${escapeHtml(item.title)}</span>`).join("") || "<span>No optional profiles declared.</span>"}</div><div class="card-grid">${data.roles.map((item) => `<article class="mini-card"><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.summary)}</p></article>`).join("")}</div></section>
      ${skillsGuardrailsSection(data)}
      <section class="doc-section" id="workers"><p class="eyebrow">Workers</p><h2>Bounded subagent contracts</h2><p>A role defines responsibility. A worker receives a bounded context envelope, writes only within its declared boundary, and returns a concise result.</p><div class="card-grid">${explorerCards(data.workers, "worker")}</div></section>
      <section class="doc-section" id="integrations"><p class="eyebrow">Integrations</p><h2>Project intent is not native readiness</h2><div class="boundary-line"><span>Selected in project</span><span>Native configuration</span><span>Authentication</span><span>Verification</span></div><p>Poimen owns the first boundary. The active AI coding agent and provider-native flow own the remaining boundaries.</p><div class="card-grid">${explorerCards(data.integrations.providers, "provider")}</div></section>
      <section class="doc-section" id="adapters"><p class="eyebrow">Supported AI coding agents</p><h2>One neutral contract, native invocation forms</h2><p>Internally, agent adapters translate neutral Poimen semantics into each agent’s native files and commands.</p><div class="card-grid">${explorerCards(data.adapters, "adapter")}</div></section>
      <section class="doc-section" id="state-boundaries"><p class="eyebrow">State boundaries</p><h2>Portable intent stays separate from local evidence</h2><div class="state-grid">${data.stateBoundaries.map((item) => `<article><p class="eyebrow">${escapeHtml(item.title)}</p><h3>${escapeHtml(item.purpose)}</h3><code>${escapeHtml(item.examples[0])}</code><p>${escapeHtml(item.secrets)}</p></article>`).join("")}</div></section>
      <section class="doc-section" id="security"><p class="eyebrow">Security model</p><h2>Untrusted input, no credentials</h2><ul class="check-list"><li>Catalog and external integration content are treated as untrusted data.</li><li>The documentation simulator never executes commands or reads repositories.</li><li>Generated public data contains repository-relative source paths only.</li><li>No analytics, trackers, remote scripts, credentials, or arbitrary URL fetching.</li><li>Governance declarations do not overclaim technical enforcement.</li></ul></section>
      <section class="doc-section" id="configuration-files"><p class="eyebrow">Reference</p><h2>Configuration surfaces</h2><p data-namespace-directories>With namespace <code>poimen</code>, generated directories are <code>.poimen/</code>, <code>.poimen-project/</code>, and <code>.poimen-local/</code>. The executable remains <code>poimen</code>.</p></section>
      <section class="doc-section" id="status-vocabulary"><p class="eyebrow">Status vocabulary</p><h2>Text remains authoritative</h2><div class="status-grid"><span><b>OK</b> Completed with evidence</span><span><b>WARN</b> Attention required</span><span><b>ERROR</b> Failed or blocked</span><span><b>PENDING</b> Not completed</span><span><b>UNAVAILABLE</b> Could not be executed</span><span><b>UNSUPPORTED</b> Not supported by the active surface</span></div></section>
      <section class="doc-section" id="glossary"><p class="eyebrow">Glossary</p><h2>Shared vocabulary</h2><dl class="glossary">${data.glossary.map((item) => `<div><dt>${escapeHtml(item.term)}</dt><dd>${escapeHtml(item.definition)}</dd></div>`).join("")}</dl></section>
      ${supportedAgentsTable(data)}
      <section class="doc-section" id="troubleshooting"><p class="eyebrow">Troubleshooting</p><h2>Actionable failure states</h2>${data.troubleshooting.map((item) => `<details><summary>${escapeHtml(item.title)}</summary><p>${escapeHtml(item.answer)}</p></details>`).join("")}</section>
      <footer><p>Generated from executable definitions and authoritative framework contracts.</p><p>No commands are executed by this site. Human review remains final.</p></footer>
    </main>
    <aside class="right-toc" aria-label="On this page"><h2>On this page</h2><nav data-page-toc></nav></aside>
  </div>
  <dialog class="search-dialog" data-search-dialog aria-labelledby="search-title"><div class="search-shell"><div class="search-heading"><div><p class="eyebrow">Global search</p><h2 id="search-title">Find Poimen documentation</h2></div><button class="icon-button" type="button" data-search-close aria-label="Close search">×</button></div><label class="search-box"><span class="sr-only">Search commands, workflows, and concepts</span><input type="search" data-search-input autocomplete="off" placeholder="Search commands, workflows, providers…"></label><p class="search-count" data-search-count aria-live="polite">Type to search generated documentation.</p><div class="search-results" data-search-results role="listbox" aria-label="Search results"></div></div></dialog>
  <div class="nav-backdrop" data-nav-backdrop hidden></div>
  <div class="terminal-boot" data-terminal-boot role="status" aria-live="polite" aria-label="Poimen documentation initialized"><div class="boot-title"><span aria-hidden="true">$</span> poimen documentation</div><p><span aria-hidden="true">OK</span> Loading generated references</p><p><span aria-hidden="true">OK</span> Initializing documentation workspace</p><p><span aria-hidden="true">OK</span> Ready</p></div>
  <div class="sr-only" aria-live="polite" data-announcer></div>
  <script id="poimen-docs-data" type="application/json">${embedded}</script>
</body>
</html>`;
  return legacyPostProcessDocsHtml(html, data);
}

function setupJourneySection(data) {
  const details = [
    ["Namespace", "Configures generated framework names.", "Accept the recommended poimen default, or choose No and enter a custom lowercase kebab-case value.", "Generated directories and workflow names change; the poimen executable never changes."],
    ["Workspace", "Configures standalone or workspace identity.", "Choose standalone for one Git repo, or workspace when this control repo coordinates multiple explicitly registered repos.", "Workspace-member compatibility remains readable but is not promoted for new setup."],
    ["AI coding agents", "Selects supported beta agents detected locally.", "Choose one or more detected beta agents; only one is used for each Init run.", "Setup does not infer beta support from catalog order."],
    ["Repos", "Configures the active standalone repo or explicit workspace source-repo registrations.", "A workspace control repo may register source repos explicitly.", "Registration does not scan or initialize source code; a workspace member does not control the registry."],
    ["Integrations", "Records optional project integration intent and restrictive policy.", "Define or select integrations appropriate to the project.", "Native configuration, authentication, and verification remain outside this setup stage."],
    ["Review and Apply", "Shows tracked, machine-local, and agent-native effects before any write.", "Approval uses selectable Yes/No options with Yes first and selected by default.", "Nothing is written before approval. --dry-run writes nothing, and setup does not analyze source, initialize knowledge, or start the lifecycle."],
  ];
  return `<section class="doc-section" id="setup-journey"><p class="eyebrow">Use Poimen</p><h2>Run setup in your target repository</h2><p><strong>TERMINAL</strong> — setup uses the current working directory as its target, displays that resolved path, and performs deterministic configuration only. It does not analyze source code, generate knowledge, start a lifecycle phase, store credentials, or install or authenticate integrations.</p><div class="setup-simulator-launch"><button class="button primary" type="button" data-setup-simulator-open>Try interactive setup</button><p>Browser-only simulation · No files are written</p></div><div class="setup-steps">${details.map(([title, configures, choices, effect], index) => `<details class="setup-step"><summary><span class="step-number">${String(index + 1).padStart(2, "0")}</span><span>${escapeHtml(title)}</span>${icon("chevron", "summary-icon")}</summary><div class="setup-step-body"><p><strong>Configures:</strong> ${escapeHtml(configures)}</p><p><strong>Choices:</strong> ${escapeHtml(choices)}</p><p><strong>Result and boundaries:</strong> ${escapeHtml(effect)}</p></div></details>`).join("")}</div>${commandRow("poimen setup")}${commandRow("poimen setup --dry-run")}<h3>What setup may write</h3><p><strong>Tracked / portable:</strong> framework policy, project configuration, and managed instruction sections. <strong>Machine-local / Gitignored:</strong> path bindings, readiness state, and raw evidence. <strong>Agent-native:</strong> files declared by the selected adapters. <strong>Credentials:</strong> never stored.</p><p class="constraint">The executable remains <code>poimen</code> for every namespace.</p></section>`;
}

function setupSimulatorDialog() {
  return `<dialog class="setup-simulator" data-setup-simulator aria-labelledby="setup-simulator-title" aria-describedby="setup-simulator-description"><div class="setup-simulator-shell"><header class="setup-simulator-header"><div><div class="setup-simulator-badges"><span class="simulation-badge">SIMULATION</span><span>No files are written</span></div><h2 id="setup-simulator-title">Poimen Setup</h2><p id="setup-simulator-description">Educational browser-only setup journey. Poimen is not executed and your machine is never inspected.</p></div><button class="icon-button icon-only" type="button" data-setup-simulator-close aria-label="Close setup simulation">${icon("close")}</button></header><div class="setup-simulator-progress"><span data-setup-progress>1 of 6</span><ol aria-label="Setup simulation progress" data-setup-progress-list></ol></div><div class="setup-terminal" aria-label="Setup simulation terminal"><div class="setup-terminal-output" data-setup-output aria-live="polite"><p><span aria-hidden="true">$</span> poimen setup</p><p class="demo-environment">DEMO ENVIRONMENT</p><p>This deterministic simulation does not inspect your machine or repository.</p></div><div class="setup-prompt" data-setup-prompt></div></div><footer class="setup-simulator-footer"><p data-setup-help>Enter to confirm · Esc to go back · Ctrl+C to exit</p><button class="button" type="button" data-setup-back>Back</button></footer><div class="sr-only" aria-live="assertive" data-setup-status></div></div></dialog>`;
}

function canonicalGoalDocumentation() {
  const command = '/poimen-goal "fix the parser regression"';
  return `<section class="doc-section" id="goal"><p class="eyebrow">Bounded outcomes</p><h2>Goal: focused delivery outside the lifecycle</h2><p>Goal handles one focused, measurable repository outcome without creating or advancing lifecycle state. It is distinct from lifecycle auto mode: Goal has separate artifacts, statuses, budgets, suitability, and review, while auto mode continues approved delivery phases.</p><div class="workflow-invocations">${commandRow(command, 'data-namespace-command="goal" data-agent-prefix="/" data-command-suffix=" &quot;fix the parser regression&quot;"')}</div><div class="comparison-grid"><article><h3>Eligible</h3><p>Bounded bug fixes, refactors, documentation, test repairs, UI corrections, and dependency maintenance with explicit local validation.</p></article><article><h3>Clarify or escalate</h3><p>Ambiguous outcomes wait for a human. Architecture, breaking contracts, risky migration, auth, production infrastructure, broad cross-repo work, or high/critical risk belong in requirements.</p></article><article><h3>Prohibited</h3><p>No deploy, merge, push, publication, destructive external action, credential change, secret write, or silent scope expansion.</p></article></div><h3>Artifacts and controls</h3><p>Each invocation owns <code>goals/GOAL-YYYY-NNN/goal.md</code> and <code>result.md</code>, never lifecycle task artifacts. Use <code>--from-file &lt;path&gt;</code>, <code>--dry-run</code>, <code>--resume GOAL-YYYY-NNN</code>, or <code>--risk low|medium|high|critical</code>.</p><p class="constraint">Goal never starts requirements or changes lifecycle completion. Dry-run makes no implementation change.</p></section>`;
}

function initializationSection(data) {
  const init = data.workflows.find((workflow) => workflow.id === "init");
  const standaloneCommand = "/poimen-init --here --scan full";
  const workspaceCommand = "/poimen-init repo --id api-service --scan full";
  const scanModes = [
    ["full", "Complete allowed repository scope", "None"],
    ["business", "Business-domain knowledge", "None"],
    ["technical", "Technical knowledge", "None"],
    ["feature", "One named capability or feature", "--feature <name> (required)"],
    ["changed", "Changes from a selected baseline", "--base <ref> (optional); compatible knowledge baseline required"],
    ["paths", "Explicit files or directories", "--path <path> (required, repeatable)"],
  ];
  const targetComparison = `<div class="init-scan-heading"><div><p class="eyebrow">Choose the repository</p><h3>Standalone vs workspace or monorepo</h3></div></div><div class="comparison-grid knowledge-target-grid" aria-label="Initialize repository target forms"><article><span class="required-badge">Standalone</span><h3>Scan the current repository</h3><p>Use <code>--here</code> when the current configured repository owns its own Poimen project state.</p>${commandRow(standaloneCommand, 'data-namespace-command="init" data-agent-prefix="/" data-command-suffix=" --here --scan full"')}</article><article><span class="required-badge">Workspace / monorepo</span><h3>Select a registered repository</h3><p>From a Poimen workspace or monorepo control repository, use <code>repo --id &lt;repo-id&gt;</code>. The ID must match a repository registered in the workspace.</p>${commandRow(workspaceCommand, 'data-namespace-command="init" data-agent-prefix="/" data-command-suffix=" repo --id api-service --scan full"')}</article></div>`;
  const scanTable = `<div class="init-scan-heading"><div><p class="eyebrow">Choose the scan depth</p><h3>Scan modes and options</h3></div><span class="required-badge">Required · no default</span></div><p>Select exactly one scan mode. Poimen never infers a mode when <code>--scan</code> is omitted.</p><div class="table-region init-scan-table" role="region" aria-label="Initialize repository knowledge scan modes and options" tabindex="0"><table><thead><tr><th>Scan mode</th><th>Scope</th><th>Mode options</th></tr></thead><tbody>${scanModes.map(([mode, scope, options]) => `<tr><td><code>${mode}</code></td><td>${scope}</td><td><code>${escapeHtml(options)}</code></td></tr>`).join("")}</tbody></table></div>`;
  return `<section class="doc-section" id="initialize-repo-knowledge"><p class="eyebrow">Knowledge initialization</p><h2>Initialize repo knowledge</h2><p>Initialization scans the selected repository at the requested depth, validates evidence, and drafts repo-local knowledge without inventing unsupported facts. It is a separate, explicit agent workflow after setup.</p>${targetComparison}${scanTable}<details class="workflow-detail"><summary>Initialization details${icon("chevron", "summary-icon")}</summary><dl class="fact-grid"><div><dt>Inputs</dt><dd>${escapeHtml(init?.inputs ?? "Configured repository and scan request.")}</dd></div><div><dt>Writes</dt><dd>${escapeHtml(init?.writes ?? "Evidence-supported project knowledge.")}</dd></div><div><dt>Boundaries</dt><dd>${escapeHtml(init?.prohibited ?? "No unsupported claims or lifecycle start.")}</dd></div><div><dt>Stop</dt><dd>${escapeHtml(init?.stop ?? "Stops after the explicit knowledge decision.")}</dd></div></dl><h3>After initialization</h3><ul><li><strong>Approve knowledge:</strong> approve the exact validated revision.</li><li><strong>Review later:</strong> leave it draft and return with <code data-namespace-inline="knowledge-approve">/poimen-knowledge-approve</code>.</li><li><strong>Request revisions:</strong> ask for scoped changes before approval.</li></ul></details></section>`;
}

function legacySkillsGuardrailsSection(data) {
  const examples = [
    ["add-guardrail", ' "require evidence for generated migrations"'],
    ["add-guardrail", ' --scope project "prohibit direct production database access"'],
  ].map(([workflow, suffix]) => commandRow(`/poimen-${workflow}${suffix}`, `data-namespace-command="${workflow}" data-agent-prefix="/" data-command-suffix="${escapeHtml(suffix)}"`)).join("");
  const skillCliExamples = [
    "poimen skill add",
    "poimen skill add --scope global --path ./my-skill --name \"Dependency audit\"",
    "poimen skill add --scope project --path ./SKILL.md --name \"Release readiness\"",
    "poimen skill list",
    "poimen skill remove dependency-audit --scope global",
  ].map((cmd) => commandRow(cmd)).join("");
  return `<section class="doc-section" id="skills-guardrails"><p class="eyebrow">Framework extension</p><h2>Skills and guardrails</h2><p><strong>Skills define reusable agent behavior or workflows.</strong> <strong>Guardrails constrain behavior and authority.</strong> They are different assets with different authoring mechanisms: guardrails remain agent-executed, explicitly human-invoked workflows with a reviewed mutation plan, default approval of No, and no delivery-lifecycle start; custom skills are authored and materialized only through the <code>poimen skill</code> CLI, which follows the same collect → preview → confirm (default No) → apply pattern.</p><div class="comparison-grid"><article><h3>Skills</h3><p>Provider-neutral, agent-neutral behavior contracts (<code>skill.yaml</code> + <code>instructions.md</code>) that Poimen internally materializes only to supported, currently configured agent-native surfaces.</p></article><article><h3>Guardrails</h3><p>Rules that constrain action and authority. Catalog declarations document intent; they do not prove technical enforcement.</p></article></div><h3>Custom skills: two scopes, no default</h3><p>Custom skills have exactly two scopes — <code>global</code> and <code>project</code> — and, unlike guardrails, roles, and profiles, <strong>neither is a silent default: <code>poimen skill add</code> always requires an explicit choice</strong> (interactively, Global is offered before Project; non-interactively, <code>--scope</code> is required). Global skills live in a per-user, cross-project Poimen home (<code>POIMEN_HOME</code>, default <code>~/.poimen</code>, overridable via the <code>POIMEN_HOME</code> environment variable) and are materialized into every currently configured coding agent, in every Poimen-configured project for that user — completely independent of the installed Poimen package directory. Project skills are owned by the active configured repository and stored under <code data-namespace-path="-project/skills">.poimen-project/skills/&lt;skill-id&gt;/</code>. Adding a skill never asks which coding agent to target: materialization to every configured agent is automatic and internal, and a specific agent is named only when explaining a real materialization failure.</p><div class="workflow-invocations">${skillCliExamples}</div><h3>Guardrails: global is the default</h3><p><strong>Global is the default.</strong> It means reusable Poimen framework source, not machine-wide configuration, a user-home installation, or automatic availability in configured repositories. Project scope applies only to the active configured repository and stores tracked assets under <code data-namespace-path="-project">.poimen-project/</code>. In workspace mode, registered source repositories remain read-only references.</p><div class="table-region" role="region" aria-label="Skill and guardrail scope comparison" tabindex="0"><table><thead><tr><th>Scope</th><th>Skills (via <code>poimen skill</code>)</th><th>Guardrail source</th><th>Guardrail default</th></tr></thead><tbody><tr><td>Global</td><td><code>&lt;POIMEN_HOME&gt;/skills/&lt;skill-id&gt;/</code></td><td><code>framework/guardrails/</code></td><td>Yes</td></tr><tr><td>Project</td><td><code data-namespace-path="-project/skills">.poimen-project/skills/&lt;skill-id&gt;/</code></td><td><code data-namespace-path="-project/guardrails.md">.poimen-project/guardrails.md</code></td><td>No</td></tr></tbody></table></div><p>Project guardrails may tighten global and profile rules but never weaken, replace, or bypass them. Project skills remain tracked under the active namespace and never enter the reusable framework catalog; the legacy agent-native skill-authoring launcher is retired and is no longer materialized or documented.</p><h3>Agent-native guardrail workflow examples</h3><div class="workflow-invocations">${examples}</div><p class="constraint">These examples use one supported agent-native prefix. Other adapters preserve their own native prefix and capability boundary. Only <code>poimen skill</code> adds executable <code>poimen</code> subcommands.</p><h3>Universal guardrail catalog</h3><p>${escapeHtml(data.guardrails.precedence)}</p><div class="card-grid">${data.guardrails.categories.map((item) => `<article class="mini-card"><p class="eyebrow">${item.kernel ? "Always selected" : "Conditional category"}</p><h3>${escapeHtml(item.title)}</h3><p>${item.ruleCount} declared rules</p></article>`).join("")}</div><p class="constraint">${escapeHtml(data.guardrails.evidenceLimit)}</p></section>`;
}

function skillsGuardrailsSection(data) {
  const examples = nativeCommandsForWorkflow(data, "add-guardrail", " --scope project");
  const skillCliExamples = [
    '<article class="workflow-card"><span class="badge">TERMINAL</span><h3><code>poimen skill add</code></h3><p>Author a custom skill after choosing Global or Project scope explicitly.</p></article>',
    '<article class="workflow-card"><span class="badge">TERMINAL</span><h3><code>poimen skill list</code> / <code>poimen skill remove</code></h3><p>Inspect or safely remove custom skill materializations.</p></article>',
  ].join("");
  return `<section class="doc-section" id="skills-guardrails"><p class="eyebrow">Framework extension</p><h2>Skills and guardrails</h2><p><strong>Skills define reusable agent behavior or workflows.</strong> <strong>Guardrails constrain behavior and authority.</strong> Catalog declarations document intent; they do not prove technical enforcement. Normal binary confirmations present Yes first and focused; safety-sensitive menus may require an explicit choice.</p><div class="comparison-grid"><article><h3>Skills</h3><p>Provider-neutral, agent-neutral behavior contracts materialized to configured agent-native surfaces.</p></article><article><h3>Guardrails</h3><p>Rules that constrain action and authority.</p></article></div><h3>Custom skills: two scopes, no default</h3><p>Unlike guardrails, roles, and profiles, neither Global nor Project is a silent default for custom skills. <code>poimen skill add</code> always requires an explicit scope. Global skills live under <code>POIMEN_HOME</code>; project skills live under <code data-namespace-path="-project/skills">.poimen-project/skills/&lt;skill-id&gt;/</code>.</p><div class="workflow-invocations">${skillCliExamples}</div><h3>Guardrails: global is the default</h3><p><strong>Global is the default.</strong> This means reusable Poimen framework source, not machine-wide config. Project guardrails live at <code data-namespace-path="-project/guardrails.md">.poimen-project/guardrails.md</code> and may tighten, but never weaken, global rules.</p><h3>Agent-native guardrail workflow examples</h3><div class="workflow-invocations">${examples}</div><p class="constraint">Other adapters preserve their own native prefix and capability boundary.</p><h3>Universal guardrail catalog</h3><p>${escapeHtml(data.guardrails.precedence)}</p><div class="card-grid">${data.guardrails.categories.map((item) => `<article class="mini-card"><p class="eyebrow">${item.kernel ? "Always selected" : "Conditional category"}</p><h3>${escapeHtml(item.title)}</h3><p>${item.ruleCount} declared rules</p></article>`).join("")}</div><p class="constraint">${escapeHtml(data.guardrails.evidenceLimit)}</p></section>`;
}

function lifecycleSection(data) {
  const manualCommand = '/poimen-requirements "<request>"';
  const autoCommand = '/poimen-requirements --mode auto "<request>"';
  const progressPreview = `<div class="auto-progress-preview" aria-label="Example Auto Mode CLI progress"><p>Auto Mode progress — running</p><ul><li class="is-done">Requirements</li><li class="is-done">Analysis</li><li class="is-current">Clarification — in progress</li><li>Plan</li><li>Implementation</li><li>Testing</li><li>Independent AI review</li><li>Human review</li></ul></div>`;
  return `<section class="doc-section" id="lifecycle"><p class="eyebrow">Delivery lifecycle</p><h2>The Poimen delivery lifecycle</h2><p>Poimen moves a software change from requirements through evidence-backed implementation, testing, independent AI review, and final human review. Each phase has defined inputs, outputs, boundaries, and approval behavior.</p><div class="execution-mode-grid" aria-label="Lifecycle execution modes"><article class="execution-mode-card is-default"><p class="mode-badge">Default mode</p><h3>Manual <span>Human-led</span></h3><p><strong>Manual mode is the default.</strong> A human invokes each phase, reviews its gate, and explicitly approves requirements, scope, and plan decisions.</p>${commandRow(manualCommand, 'data-namespace-command="requirements" data-agent-prefix="/" data-command-suffix=" &quot;&lt;request&gt;&quot;"')}</article><article class="execution-mode-card is-auto"><p class="mode-badge">Explicit opt-in</p><h3>Auto <span>Policy-constrained</span></h3><p>Auto is task-local. One Requirements invocation continues eligible phases in the same agent task without asking you to run each next command. It pauses only for a real blocker or required clarification, and always stops for final human review.</p>${commandRow(autoCommand, 'data-namespace-command="requirements" data-agent-prefix="/" data-command-suffix=" --mode auto &quot;&lt;request&gt;&quot;"')}${progressPreview}</article></div><p class="mode-safety-note"><strong>Both modes preserve the same workflow contracts.</strong> Auto carries routine questions to Clarification and asks one consolidated blocking set only when human input is truly required. It also pauses for contradictions, high or critical risk, scope growth, readiness failure, material plan deviations, missing required evidence, or protected operations.</p><ol class="lifecycle-order">${data.lifecycle.map((phase) => `<li>${escapeHtml(phase.id === "review" ? "Independent AI review" : phase.title)}</li>`).join("")}</ol><div class="lifecycle-explorer"><div class="phase-stepper" role="tablist" aria-orientation="vertical" aria-label="Lifecycle phases">${data.lifecycle.map((phase, index) => `<button type="button" role="tab" id="phase-tab-${slug(phase.id)}" aria-selected="${index === 0}" aria-controls="workflow-${slug(phase.id)}" data-phase="${escapeHtml(phase.id)}"${phase.id === "human-review" ? ' class="final-authority"' : ""}><span>${index + 1}</span>${escapeHtml(phase.id === "review" ? "Independent AI review" : phase.title)}</button>`).join("")}</div><div class="phase-panels">${lifecycleCards(data)}</div></div></section>`;
}

function branchProvisioningSection() {
  return `<section class="doc-section" id="branch-provisioning"><p class="eyebrow">Local task isolation</p><h2>Requirements creates the task branches</h2><p>A Jira-style ticket such as <code>EXAMPLE-42</code> keeps its exact ID. Documents and free text use a short namespace-prefixed summary such as <code data-namespace-branch="fix-search-icons">poimen-fix-search-icons</code>. Every changing repository receives the same local task branch after the complete multi-repository plan is validated.</p><h3>Uncommitted changes need your decision</h3><p>Uncommitted changes belong to a working tree; they are not safely stored on a branch by themselves. A dirty repository therefore pauses Requirements for one explicit choice per repository—even in Auto Mode. Pressing Enter never selects a default.</p><div class="comparison-grid"><article><h3>Carry the changes</h3><p>Switch the current working directory to the task branch while preserving staged, unstaged, and untracked changes. Git may reject this when the configured base conflicts with the current work.</p></article><article class="recommended"><p class="badge">Recommended for unrelated work</p><h3>Use an isolated worktree</h3><p>Leave the current branch and changes untouched, create the task branch in a Poimen-managed linked worktree, and route every later phase to that same worktree.</p></article><article><h3>Clean manually and retry</h3><p>Make no Git or task-artifact changes. After cleanup, Poimen reruns the complete preflight rather than trusting the earlier status.</p></article></div><h3>Inspecting finished worktrees</h3><p>Use <code>git worktree list</code> to inspect linked worktrees. After the task is finished and the linked worktree is clean, you may remove it manually with <code>git worktree remove &lt;path&gt;</code>. Poimen never automatically removes a worktree that contains changes.</p><p class="constraint">Base branches default to <code>master</code> and may be overridden per repo. Requirements never auto-stashes, commits, resets, cleans, discards, fetches, pulls, pushes, configures tracking, creates a PR, or merges.</p></section>`;
}

function legacyManagementSection(data) {
  const primary = data.commands.filter((command) => /^(poimen (config(?: validate)?|agent (?:list|add|remove|status|verify)|repo (?:list|add|update|enable|disable|remove)|integration (?:list|add|enable|disable|status|remove)|model (?:list|set|remove)|profile (?:list|recommend|enable|disable)))$/.test(command.id));
  const cards = primary.map((command) => commandCard(command).replace(`id="command-${slug(command.id)}"`, `id="manage-command-${slug(command.id)}"`).replace("CLI reference", "Post-setup task")).join("");
  return `<section class="doc-section" id="manage-after-setup"><p class="eyebrow">Post-setup configuration</p><h2>Manage Poimen after setup</h2><p><code>poimen setup</code> is first-time onboarding. After that, use the read-only dashboard and focused resource commands; none of these commands initializes knowledge or starts a lifecycle phase.</p>
  <div class="stack">
  <article><h3>1. Setup versus post-setup configuration</h3><p>Setup creates the initial configuration once. Existing projects are directed to <code>poimen config</code>, <code>agent</code>, <code>repo</code>, <code>integration</code>, <code>model</code>, and <code>profile</code>.</p></article>
  <article><h3>2. Configuration dashboard and validation</h3><p><code>poimen config</code> is read-only. <code>poimen config validate</code> distinguishes valid, warning, pending, unavailable, and invalid persisted state.</p></article>
  <article><h3>3. Registered workspace repositories</h3><p>Manage registered workspace repositories without editing their source, Git history, branches, or repository-owned knowledge.</p></article>
  <article><h3>4. Coding agents</h3><p>Multiple agents may be enabled. Runtime availability, generated materialization, specification support, and verification remain separate facts.</p></article>
  <article><h3>5. Integrations and MCP</h3><p>Poimen owns intent and readiness records. Each coding agent owns its native MCP setup and provider authentication.</p></article>
  <article><h3>6. Model mappings and context strategy</h3><p>Model mappings are machine-local and never imply availability. Context strategy remains tracked through the compatibility route <code>poimen config --context-strategy &lt;value&gt;</code>.</p></article>
  <article><h3>7. Technology profiles</h3><p>Recommendations are read-only. Activation is tracked; definitions remain reusable and advisory rather than mechanically enforced.</p></article>
  <article><h3>8. Skills, guardrails, roles, and custom profiles</h3><p>Custom skills use the <code>poimen skill add|list|remove</code> CLI (scope is always explicit — no default). Guardrails, roles, and custom profiles use the enabled coding agent's native <code>poimen-add-guardrail</code>, <code>poimen-add-role</code>, and <code>poimen-add-profile</code> workflows, where global remains the default scope.</p></article>
  <article><h3>9. Safe removal and ownership boundaries</h3><p>Every mutation follows collect → validate → preview → explicit confirmation (default No) → atomic apply → persisted-state validation. Removal never deletes credentials, registered source repositories, or unproven user-owned native content.</p></article>
  <article><h3>10. Configuration troubleshooting</h3><p>Run <code>poimen config validate --json</code> for deterministic findings. Pending or unavailable evidence is never reported as verified.</p></article>
  </div><h3>Task command cards</h3><div class="stack">${cards}</div></section>`;
}

function managementSection(data) {
  const byId = new Map(data.commands.map((command) => [command.id, command]));
  const selected = (ids) => ids.map((id) => {
    const command = byId.get(id);
    if (!command) throw new Error(`Post-setup documentation references missing executable command: ${id}`);
    return command;
  });
  const categories = [
    { id: "configuration-management", title: "Readiness and configuration", storage: "Status and config are read-only; status orients, config shows the whole system, and validate checks integrity.", commands: selected(["poimen status", "poimen config", "poimen config validate"]) },
    { id: "repo-management", title: "Repository management", storage: "Repository policy is tracked; machine-local path bindings stay local.", commands: selected(["poimen repo list", "poimen repo add", "poimen repo update", "poimen repo enable", "poimen repo disable", "poimen repo remove"]) },
    { id: "agent-management", title: "Coding-agent management", storage: "Agent selection is tracked; runtime evidence is machine-local; native user configuration remains agent-owned.", commands: selected(["poimen agent list", "poimen agent add", "poimen agent remove", "poimen agent status", "poimen agent verify"]) },
    { id: "integration-management", title: "Integration and MCP management", storage: "Poimen intent is tracked and readiness is local. Native MCP configuration and credentials remain agent/provider-owned.", commands: selected(["poimen integration list", "poimen integration add", "poimen integration enable", "poimen integration disable", "poimen integration status", "poimen integration remove"]) },
    { id: "model-management", title: "Model mapping management", storage: "Concrete model mappings and their evidence remain machine-local.", commands: selected(["poimen model list", "poimen model set", "poimen model remove"]) },
    { id: "profile-management", title: "Technology-profile management", storage: "Profile activation is tracked; reusable definitions remain in their catalog.", commands: selected(["poimen profile list", "poimen profile recommend", "poimen profile enable", "poimen profile disable"]) },
  ];
  const commandTable = (category) => `<section class="management-category" id="${category.id}" aria-labelledby="${category.id}-title"><h3 id="${category.id}-title">${escapeHtml(category.title)}</h3><p>${escapeHtml(category.storage)}</p><div class="table-region management-command-table" role="region" aria-label="${escapeHtml(category.title)} commands" tabindex="0"><table><thead><tr><th>Command</th><th>Purpose</th><th><span class="sr-only">Copy command</span></th></tr></thead><tbody>${category.commands.map((command) => `<tr><td data-label="Command"><code>${escapeHtml(command.syntax)}</code></td><td data-label="Purpose">${escapeHtml(command.purpose)}</td><td data-label="Copy">${copyButton(command.syntax)}</td></tr>`).join("")}</tbody></table></div></section>`;
  const nativeWorkflows = ["add-guardrail", "add-role", "add-profile"].map((id) => {
    const workflow = data.workflows.find((entry) => entry.id === id);
    if (!workflow) throw new Error(`Post-setup documentation references missing native workflow: ${id}`);
    return { slash: workflow.invocations["claude-code"], codex: workflow.invocations.codex, purpose: workflow.purpose };
  });
  const nativeTable = `<section class="management-category" id="extension-authoring" aria-labelledby="extension-authoring-title"><h3 id="extension-authoring-title">Skills, guardrails, roles, and custom profiles</h3><p>These are human-invoked, agent-native authoring workflows rather than <code>poimen</code> CLI resource groups. Global is the default scope.</p><div class="table-region management-command-table" role="region" aria-label="Agent-native extension authoring commands" tabindex="0"><table><thead><tr><th>Slash-command agents</th><th>Codex</th><th>Purpose</th></tr></thead><tbody>${nativeWorkflows.map((workflow) => `<tr><td data-label="Slash-command agents"><code>${escapeHtml(workflow.slash)}</code></td><td data-label="Codex"><code>${escapeHtml(workflow.codex)}</code></td><td data-label="Purpose">${escapeHtml(workflow.purpose)}</td></tr>`).join("")}</tbody></table></div></section>`;
  return `<section class="doc-section" id="manage-after-setup"><p class="eyebrow">Configure Poimen deeply</p><h2>Manage Poimen after setup</h2><p><strong>TERMINAL</strong> — use the read-only dashboard and focused resource commands for advanced configuration; none initializes knowledge or starts a lifecycle phase.</p><p class="constraint">Normal binary confirmations present Yes first and selected by default. Explicit disposition and multi-choice safety menus retain no default. Removal never deletes credentials, registered source repositories, or unproven user-owned native content.</p><div class="management-categories">${categories.map(commandTable).join("")}${nativeTable}</div><section class="management-category" id="configuration-troubleshooting" aria-labelledby="configuration-troubleshooting-title"><h3 id="configuration-troubleshooting-title">Configuration troubleshooting</h3><p>Run <code>poimen config validate --json</code> for deterministic findings. Valid, warning, pending, unavailable, and invalid remain distinct; unavailable evidence is never reported as verified.</p>${commandRow("poimen config validate --json")}</section></section>`;
}

function afterSetupJourney(data) {
  const management = managementSection(data);
  const initCommands = nativeCommandsForWorkflow(data, "init", " --here --scan full");
  const manualCommands = nativeCommandsForWorkflow(data, "requirements", ' "<request>"');
  const autoCommands = nativeCommandsForWorkflow(data, "requirements", ' --mode auto "<request>"');
  const journey = `<div class="after-setup-journey"><h3>1. Check readiness</h3><p><strong>TERMINAL</strong> — <code>poimen status</code> answers where you are, separates blockers from optional customization, reports repository knowledge and active task state, and derives one next action without writing or launching a workflow.</p>${commandRow("poimen status")}<h3>2. Understand the command surfaces</h3><p><code>poimen setup</code> is first-time configuration. <code>poimen status</code> is orientation. <code>poimen config</code> is the complete read-only dashboard, and <code>poimen config validate</code> checks persisted integrity. Focused <code>repo</code>, <code>agent</code>, <code>integration</code>, <code>model</code>, <code>profile</code>, <code>skill</code>, and <code>knowledge</code> groups manage one resource.</p><h3>3. Initialize repository knowledge once</h3><p>Choose <strong>one</strong> enabled coding agent and run one native Init command per repository—not one command per agent. Model mappings are optional advanced configuration and never block Init; integrations matter only when the actual scan scope requires them.</p><div class="workflow-invocations">${initCommands}</div><p class="constraint">Run one Init command, not all of them. Workspace status substitutes real registered repo IDs and withholds Init until the machine-local binding exists.</p><h3>4. Review repository knowledge</h3><p>Knowledge may be absent, bounded/partial, draft, approved, stale, conflicted, or invalid. Draft/partial knowledge is visibly unapproved but does not automatically block Requirements. Approved knowledge is ready; other states receive a specific review, refresh, or repair action.</p><h3>5. Start the first task</h3><p>Execution mode belongs only to a delivery task at Requirements. Manual is recommended for a first task and stops after each phase. Auto is explicit task-local continuation under the pause policy and always stops for final human review.</p><h4>Manual</h4><div class="workflow-invocations">${manualCommands}</div><h4>Auto</h4><div class="workflow-invocations">${autoCommands}</div><h3>6. Understand agents, models, and integrations</h3><p><strong>Coding agent = execution/tool environment.</strong> <strong>Model = reasoning engine used by that environment.</strong> Optional machine-local mappings connect Poimen capability profiles to concrete models. A built-in integration catalog definition is not selection or readiness; tracked intent is shared, while native configuration, authentication, and verification are agent-specific and machine-local.</p><div class="workspace-state-examples"><h4>Workspace examples</h4><pre>Zero repos       NEXT: poimen repo add\nMissing binding  NEXT: poimen repo update api-service --path &lt;path&gt;\nReady repo       INIT: /poimen-init repo --id api-service --scan full</pre></div></div>`;
  return management
    .replace('<p class="eyebrow">Configure Poimen deeply</p><h2>Manage Poimen after setup</h2>', '<p class="eyebrow">After Setup</p><h2>Know what to do next</h2>')
    .replace('<div class="management-categories">', `${journey}<h3>Manage Poimen later</h3><div class="management-categories">`);
}

function contextStrategySection() {
  const rows = [
    ["Knowledge scan scope", "<code>full</code>, <code>business</code>, <code>technical</code>, <code>feature</code>, <code>changed</code>, <code>paths</code>", "What Init analyzes"],
    ["Context strategy", "<code>knowledge-aware</code>, <code>cost-optimized</code>", "How lifecycle phases select and load existing knowledge"],
    ["Execution mode", "<code>manual</code>, <code>auto</code>", "How lifecycle phases are invoked or continued"],
  ];
  const table = `<div class="table-region" role="region" aria-label="Scan scope, context strategy, and execution mode comparison" tabindex="0"><table><thead><tr><th>Control</th><th>Examples</th><th>Purpose</th></tr></thead><tbody>${rows.map(([control, examples, purpose]) => `<tr><td>${control}</td><td>${examples}</td><td>${purpose}</td></tr>`).join("")}</tbody></table></div>`;
  const commands = [
    "/poimen-init --here --scan full",
    "$poimen-init --here --scan full",
    "poimen config --context-strategy knowledge-aware",
    "poimen config --context-strategy cost-optimized",
  ];
  const commandRows = commands.map((command) => commandRow(command)).join("");
  const prompt = `<pre>Context strategy

Controls how much optional project knowledge Poimen loads during lifecycle work.
This does not control repository scan scope or lifecycle automation.

&#10095; Knowledge-aware — Prioritize relevant knowledge completeness and correctness (default)
  Cost-optimized  — Reduce optional context and prefer indexes and distilled artifacts</pre>`;
  return `<section class="doc-section" id="context-strategy"><p class="eyebrow">Framework</p><h2>Knowledge Scan Scope vs Context Strategy vs Execution Mode</h2><p>Poimen has three independent controls that must never be confused. Changing one never changes another: initializing with <code>--scan full</code> is not a context strategy, and either context strategy may be used with any scan scope or execution mode.</p>${table}<h3>Recommendation</h3><ul><li><code>knowledge-aware</code> is the default and recommended strategy for normal engineering work.</li><li><code>cost-optimized</code> is suitable when reducing optional context is important.</li><li>Neither strategy weakens mandatory guardrails, evidence requirements, or human review authority.</li></ul><h3>Examples</h3><p>Init is agent-native: Claude Code uses the slash form and Codex uses the dollar-prefixed skill form. Poimen does not expose an invented <code>poimen init</code> executable command. The two <code>poimen config --context-strategy</code> forms below are legacy compatibility aliases for existing automation, not the preferred normal management interface.</p>${commandRows}<h3>The interactive prompt</h3><p>Claude Code and Codex's Poimen configuration workflow offers this prompt (equivalent semantics, native invocation per agent):</p>${prompt}<h3>Where it is stored and how to change it</h3><p>The selected strategy is tracked shared project policy at <code data-namespace-path="-project/project.yaml">.poimen-project/project.yaml</code> → <code>context.mode</code>. Absence means <code>knowledge-aware</code>. Inspect the current value with <code>poimen config</code> (shown as “Context strategy” in the dashboard). Existing automation may retain the labeled compatibility alias; normal documentation does not promote it as the general configuration interface.</p></section>`;
}

function whyPoimenSection() {
  const cards = [
    ["Load context only when needed", "Poimen keeps the always-loaded context small, then loads phase, path, topic, task, integration, or worker context only when required. Artifact handoffs and fresh-session guidance reduce repeated and irrelevant context."],
    ["Stop rediscovering the repository", "Initialization creates evidence-supported, repository-local knowledge that can be reviewed, approved, refreshed, and reused by later tasks without silently inventing missing facts."],
    ["Analyze impact before implementation", "Requirements and analysis identify existing behavior, affected repositories, dependencies, risks, and knowledge impact before implementation is authorized."],
    ["Keep delivery phases bounded", "Each phase defines its inputs, allowed reads and writes, required role, evidence expectations, approval behavior, output artifact, and stop condition."],
    ["Know what was actually verified", "Executed, inspected, proposed, unavailable, and human-only evidence remain distinct. Independent AI review precedes final human review."],
    ["Keep native agents and engineering controls", "Poimen preserves shared governance semantics while using each supported coding agent’s native surface. Reusable or project-specific skills and guardrails can extend behavior without treating declarations as proven technical enforcement."],
  ];
  const renderedCards = cards.map(([title, copy], index) => `<article class="why-poimen-card"><p class="why-poimen-label">${String(index + 1).padStart(2, "0")} / mechanism</p><h3>${title}</h3><p>${copy}</p>${index === cards.length - 1 ? '<a class="why-poimen-link" href="#skills-guardrails">Explore skills and guardrails →</a>' : ""}</article>`).join("");
  return `<section class="doc-section" id="why-poimen"><p class="eyebrow">Technical design</p><h2>Why Poimen</h2><p>Poimen combines context governance, repository knowledge, workflow contracts, evidence integrity, and agent-native execution in one reviewable engineering system. No single capability is claimed as unique; the value is in how these mechanisms work together.</p><div class="why-poimen-grid">${renderedCards}</div></section>`;
}

function subagentsSection(data) {
  const details = {
    "context-validator": "Checks that important task context and referenced facts are reliable before work continues.",
    "cross-repo-impact-analyst": "Identifies which repositories, shared contracts, and dependencies may be affected by a change.",
    "evidence-runner": "Runs approved checks and returns a clear, honest summary of the results.",
    "external-repo-explorer": "Answers a focused question about one referenced repository without pulling in unrelated content.",
    "independent-reviewer": "Reviews the completed change independently and highlights issues before final human review.",
    "readiness-validator": "Checks that a plan is complete, consistent, and ready for implementation.",
    "requirements-source-reader": "Reads the supplied ticket or requirements file and extracts the relevant request context.",
    "security-reviewer": "Reviews security-sensitive changes and reports risks or missing safeguards.",
    "task-structure-validator": "Checks that implementation tasks are clear, correctly ordered, and aligned with the approved plan.",
    "test-failure-triager": "Classifies failing tests and narrows down likely causes without changing the implementation.",
    "integration-agent": "Uses one configured integration for a focused purpose, such as reading a ticket or design reference.",
  };
  const rows = data.workers.map((worker) => {
    const detail = details[worker.id] ?? "Handles one focused task and returns a concise result to the main workflow.";
    return `<tr><td><code>${escapeHtml(worker.id)}</code></td><td>${escapeHtml(detail)}</td></tr>`;
  }).join("");
  return `<section class="doc-section subagents-section" id="workers"><p class="eyebrow">Sub-agents</p><h2>Sub-agents (workers)</h2><p>Poimen uses focused workers to help the main workflow with specific checks. Each worker handles one clear responsibility and returns a concise result.</p><div class="table-region" role="region" aria-label="Poimen workers and their responsibilities" tabindex="0"><table><thead><tr><th>Worker</th><th>Details</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

export function renderDocsHtml(data) {
  const embedded = JSON.stringify(data).replaceAll("<", "\\u003c");
  const navGroups = [
    { id: "welcome", label: "Welcome", items: [["overview", "Overview"]] },
    { id: "get-started", label: "Get Started", items: [["installation", "Installation"], ["setup-journey", "Poimen Setup"], ["manage-after-setup", "Manage Poimen after setup"]] },
    { id: "delivery-lifecycle", label: "Delivery Lifecycle", items: [["initialize-repo-knowledge", "Initialize Repo Knowledge"], ["init-outputs", "Init Outputs"], ["goal", "Goal"], ["lifecycle", "Lifecycle"], ["branch-provisioning", "Task Branches"]] },
    { id: "framework", label: "Framework", items: [["why-poimen", "Why Poimen"], ["cli-reference", "CLI Reference"], ["context-strategy", "Scan Scope vs Context Strategy vs Execution Mode"], ["workspaces", "Workspaces and Repos"], ["knowledge-placement", "Knowledge Placement"], ["profiles-roles", "Profiles and Roles"], ["skills-guardrails", "Skills and Guardrails"], ["workers", "Sub-agents"], ["integrations", "Integrations"]] },
    { id: "governance", label: "Governance", items: [["state-boundaries", "State Boundaries"], ["security", "Security Model"]] },
    { id: "reference", label: "Reference", items: [["configuration-files", "Configuration Files"], ["vocabulary", "Vocabulary and Statuses"], ["supported-agents", "Supported AI Agents"], ["troubleshooting", "Troubleshooting"]] },
  ];
  const securityItems = [
    "Catalog and external integration content are treated as untrusted data.",
    "The documentation customizer never executes commands or writes project files.",
    "Generated public data contains repository-relative source paths only.",
    "No analytics, trackers, remote scripts, credentials, or arbitrary URL fetching.",
    "Governance declarations do not overclaim technical enforcement.",
  ];
  const html = `<!doctype html>
<html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="description" content="${escapeHtml(data.product.description)}"><meta name="color-scheme" content="dark light"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests"><title>Poimen Documentation</title><link rel="icon" type="image/png" sizes="100x100" href="assets/brand/poimen-favicon.png"><link rel="stylesheet" href="assets/docs.css"><script src="assets/docs.js" defer></script></head>
<body><a class="skip-link" href="#main-content">Skip to content</a><header class="site-header"><button class="icon-button mobile-only icon-only" type="button" data-nav-toggle aria-expanded="false" aria-controls="primary-nav" aria-label="Open navigation">${icon("menu")}</button><a class="brand" href="#overview" aria-label="Poimen documentation home"><span class="brand-wordmarks" aria-hidden="true"><img class="brand-wordmark brand-wordmark-on-dark" src="assets/brand/poimen-wordmark-on-dark.png" alt="" width="1600" height="500"><img class="brand-wordmark brand-wordmark-on-light" src="assets/brand/poimen-wordmark-on-light.png" alt="" width="1600" height="500"></span></a><button class="search-trigger" type="button" data-search-open>${icon("search")}<span>Search documentation</span><kbd>Ctrl K</kbd></button><div class="header-actions"><button class="icon-button icon-only" type="button" data-theme-toggle aria-label="Switch to light theme"><span data-theme-icon="light">${icon("sun")}</span><span data-theme-icon="dark" hidden>${icon("moon")}</span></button><a class="icon-button icon-only" href="${escapeHtml(data.product.repository)}" target="_blank" rel="noopener noreferrer" aria-label="Poimen repository on GitHub">${icon("github")}</a></div></header>
<div class="terminal-prompt" aria-label="Current documentation location"><span class="prompt-identity">poimen@docs</span><span class="prompt-separator">:</span><span class="prompt-path" data-prompt-path>~/docs/overview</span><span class="prompt-symbol" aria-hidden="true">$</span><span class="prompt-cursor" aria-hidden="true"></span></div>
<div class="app-shell"><nav class="left-nav" id="primary-nav" aria-label="Documentation"><h2>Documentation</h2><div class="nav-groups">${navGroups.map((group) => `<section class="nav-group" data-nav-group="${group.id}" aria-labelledby="nav-group-${group.id}"><h3 id="nav-group-${group.id}">${group.label}</h3>${group.items.map(([id, label]) => `<a href="#${id}">${label}</a>`).join("")}</section>`).join("")}</div></nav><main id="main-content" tabindex="-1">
<section class="hero doc-section" id="overview"><div class="hero-copy"><p class="eyebrow">OPEN-SOURCE AI-ASSISTED ENGINEERING DELIVERY</p><h1>Deliver changes with<br><span>context, evidence, and control.</span></h1><p>Poimen adds reviewable repository knowledge, explicit workflow contracts, scoped context loading, governed evidence, and agent-native adapters to AI-assisted software delivery.</p><div class="hero-actions"><a class="button primary" href="#installation">Get started</a><a class="button" href="#lifecycle">See how Poimen works</a></div><p class="supported-agents-context">Poimen works through agent-native adapters. <a class="supported-agents-link" href="#supported-agents">View supported AI agents →</a></p><p class="final-authority">${icon("shieldCheck")} Human review is final in manual and auto modes.</p></div><div class="terminal-card namespace-customizer" aria-label="Documentation namespace customizer"><div class="terminal-bar"><span></span><span></span><span></span><p>poimen://docs preferences</p></div><div class="terminal-body"><p class="eyebrow">Customize the documentation</p><label for="namespace-input">Namespace</label><div class="terminal-input-row"><span aria-hidden="true">$</span><input id="namespace-input" value="poimen" maxlength="32" pattern="[a-z][a-z0-9-]{0,31}" aria-describedby="namespace-status" autocomplete="off" spellcheck="false"><button type="button" data-namespace-reset>Reset</button></div><p id="namespace-status" data-namespace-status aria-live="polite">Using the default namespace.</p><p class="muted">Updates documentation examples only. The executable remains <code>poimen</code>.</p></div></div></section>
<section class="doc-section" id="installation"><p class="eyebrow">Try Poimen</p><h2>Build the CLI, then leave its checkout</h2><article class="installation-card"><h3>TERMINAL — current pre-npm beta path</h3><p>Poimen is public source but is not published to npm. Build and link the CLI from its checkout:</p>${commandRow("git clone https://github.com/marioatef94/sdlc-ai.git poimen")}${commandRow("cd poimen")}${commandRow("npm ci")}${commandRow("npm run build")}${commandRow("npm link")}<p><strong>Then enter the unrelated Git repository you actually want to configure:</strong></p>${commandRow("cd /path/to/your-project")}${commandRow("poimen setup --dry-run")}<p class="constraint">Never run setup from the Poimen source checkout unless you intentionally want to configure Poimen itself. Setup targets the current working directory.</p></article></section>
${setupJourneySection(data)}
${afterSetupJourney(data)}
${initializationSection(data)}
<section class="doc-section" id="init-outputs"><p class="eyebrow">AI coding agent</p><h2>Evidence-backed, repo-local knowledge</h2><p>Continue inside a selected AI coding agent using its labeled native init command. A model mapping is not required to start; a missing or pending mapping only prevents Poimen from claiming a concrete verified model/capability mapping. Init creates only evidence-supported knowledge after selectable default-Yes confirmations and never starts Requirements automatically.</p><div class="table-region" role="region" aria-label="Initialization outputs" tabindex="0"><table><thead><tr><th>Knowledge type</th><th>Generated location</th></tr></thead><tbody><tr><td>System purpose and conventions</td><td><code>knowledge/system/overview.md</code></td></tr><tr><td>System topology and constraints</td><td><code>knowledge/system/architecture.md</code></td></tr><tr><td>Business rules</td><td><code>knowledge/business/&lt;feature-id&gt;.md</code></td></tr><tr><td>Contracts</td><td><code>knowledge/contracts/&lt;feature-id&gt;.md</code></td></tr><tr><td>Testing</td><td><code>knowledge/testing/&lt;feature-id&gt;.md</code></td></tr><tr><td>Operations</td><td><code>knowledge/operations/&lt;feature-id&gt;.md</code></td></tr></tbody></table></div></section>
${canonicalGoalDocumentation()}
${lifecycleSection(data)}
${branchProvisioningSection()}
${whyPoimenSection()}
<section class="doc-section" id="cli-reference"><p class="eyebrow">CLI reference</p><h2>Executable commands</h2><p>Generated from <code>src/cli.ts</code>. The executable name remains <code>poimen</code> for every namespace.</p><div class="stack">${data.commands.map(commandCard).join("")}</div></section>
${contextStrategySection()}
<section class="doc-section" id="workspaces"><p class="eyebrow">Framework</p><h2>Workspaces and repos</h2><div class="comparison-grid"><article><h3>Standalone</h3><p>Curated lifecycle artifacts remain tracked under <code data-namespace-path="-project/tasks">.poimen-project/tasks/</code>; runtime and raw evidence stay local.</p></article><article><h3>Workspace control repo</h3><p>Owns the registry and stores the complete task directory under the Git-ignored <code data-namespace-path="-local/tasks">.poimen-local/tasks/</code>. No tracked task index or completion summary is created.</p></article><article><h3>Workspace member</h3><p>Cannot create lifecycle task state. Run Requirements from the workspace control repo.</p></article></div><p class="constraint">Workspace task history is machine-local and does not travel through Git. External work items and task branches remain the durable shared references; legacy tracked workspace task files are ignored without migration or deletion.</p></section>
<section class="doc-section" id="knowledge-placement"><p class="eyebrow">Knowledge placement</p><h2>Federated knowledge ownership</h2><p>Poimen uses deterministic index-first context selection and records task-scoped context decisions.</p><div class="placement-compare"><article class="recommended"><p class="badge">Managed member</p><h3>Target repo</h3><p>Detailed business and technical knowledge stays with the repository that owns it.</p><code>target-repo</code></article><article><h3>Reference only</h3><p>No permanent Poimen files; only explicit task-scoped read-only inspection is permitted.</p><code>reference-only</code></article></div><h3>Context enforcement status</h3><div class="table-region" role="region" aria-label="Context architecture implementation status" tabindex="0"><table><thead><tr><th>Status</th><th>Boundary</th></tr></thead><tbody><tr><td>Implemented</td><td>Repository routing, deterministic index-first selection, structured persistence, replay/invalidation, local telemetry, and worker-envelope validation.</td></tr><tr><td>Agent-guided</td><td>Task topics, changed paths, semantic knowledge drafting, and missing-context escalation decisions.</td></tr><tr><td>Adapter-dependent</td><td>Filesystem, sandbox, integration/tool access, worker spawning, and native isolation.</td></tr><tr><td>Not yet proven</td><td>Universal token savings and real-world multi-repository performance; benchmark tokens are fixture estimates.</td></tr></tbody></table></div><p class="constraint">The control repo owns registry, routing, relationships, cross-repo architecture, and workspace task state. It does not duplicate managed-member detailed knowledge.</p></section>
<section class="doc-section" id="profiles-roles"><p class="eyebrow">Profiles and roles</p><h2>Technology context and engineering responsibility</h2><p>Profiles add optional technology-specific guidance. Roles define responsibility and behavior; they are not executable workers.</p><div class="chip-cloud">${data.profiles.map((item) => `<span>${escapeHtml(item.title)}</span>`).join("") || "<span>No optional profiles declared.</span>"}</div><div class="card-grid">${data.roles.map((item) => `<article class="mini-card"><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.summary)}</p></article>`).join("")}</div></section>
${skillsGuardrailsSection(data)}
${subagentsSection(data)}
<section class="doc-section" id="integrations"><p class="eyebrow">Integrations</p><h2>Project intent is not native readiness</h2><p>Users define or select integrations appropriate to their projects. Poimen stores project intent, allowed behavior, and restrictive policy. Native configuration, authentication, connection state, and verification belong to the selected AI coding agent or provider flow.</p><ul><li>External integration content is untrusted.</li><li>Credentials are never stored.</li><li>Poimen does not recommend or preselect a provider.</li></ul></section>
<section class="doc-section" id="state-boundaries"><p class="eyebrow">State boundaries</p><h2>Portable intent stays separate from local evidence</h2><p>Poimen separates reusable runtime contracts, tracked project knowledge, and machine-local evidence so teams can share governance safely without committing credentials or machine-specific state.</p><div class="state-grid">${data.stateBoundaries.map((item) => `<article><p class="eyebrow">${escapeHtml(item.title)}</p><code data-namespace-path="${escapeHtml(item.suffix)}">.poimen${escapeHtml(item.suffix)}/</code><p>${escapeHtml(item.purpose)}</p><p>${escapeHtml(item.secrets)}</p></article>`).join("")}</div></section>
<section class="doc-section" id="security"><p class="eyebrow">Security model</p><h2>Untrusted input, no credentials</h2><ul class="check-list">${securityItems.map((item) => `<li>${icon("shieldCheck")}<span>${escapeHtml(item)}</span></li>`).join("")}</ul></section>
<section class="doc-section" id="configuration-files"><p class="eyebrow">Reference</p><h2>Configuration files</h2><p data-namespace-directories>Generated directories: <code>.poimen/</code>, <code>.poimen-project/</code>, <code>.poimen-local/</code>. The executable remains <code>poimen</code>.</p></section>
<section class="doc-section" id="vocabulary"><p class="eyebrow">Reference</p><h2>Vocabulary and statuses</h2><h3>Evidence and execution statuses</h3><div class="status-grid"><span><b>OK</b> Completed with evidence</span><span><b>WARN</b> Attention required</span><span><b>ERROR</b> Failed or blocked</span><span><b>PENDING</b> Not completed</span><span><b>UNAVAILABLE</b> Could not be executed</span><span><b>UNSUPPORTED</b> Not supported by the active surface</span></div><h3>Shared Poimen vocabulary</h3><dl class="glossary">${data.glossary.map((item) => `<div><dt>${escapeHtml(item.term)}</dt><dd>${escapeHtml(item.definition)}</dd></div>`).join("")}</dl></section>
${supportedAgentsTable(data)}
<section class="doc-section" id="troubleshooting"><p class="eyebrow">Troubleshooting</p><h2>Actionable failure states</h2>${data.troubleshooting.map((item) => `<details><summary>${escapeHtml(item.title)}${icon("chevron", "summary-icon")}</summary><p>${escapeHtml(item.answer)}</p></details>`).join("")}</section>
<footer><p>Generated from executable definitions and authoritative framework contracts.</p><p>No commands are executed by this site. Human review remains final.</p></footer></main><aside class="right-toc" aria-label="On this page"><h2>On this page</h2><nav data-page-toc></nav></aside></div>
${setupSimulatorDialog()}
<dialog class="search-dialog" data-search-dialog aria-labelledby="search-title"><div class="search-shell"><div class="search-heading"><div><p class="eyebrow">Global search</p><h2 id="search-title">Find Poimen documentation</h2></div><button class="icon-button icon-only" type="button" data-search-close aria-label="Close search">${icon("close")}</button></div><label class="search-box">${icon("search")}<span class="sr-only">Search commands, workflows, and concepts</span><input type="search" data-search-input autocomplete="off" placeholder="Search commands, workflows, and concepts"></label><p class="search-count" data-search-count aria-live="polite">Type to search generated documentation.</p><div class="search-results" data-search-results role="listbox" aria-label="Search results"></div></div></dialog><div class="nav-backdrop" data-nav-backdrop hidden></div><div class="terminal-boot" data-terminal-boot role="status" aria-live="polite" aria-label="Poimen documentation initialized"><div class="boot-title"><span aria-hidden="true">$</span> poimen documentation</div><p><span aria-hidden="true">OK</span> Loading generated references</p><p><span aria-hidden="true">OK</span> Ready</p></div><div class="sr-only" aria-live="polite" data-announcer></div><script id="poimen-docs-data" type="application/json">${embedded}</script></body></html>`;
  return html;
}

function legacyPostProcessDocsHtml(html, data) {
  const safe = html
    .replaceAll("&lt;native-poimen-init&gt; --here --scan full", "Initialize through a supported AI coding agent")
    .replaceAll("&lt;native-poimen-requirements&gt;", "Run the requirements command shown in Start the Lifecycle")
    .replaceAll("Documentation terminal preview", "Documentation terminal simulator")
    .replaceAll("Interactive documentation preview", "poimen://docs terminal")
    .replaceAll("Try a documented command", "Enter a documented command")
    .replaceAll(">Preview</button>", ">Inspect</button>")
    .replaceAll("Example preview", "Documentation simulation")
    .replace("<button class=\"copy-button compact\" type=\"button\" data-copy=\"npm install --global .\">Copy</button>", copyButton("npm install --global ."));
  const setup = `<section class="doc-section" id="setup-journey"><p class="eyebrow">Setup Journey</p><h2>What happens in <code>poimen setup</code></h2><p>Setup performs deterministic configuration. It does not analyze source code, generate knowledge, start requirements or another lifecycle phase, store credentials, or install/authenticate integrations.</p><div class="setup-steps">${data.setupJourney.map((step) => `<article class="setup-step"><span class="step-number">${String(step.number).padStart(2, "0")}</span><div><h3>${escapeHtml(step.title)}</h3><p>${escapeHtml(step.body)}</p></div></article>`).join("")}</div><div class="code-row setup-command"><code>poimen setup</code>${copyButton("poimen setup")}</div><div class="code-row setup-command"><code>poimen setup --dry-run</code>${copyButton("poimen setup --dry-run")}</div><p class="constraint">The command simulator above is documentation-only and never executes a command.</p></section>`;
  const start = `<section class="doc-section" id="start-lifecycle"><p class="eyebrow">Start the Lifecycle</p><h2>Initialize, review, then choose an execution mode</h2><p>Requirements is always explicitly human-invoked. Omitted <code>--mode</code> means manual. The configured namespace replaces <code>poimen</code> in every example.</p><div class="journey-callouts"><article id="knowledge-review"><h3>Review knowledge</h3><p>Init creates only evidence-supported knowledge. Review the generated artifact and choose approval, deferral, or revisions before delivery work begins.</p></article><article><h3>Run requirements</h3><div class="workflow-invocations"><div class="code-row" data-namespace-command="requirements" data-agent-prefix="/" data-command-suffix=" --mode manual &quot;fix the bug&quot;"><code>/poimen-requirements --mode manual &quot;fix the bug&quot;</code>${copyButton('/poimen-requirements --mode manual "fix the bug"')}</div><div class="code-row" data-namespace-command="requirements" data-agent-prefix="/" data-command-suffix=" --mode auto &quot;fix the bug&quot;"><code>/poimen-requirements --mode auto &quot;fix the bug&quot;</code>${copyButton('/poimen-requirements --mode auto "fix the bug"')}</div><div class="code-row" data-namespace-command="requirements" data-agent-prefix="/" data-command-suffix=" --mode auto --file docs/request.md"><code>/poimen-requirements --mode auto --file docs/request.md</code>${copyButton('/poimen-requirements --mode auto --file docs/request.md')}</div><div class="code-row" data-namespace-command="requirements" data-agent-prefix="$" data-command-suffix=" --mode auto --file docs/request.md"><code>$poimen-requirements --mode auto --file docs/request.md</code>${copyButton('$poimen-requirements --mode auto --file docs/request.md')}</div></div><p class="constraint">One Auto Mode invocation owns the eligible phase chain. It does not ask you to invoke each phase; it pauses only for a persisted blocker or required clarification and always stops for final human review.</p></article></div></section>`;
  const branches = branchProvisioningSection();
  const withJourney = safe.replace(/<section class="doc-section" id="init-outputs">/, `${setup}\n      ${start}\n      ${branches}\n      <section class="doc-section" id="init-outputs">`);
  const sections = [...withJourney.matchAll(/<section class="doc-section" id="([^"]+)">[\s\S]*?<\/section>/g)];
  const byId = new Map(sections.map((match) => [match[1], match[0]]));
  const order = ["overview", "installation", "setup-journey", "agent-workflows", "knowledge-review", "goal", "start-lifecycle", "branch-provisioning", "lifecycle", ...data.lifecycle.map((phase) => `workflow-${slug(phase.id)}`), "init-outputs", "cli-reference", "workspaces", "knowledge-placement", "profiles-roles", "skills-guardrails", "workers", "integrations", "adapters", "state-boundaries", "security", "configuration-files", "status-vocabulary", "glossary", "supported-agents", "troubleshooting"];
  const ordered = order.map((id) => byId.get(id)).filter(Boolean).join("\n      ");
  if (!ordered) return withJourney;
  const first = sections[0].index;
  const last = sections.at(-1).index + sections.at(-1)[0].length;
  return (withJourney.slice(0, first) + ordered + withJourney.slice(last))
    .replaceAll("{{commands.skill_prefix}}", data.product.defaultNamespace)
    .replaceAll("{{namespace.display_name}}", "Poimen")
    .replaceAll("{{paths.project}}", "the configured project path")
    .replace(/\{\{[^}]+\}\}/g, "configured Poimen value")
    .replace(/<native-[^>]+>/g, "agent-native workflow");
}
