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
  "poimen config",
  "poimen knowledge",
  "poimen knowledge validate",
  "poimen repo",
  "poimen repo list",
  "poimen repo add",
  "poimen integration",
  "poimen integration list",
  "poimen integration add",
  "poimen integration remove",
  "poimen integration status",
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
  "poimen config": {
    purpose: "View current configuration or apply deterministic advanced configuration changes.",
    preconditions: ["Run in the target repo.", "Changing an existing stable identity requires a dedicated migration."],
    writes: ["The same validated configuration and materialization surfaces used by setup."],
    nonActions: ["Does not run init or a delivery phase.", "Does not mutate native MCP configuration.", "Does not store credentials."],
    confirmation: "Required for interactive mutations; --yes approves the reviewed configuration plan.",
    output: "Configuration dashboard or reviewed mutation plan.",
    examples: ["poimen config", "poimen config --agent codex --dry-run", "poimen config --manage-models"],
    errors: ["Unknown agent.", "Conflicting namespace.", "Invalid existing configuration.", "Non-interactive approval unavailable."],
    nextAction: "Use the focused repo and integration commands for routine resource management.",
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
    errors: ["Duplicate ID or canonical path.", "Missing or non-Git path.", "Routing-only placement not confirmed."],
    nextAction: "Initialize registered repo knowledge from an enabled AI coding agent.",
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
  const options = calls.filter((call) => call.method === "option").map((call) => ({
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
  const normalized = PUBLIC_COMMAND_ORDER.map((id) => {
    const command = byId.get(id);
    if (!command) throw new Error(`Expected public command is missing from src/cli.ts: ${id}`);
    const guidance = COMMAND_GUIDANCE[id];
    return {
      ...command,
      ...guidance,
      options: command.options,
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
  const entries = Object.entries(catalog).map(([id, value]) => {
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

function buildWorkers(root) {
  const catalog = readYaml(root, "framework/workers/catalog.yaml").workers;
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
  return fs.readdirSync(path.join(root, "framework/roles"))
    .filter((file) => file.endsWith(".md"))
    .map((file) => {
      const source = `framework/roles/${file}`;
      const markdown = fs.readFileSync(path.join(root, source), "utf8");
      const id = file.replace(/\.md$/, "");
      return {
        id,
        title: titleFromMarkdown(markdown, id),
        summary: markdownSections(markdown).purpose || cleanMarkdown(markdown).slice(0, 280),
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
  data.workflows.forEach((item) => add("Workflow", item.id, item.title, item.purpose, `#workflow-${slug(item.id)}`));
  data.adapters.forEach((item) => add("Supported AI coding agent", item.id, item.product, `${item.provider} ${item.specificationStatus}`, `#adapter-${slug(item.id)}`));
  data.integrations.providers.forEach((item) => add("Provider", item.id, item.displayName, item.capabilities.join(", "), `#provider-${slug(item.id)}`));
  data.workers.forEach((item) => add("Worker", item.id, item.id, `${item.group} ${item.scope}`, `#worker-${slug(item.id)}`));
  data.guardrails.categories.forEach((item) => add("Guardrail", item.id, item.title, `${item.ruleCount} declared rules`, "#guardrails"));
  data.roles.forEach((item) => add("Role", item.id, item.title, item.summary, "#profiles-roles"));
  data.profiles.forEach((item) => add("Profile", item.id, item.title, item.summary, "#profiles-roles"));
  data.troubleshooting.forEach((item) => add("Troubleshooting", item.id, item.title, item.answer, "#troubleshooting"));
  data.glossary.forEach((item) => add("Glossary", item.id, item.term, item.definition, "#glossary"));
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
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const lifecycle = buildLifecycle(workflows);
  const data = {
    schemaVersion: 1,
    generatedNotice: "Generated from repository sources. Do not edit docs/data/poimen-docs.json manually.",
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
    adapters,
    integrations,
    workers,
    guardrails,
    roles,
    profiles,
    stateBoundaries: [
      { id: "runtime", title: "Framework/runtime", purpose: "Generated lifecycle and governance contracts.", examples: [".<namespace>/"], secrets: "Credentials prohibited." },
      { id: "project", title: "Project/tracked", purpose: "Portable project intent, task artifacts, and knowledge.", examples: [".<namespace>-project/"], secrets: "Credentials prohibited." },
      { id: "local", title: "Local/gitignored", purpose: "Machine paths, readiness, model mappings, and sanitized evidence references.", examples: [".<namespace>-local/"], secrets: "Credentials and raw native output prohibited." },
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

function copyButton(value) {
  return `<button class="copy-button icon-only" type="button" data-copy="${escapeHtml(value)}" aria-label="Copy ${escapeHtml(value)} to clipboard" title="Copy command" data-tooltip="Copy command"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5h10v14H9z"/><path d="M5 9H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg><span class="sr-only">Copy</span></button>`;
}

function nativeCommand(adapter, workflowId, suffix = "") {
  const template = adapter.workflowInvocations[workflowId];
  if (!template) return "";
  const namespace = "poimen";
  const command = template.replaceAll("__NAMESPACE__", namespace);
  return `${command}${suffix}`;
}

function nativeCommandElement(adapter, workflowId, suffix = "") {
  const command = `/poimen-${workflowId}${suffix}`;
  return `<div class="invocation-row canonical-command" data-namespace-command="${escapeHtml(workflowId)}" data-agent-prefix="/" data-command-suffix="${escapeHtml(suffix)}"><span class="agent-label">Canonical command</span><code>${escapeHtml(command)}</code>${copyButton(command)}</div>`;
}

function nativeCommandsForWorkflow(data, workflowId, suffix = "") {
  const adapter = data.adapters.find((entry) => entry.id === "claude-code") ?? data.adapters[0];
  return adapter ? nativeCommandElement(adapter, workflowId, suffix) : "";
}

function supportedAgentsTable(data) {
  return `<section class="doc-section supported-agents-section" id="supported-agents"><p class="eyebrow">Supported AI coding agents</p><h2>Catalog support, stated precisely</h2><p>Poimen materializes only adapters in the checked-in catalog. Workflow names stay stable, while each enabled agent keeps its native prefix and files. Lifecycle parity and materializer status are framework capabilities, not proof that an agent is installed or verified on the current machine.</p><div class="table-region" role="region" aria-label="Supported AI coding agents" tabindex="0"><table class="agent-table"><thead><tr><th>Agent</th><th>Native prefix</th><th>Goal command</th><th>Tasks command</th><th>Lifecycle parity</th><th>Materializer</th></tr></thead><tbody>${data.adapters.map((adapter) => {
    const prefix = adapter.nativePrefix ?? (adapter.id === "codex" ? "$" : "/");
    return `<tr><td data-label="Agent">${escapeHtml(adapter.product)}</td><td data-label="Native prefix"><code>${escapeHtml(prefix)}</code></td><td data-label="Goal command"><span class="agent-command" data-namespace-command="goal" data-agent-prefix="${escapeHtml(prefix)}"><code>${escapeHtml(`${prefix}poimen-goal`)}</code>${copyButton(`${prefix}poimen-goal`)}</span></td><td data-label="Tasks command"><span class="agent-command" data-namespace-command="tasks" data-agent-prefix="${escapeHtml(prefix)}"><code>${escapeHtml(`${prefix}poimen-tasks`)}</code>${copyButton(`${prefix}poimen-tasks`)}</span></td><td data-label="Lifecycle parity">${escapeHtml(adapter.lifecycleParity)}</td><td data-label="Materializer">${escapeHtml(adapter.materializerStatus)}</td></tr>`;
  }).join("")}</tbody></table></div></section>`;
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
      <div><dt>Optional workers</dt><dd>${escapeHtml(phase.workers)}</dd></div>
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

export function renderDocsHtml(data) {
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
    ["Advanced", [["init-outputs", "Init outputs"], ["workspaces", "Workspaces and repos"], ["knowledge-placement", "Knowledge placement"], ["profiles-roles", "Profiles and roles"], ["guardrails", "Guardrails"], ["workers", "Workers"], ["integrations", "Integrations"], ["state-boundaries", "State boundaries"], ["security", "Security model"]]],
    ["Reference", [["configuration-files", "Configuration files"], ["status-vocabulary", "Status vocabulary"], ["troubleshooting", "Troubleshooting"], ["glossary", "Glossary"]]],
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
      <section class="doc-section" id="init-outputs"><p class="eyebrow">Init outputs</p><h2>Evidence-backed, repo-local knowledge</h2><p><code>poimen setup</code> installs the generated native init workflow; it does not create the project knowledge directory. Init requires separate default-No confirmations before analysis and writes. The configured repository is already the service/project boundary, files are created only when evidence exists, and existing layouts are never silently migrated.</p><div class="table-wrap"><table><thead><tr><th>Knowledge type</th><th>Generated location</th></tr></thead><tbody><tr><td>System purpose and conventions</td><td><code>knowledge/system/overview.md</code></td></tr><tr><td>System topology and constraints</td><td><code>knowledge/system/architecture.md</code></td></tr><tr><td>Business rules and invariants</td><td><code>knowledge/business/&lt;feature-id&gt;.md</code></td></tr><tr><td>APIs, events, payloads, schemas</td><td><code>knowledge/contracts/&lt;feature-id&gt;.md</code></td></tr><tr><td>Components, flows, data models</td><td><code>knowledge/architecture/&lt;feature-id&gt;.md</code></td></tr><tr><td>Other data-oriented knowledge</td><td><code>knowledge/data/&lt;feature-id&gt;.md</code></td></tr><tr><td>Tests, fixtures, coverage focus</td><td><code>knowledge/testing/&lt;feature-id&gt;.md</code></td></tr><tr><td>Runtime, deployment, runbooks</td><td><code>knowledge/operations/&lt;feature-id&gt;.md</code></td></tr></tbody></table></div><p class="constraint">When no supporting evidence exists, init reports “No evidence found”; it does not create an empty placeholder or claim successful generation.</p></section>
      <section class="doc-section" id="core-concepts"><p class="eyebrow">Core concepts</p><h2>Deterministic configuration, agent-native delivery</h2><div class="principle-grid"><article><span>01</span><h3>CLI boundary</h3><p>The CLI plans, reviews, validates, and materializes deterministic configuration.</p></article><article><span>02</span><h3>Agent boundary</h3><p>Enabled AI coding agents run generated workflows through their native surfaces.</p></article><article><span>03</span><h3>Human boundary</h3><p>Humans explicitly start requirements and retain final review authority.</p></article></div></section>
      <section class="doc-section" id="cli-reference"><p class="eyebrow">CLI reference</p><h2>Executable commands</h2><p>Generated from <code>src/cli.ts</code>. The executable name remains <code>poimen</code> for every namespace.</p>
        <div class="namespace-builder"><div><label for="namespace-input">Generated framework namespace</label><p>Lowercase letters, numbers, and hyphens; 1–32 characters.</p></div><input id="namespace-input" value="poimen" maxlength="32" pattern="[a-z][a-z0-9-]{0,31}" aria-describedby="namespace-status"><button type="button" data-namespace-reset>Reset</button><p id="namespace-status" data-namespace-status aria-live="polite">Using the default namespace.</p><div class="namespace-results" data-namespace-results></div></div>
        <div class="stack">${data.commands.map(commandCard).join("")}</div>
      </section>
      <section class="doc-section" id="agent-workflows"><p class="eyebrow">Initialize Knowledge</p><h2>Supported AI coding agents</h2><p>Poimen exposes the same lifecycle semantics through each supported AI coding agent’s native command surface. Native syntax differs by agent, and these workflows must be invoked explicitly.</p><div class="stack">${adoptionWorkflowCards(data)}</div></section>
      ${goalDocumentation(data)}
      <section class="doc-section" id="lifecycle"><p class="eyebrow">Lifecycle explorer</p><h2>Manual by default, task-local auto by choice</h2><p><strong>Manual</strong> is the default and safest general-purpose mode: invoke one phase, review its gate, and stop. <strong>Auto</strong> is recommended only for small, bounded, low-risk bug fixes, focused refactors, documentation, and small test or configuration changes. It preserves every phase contract and stops for final human review.</p><div class="comparison-grid"><article><h3>Manual (default)</h3><p>Separate human invocation and existing requirements, scope, and plan approvals.</p></article><article><h3>Auto (opt-in)</h3><p>Continues eligible phases after explicit requirements authorization. It pauses for blocking questions, approval assumptions, contradictions, high/critical risk, scope growth, readiness failure, plan deviations, missing required evidence, protected operations, policy gates, context isolation, or material backward corrections.</p></article><article><h3>Never authorized</h3><p>Deployment, production mutation, merge, destructive action, credential bypass, silent scope expansion, or automatic final approval.</p></article></div><div class="phase-stepper" role="tablist" aria-label="Lifecycle phases">${data.lifecycle.map((phase, index) => `<button type="button" role="tab" aria-selected="${index === 0}" aria-controls="workflow-${slug(phase.id)}" data-phase="${escapeHtml(phase.id)}"><span>${phase.phase}</span>${escapeHtml(phase.id === "review" ? "AI review" : phase.title)}</button>`).join("")}</div><div class="phase-panels">${lifecycleCards(data)}</div></section>
      <section class="doc-section" id="workspaces"><p class="eyebrow">Framework</p><h2>Workspaces and repos</h2><div class="comparison-grid"><article><h3>Standalone</h3><p>One repo manages its own generated runtime, tracked project state, and local bindings.</p></article><article><h3>Workspace control repo</h3><p>Owns the explicit repo registry, portable routing, and control-owned workspace artifacts.</p></article><article><h3>Workspace member</h3><p>Participates in a workspace but does not own or mutate the control registry.</p></article></div></section>
      <section class="doc-section" id="knowledge-placement"><p class="eyebrow">Knowledge placement</p><h2>Choose where detailed repo knowledge lives</h2><div class="placement-compare"><article class="recommended"><p class="badge">Recommended</p><h3>Target repo</h3><p>Detailed business and technical knowledge stays with the repo.</p><code>target-repo</code></article><article><h3>Control repo</h3><p>Only routing metadata stays in the control repo. The consequence requires explicit confirmation.</p><code>control-repo-routing-only</code></article></div></section>
      <section class="doc-section" id="profiles-roles"><p class="eyebrow">Profiles and roles</p><h2>Technology context and engineering responsibility</h2><p>Profiles add optional technology-specific guidance. Roles define responsibility and behavior; they are not executable workers.</p><div class="chip-cloud">${data.profiles.map((item) => `<span>${escapeHtml(item.title)}</span>`).join("") || "<span>No optional profiles declared.</span>"}</div><div class="card-grid">${data.roles.map((item) => `<article class="mini-card"><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.summary)}</p></article>`).join("")}</div></section>
      <section class="doc-section" id="guardrails"><p class="eyebrow">Guardrails</p><h2>Selected governance, restrictive precedence</h2><p>${escapeHtml(data.guardrails.precedence)}</p><div class="card-grid">${data.guardrails.categories.map((item) => `<article class="mini-card"><p class="eyebrow">${item.kernel ? "Always selected" : "Conditional category"}</p><h3>${escapeHtml(item.title)}</h3><p>${item.ruleCount} declared rules</p></article>`).join("")}</div><p class="constraint">${escapeHtml(data.guardrails.evidenceLimit)}</p></section>
      <section class="doc-section" id="workers"><p class="eyebrow">Workers</p><h2>Bounded subagent contracts</h2><p>A role defines responsibility. A worker receives a bounded context envelope, writes only within its declared boundary, and returns a concise result.</p><div class="card-grid">${explorerCards(data.workers, "worker")}</div></section>
      <section class="doc-section" id="integrations"><p class="eyebrow">Integrations</p><h2>Project intent is not native readiness</h2><div class="boundary-line"><span>Selected in project</span><span>Native configuration</span><span>Authentication</span><span>Verification</span></div><p>Poimen owns the first boundary. The active AI coding agent and provider-native flow own the remaining boundaries.</p><div class="card-grid">${explorerCards(data.integrations.providers, "provider")}</div></section>
      <section class="doc-section" id="adapters"><p class="eyebrow">Supported AI coding agents</p><h2>One neutral contract, native invocation forms</h2><p>Internally, agent adapters translate neutral Poimen semantics into each agent’s native files and commands.</p><div class="card-grid">${explorerCards(data.adapters, "adapter")}</div></section>
      <section class="doc-section" id="state-boundaries"><p class="eyebrow">State boundaries</p><h2>Portable intent stays separate from local evidence</h2><div class="state-grid">${data.stateBoundaries.map((item) => `<article><p class="eyebrow">${escapeHtml(item.title)}</p><h3>${escapeHtml(item.purpose)}</h3><code>${escapeHtml(item.examples[0])}</code><p>${escapeHtml(item.secrets)}</p></article>`).join("")}</div></section>
      <section class="doc-section" id="security"><p class="eyebrow">Security model</p><h2>Untrusted input, no credentials</h2><ul class="check-list"><li>Catalog and external integration content are treated as untrusted data.</li><li>The documentation simulator never executes commands or reads repositories.</li><li>Generated public data contains repository-relative source paths only.</li><li>No analytics, trackers, remote scripts, credentials, or arbitrary URL fetching.</li><li>Governance declarations do not overclaim technical enforcement.</li></ul></section>
      <section class="doc-section" id="configuration-files"><p class="eyebrow">Reference</p><h2>Configuration surfaces</h2><p data-namespace-directories>With namespace <code>poimen</code>, generated directories are <code>.poimen/</code>, <code>.poimen-project/</code>, and <code>.poimen-local/</code>. The executable remains <code>poimen</code>.</p></section>
      <section class="doc-section" id="status-vocabulary"><p class="eyebrow">Status vocabulary</p><h2>Text remains authoritative</h2><div class="status-grid"><span><b>OK</b> Completed with evidence</span><span><b>WARN</b> Attention required</span><span><b>ERROR</b> Failed or blocked</span><span><b>PENDING</b> Not completed</span><span><b>UNAVAILABLE</b> Could not be executed</span><span><b>UNSUPPORTED</b> Not supported by the active surface</span></div></section>
      <section class="doc-section" id="troubleshooting"><p class="eyebrow">Troubleshooting</p><h2>Actionable failure states</h2>${data.troubleshooting.map((item) => `<details><summary>${escapeHtml(item.title)}</summary><p>${escapeHtml(item.answer)}</p></details>`).join("")}</section>
      <section class="doc-section" id="glossary"><p class="eyebrow">Glossary</p><h2>Shared vocabulary</h2><dl class="glossary">${data.glossary.map((item) => `<div><dt>${escapeHtml(item.term)}</dt><dd>${escapeHtml(item.definition)}</dd></div>`).join("")}</dl></section>
      ${supportedAgentsTable(data)}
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
  return postProcessDocsHtml(html, data);
}

function postProcessDocsHtml(html, data) {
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
  const start = `<section class="doc-section" id="start-lifecycle"><p class="eyebrow">Start the Lifecycle</p><h2>Initialize, review, then choose an execution mode</h2><p>Requirements is always explicitly human-invoked. Omitted <code>--mode</code> means manual. The configured namespace replaces <code>poimen</code> in every example.</p><div class="journey-callouts"><article id="knowledge-review"><h3>Review knowledge</h3><p>Init creates only evidence-supported knowledge. Review the generated artifact and choose approval, deferral, or revisions before delivery work begins.</p></article><article><h3>Run requirements</h3><div class="workflow-invocations"><div class="code-row" data-namespace-command="requirements" data-agent-prefix="/" data-command-suffix=" --mode manual &quot;fix the bug&quot;"><code>/poimen-requirements --mode manual &quot;fix the bug&quot;</code>${copyButton('/poimen-requirements --mode manual "fix the bug"')}</div><div class="code-row" data-namespace-command="requirements" data-agent-prefix="/" data-command-suffix=" --mode auto &quot;fix the bug&quot;"><code>/poimen-requirements --mode auto &quot;fix the bug&quot;</code>${copyButton('/poimen-requirements --mode auto "fix the bug"')}</div><div class="code-row" data-namespace-command="requirements" data-agent-prefix="/" data-command-suffix=" --mode auto --file docs/request.md"><code>/poimen-requirements --mode auto --file docs/request.md</code>${copyButton('/poimen-requirements --mode auto --file docs/request.md')}</div><div class="code-row" data-namespace-command="requirements" data-agent-prefix="$" data-command-suffix=" --mode auto --file docs/request.md"><code>$poimen-requirements --mode auto --file docs/request.md</code>${copyButton('$poimen-requirements --mode auto --file docs/request.md')}</div></div><p class="constraint">Auto is not safe for every task. It pauses on protected or uncertain work and always stops for final human review.</p></article></div></section>`;
  const withJourney = safe.replace(/<section class="doc-section" id="init-outputs">/, `${setup}\n      ${start}\n      <section class="doc-section" id="init-outputs">`);
  const sections = [...withJourney.matchAll(/<section class="doc-section" id="([^"]+)">[\s\S]*?<\/section>/g)];
  const byId = new Map(sections.map((match) => [match[1], match[0]]));
  const order = ["overview", "installation", "setup-journey", "agent-workflows", "knowledge-review", "goal", "start-lifecycle", "lifecycle", ...data.lifecycle.map((phase) => `workflow-${slug(phase.id)}`), "init-outputs", "cli-reference", "workspaces", "knowledge-placement", "profiles-roles", "guardrails", "workers", "integrations", "adapters", "state-boundaries", "security", "configuration-files", "status-vocabulary", "troubleshooting", "glossary", "supported-agents"];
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
