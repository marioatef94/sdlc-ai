import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as yaml } from "yaml";
import { runConfigCommand } from "../../src/commands/config-command.js";
import {
  assertPermissionNonWeakening,
  composeIntegrationBinding,
  composeIntegrationConfiguration,
  composeIntegrationPolicyAction,
  composeIntegrationPolicyEdit,
  composeDiscoveredMcpSelection,
  composeLegacyIntegrationMigration,
  composeLegacyMcpReadinessMigration,
  composeMcpProjectAction,
  composeProviderIntentSelection,
  previewLegacyIntegrationMigration,
  type IntegrationConfigurationInput,
} from "../../src/integrations/configuration.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { loadFramework } from "../../src/config/framework-loader.js";
import { cleanup, makeDeps, makeRepo, snapshot } from "../helpers.js";
import { validateLocalMembership } from "../../src/validation/semantic-validator.js";
import { verifyIntegrationBindings } from "../../src/integrations/verification.js";
import type { FrameworkContext } from "../../src/types/index.js";

const roots: string[] = [];
afterEach(() => { while (roots.length) cleanup(roots.pop()!); });

async function configured(agents = ["claude-code"]): Promise<string> {
  const root = makeRepo(); roots.push(root);
  const baseCtx = loadFramework();
  const internalAgents = agents.filter((agent) => baseCtx.adapterCatalog[agent]?.release_support !== "beta");
  const testCtx: FrameworkContext | undefined = internalAgents.length === 0 ? undefined : {
    ...baseCtx,
    adapterCatalog: {
      ...baseCtx.adapterCatalog,
      ...Object.fromEntries(internalAgents.map((agent) => [
        agent,
        { ...baseCtx.adapterCatalog[agent]!, release_support: "beta" },
      ])),
    },
  };
  const code = await runConfigCommand(root, { agent: agents, dryRun: false, yes: true }, makeDeps().deps, testCtx);
  expect(code).toBe(0);
  return root;
}

function input(agents = ["claude-code"], reference = "github-work"): IntegrationConfigurationInput {
  return {
    capability: "source-control",
    provider: "github",
    agents,
    enabled: true,
    activation: "on-demand",
    classification: "optional",
    permissions: {},
    connectionReference: reference,
  };
}

function base() {
  return { entries: [
    { path: ".poimen-project/project.yaml", action: "NO_CHANGE" as const, owner: "core", reason: "policy" },
    { path: ".poimen-local/config.yaml", action: "NO_CHANGE" as const, owner: "core", reason: "bindings" },
  ] };
}

describe("integration configuration integrity", () => {
  it("creates two independent logical connections for one provider without implicit preferences", async () => {
    const root = await configured(["claude-code"]);
    const result = composeProviderIntentSelection(
      loadFramework(), { root }, buildNamespaceContext("poimen"), base(),
      [
        { provider: "atlassian", connectionId: "corporate-jira", displayName: "Corporate Jira" },
        { provider: "atlassian", connectionId: "client-jira", displayName: "Client Jira" },
      ],
      ["claude-code"],
    );
    expect(result.project.integrations.connections["corporate-jira"].provider).toBe("atlassian");
    expect(result.project.integrations.connections["client-jira"].provider).toBe("atlassian");
    expect(result.local.integration_readiness["corporate-jira"]).toBeDefined();
    expect(result.local.integration_readiness["client-jira"]).toBeDefined();
    expect(result.project.integrations.capability_preferences).toEqual({});
  });

  it("loads safe defaults and creates independent pending bindings", async () => {
    const root = await configured(["claude-code", "codex"]);
    const result = composeIntegrationConfiguration(
      loadFramework(), { root }, buildNamespaceContext("poimen"), base(),
      [{ ...input(["claude-code", "codex"]), bindings: [
        { agent: "claude-code", provider: "github", transport: "mcp", connectionReference: "github-work" },
        { agent: "codex", provider: "github", transport: "mcp", connectionReference: "gh-default" },
      ] }], "2026-07-26T00:00:00Z",
    );
    expect(result.project.capabilities["source-control"].permissions).toMatchObject({
      "read-repository": "allowed",
      push: "prohibited",
      merge: "prohibited",
    });
    expect(Object.keys(result.local.integrations["source-control"].bindings)).toEqual(["claude-code", "codex"]);
    expect(result.local.integrations["source-control"].bindings.codex).toMatchObject({
      transport: "mcp",
      connection_reference: "gh-default",
      verification_status: "pending",
    });
  });

  it("rejects credential-like connection references before writes", async () => {
    const root = await configured(); const before = snapshot(root);
    expect(() => composeIntegrationConfiguration(
      loadFramework(), { root }, buildNamespaceContext("poimen"), base(),
      [input(["claude-code"], "token=ghp_1234567890abcdef")], "2026-07-26T00:00:00Z",
    )).toThrow(/credential material/);
    expect(snapshot(root)).toEqual(before);
  });

  it("reconciles unambiguous legacy state without preserving an unsupported passed claim", async () => {
    const root = await configured();
    const projectFile = path.join(root, ".poimen-project", "project.yaml");
    const localFile = path.join(root, ".poimen-local", "config.yaml");
    const project = parseYaml(fs.readFileSync(projectFile, "utf8"));
    project.capabilities ??= {};
    project.capabilities["source-control"] = {
      configured: true, enabled: true, activation: "on-demand", required: false,
      provider: "github", agents: ["claude-code"], permissions: { "read-repository": "allowed" },
    };
    const local = parseYaml(fs.readFileSync(localFile, "utf8"));
    local.integrations ??= {};
    local.integrations["source-control"] = {
      connected: true, authenticated: true, available: true, verified: true,
      verified_at: "2026-07-20T00:00:00Z", connection_reference: "github-work",
    };
    fs.writeFileSync(projectFile, yaml(project));
    fs.writeFileSync(localFile, yaml(local));
    const result = composeIntegrationConfiguration(
      loadFramework(), { root }, buildNamespaceContext("poimen"), base(),
      [input()], "2026-07-26T00:00:00Z",
    );
    expect(result.local.integrations["source-control"].bindings["claude-code"]).toMatchObject({
      transport: "mcp",
      verification_status: "pending",
      verification_source: "none",
    });
  });

  it("reports ambiguous multi-agent legacy state instead of guessing", async () => {
    const root = await configured(["claude-code", "codex"]);
    const localFile = path.join(root, ".poimen-local", "config.yaml");
    const local = parseYaml(fs.readFileSync(localFile, "utf8"));
    local.integrations ??= {};
    local.integrations["source-control"] = {
      connected: true, authenticated: true, available: true, verified: false,
      verified_at: null, connection_reference: "github-work",
    };
    fs.writeFileSync(localFile, yaml(local));
    expect(() => composeIntegrationConfiguration(
      loadFramework(), { root }, buildNamespaceContext("poimen"), base(),
      [input(["claude-code", "codex"])], "2026-07-26T00:00:00Z",
    )).toThrow(/ambiguous across 2 agents/);
  });

  it("rejects passed verification without automated evidence", () => {
    expect(() => validateLocalMembership(loadFramework(), {
      agents: {},
      integrations: { "source-control": { bindings: { "claude-code": {
        provider: "github",
        transport: "mcp",
        connection_reference: "github-work",
        connected: true,
        authenticated: true,
        available: true,
        verification_status: "passed",
        verified_at: "2026-07-26T00:00:00Z",
        verification_source: "user-reported",
        verification_evidence: "I checked it",
      } } } },
    })).toThrow(/lacks automated evidence/);
  });

  it("does not promote legacy bindings through provider-specific inspection", () => {
    const local = {
      agents: { "claude-code": { available: true } },
      integrations: { "source-control": { bindings: { "claude-code": {
        provider: "github",
        transport: "mcp",
        connection_reference: "github-work",
        connected: false,
        authenticated: false,
        available: false,
        verification_status: "pending",
        verified_at: null,
        verification_source: "none",
        verification_evidence: null,
      } } } },
    };
    const verified = verifyIntegrationBindings(
      loadFramework(),
      local,
      { probeVersion: (command, args) => ({
        ok: command === "claude" && args?.join(" ") === "mcp get github-work",
        output: "Status: connected (connection details omitted)",
      }) },
      "2026-07-26T00:00:00Z",
    );
    expect(verified.integrations["source-control"].bindings["claude-code"]).toMatchObject({
      connected: false,
      authenticated: false,
      available: false,
      verification_status: "manual-review-required",
      verification_source: "none",
      verification_evidence: "Legacy provider-specific verification was not executed. Refresh adapter-driven MCP discovery and explicitly migrate this binding.",
    });
  });

  it("enforces permission non-weakening for every built-in capability", () => {
    const ctx = loadFramework();
    for (const capability of ["source-control", "issue-tracker", "cloud", "design", "browser-testing"]) {
      const defaults = ctx.integrationCatalog[capability]!.default_permissions;
      expect(() => assertPermissionNonWeakening(capability, ctx.integrationCatalog[capability], defaults)).not.toThrow();
      const allowed = Object.entries<string>(defaults).find(([, value]) => value === "allowed");
      if (allowed) {
        expect(() => assertPermissionNonWeakening(capability, ctx.integrationCatalog[capability], {
          ...defaults, [allowed[0]]: "approval-required",
        })).not.toThrow();
      }
      const approval = Object.entries<string>(defaults).find(([, value]) => value === "approval-required");
      if (approval) {
        expect(() => assertPermissionNonWeakening(capability, ctx.integrationCatalog[capability], {
          ...defaults, [approval[0]]: "allowed",
        })).toThrow(/cannot be weakened/);
      }
      const prohibited = Object.entries<string>(defaults).find(([, value]) => value === "prohibited");
      if (prohibited) {
        expect(() => assertPermissionNonWeakening(capability, ctx.integrationCatalog[capability], {
          ...defaults, [prohibited[0]]: "approval-required",
        })).toThrow(/cannot be weakened/);
      }
    }
  });

  it("keeps policy editing separate from binding and unbinding", async () => {
    const root = await configured(["claude-code", "codex"]);
    let configuredState = composeIntegrationConfiguration(
      loadFramework(), { root }, buildNamespaceContext("poimen"), base(),
      [{ ...input(["claude-code", "codex"]), bindings: [] }], "2026-07-26T00:00:00Z",
    );
    for (const entry of configuredState.plan.entries) {
      if (entry.desiredContent) fs.writeFileSync(path.join(root, entry.path), entry.desiredContent);
    }
    const binding = composeIntegrationBinding(
      loadFramework(), { root }, buildNamespaceContext("poimen"), base(),
      "source-control", "claude-code", "bind",
      { provider: "github", transport: "mcp", connectionReference: "github-work" },
    );
    expect(binding.plan.entries.find((entry) => entry.path.endsWith("project.yaml"))?.action).toBe("NO_CHANGE");
    expect(binding.local.integrations["source-control"].bindings["claude-code"].verification_status).toBe("pending");
    for (const entry of binding.plan.entries) if (entry.desiredContent) fs.writeFileSync(path.join(root, entry.path), entry.desiredContent);
    const edited = composeIntegrationPolicyEdit(
      loadFramework(), { root }, buildNamespaceContext("poimen"), base(), {
        capability: "source-control", enabled: true, activation: "manual-only",
        classification: "optional", agents: ["claude-code"],
        permissions: loadFramework().integrationCatalog["source-control"]!.default_permissions,
        fallback: loadFramework().integrationCatalog["source-control"]!.default_fallback,
      },
    );
    expect(edited.local.integrations["source-control"].bindings["claude-code"]).toBeDefined();
    expect(edited.project.capabilities["source-control"].allowed_agents).toEqual(["claude-code"]);
    for (const entry of edited.plan.entries) if (entry.desiredContent) fs.writeFileSync(path.join(root, entry.path), entry.desiredContent);
    const unbound = composeIntegrationBinding(
      loadFramework(), { root }, buildNamespaceContext("poimen"), base(),
      "source-control", "claude-code", "unbind",
    );
    expect(unbound.local.integrations["source-control"].bindings["claude-code"]).toBeUndefined();
    expect(unbound.project.capabilities["source-control"].allowed_agents).toEqual(["claude-code"]);
  });

  it("disables tracked policy without removing local bindings, and removal deletes only Poimen records", async () => {
    const root = await configured();
    const configuredState = composeIntegrationConfiguration(
      loadFramework(), { root }, buildNamespaceContext("poimen"), base(),
      [input()], "2026-07-26T00:00:00Z",
    );
    for (const entry of configuredState.plan.entries) {
      if (entry.desiredContent) fs.writeFileSync(path.join(root, entry.path), entry.desiredContent);
    }
    const disabled = composeIntegrationPolicyAction(
      { root }, buildNamespaceContext("poimen"), base(), "source-control", "disable",
    );
    expect(disabled.project.capabilities["source-control"]).toMatchObject({
      enabled: false,
      activation: "disabled",
    });
    expect(disabled.local.integrations["source-control"].bindings["claude-code"]).toBeDefined();

    const removed = composeIntegrationPolicyAction(
      { root }, buildNamespaceContext("poimen"), base(), "source-control", "remove",
    );
    expect(removed.project.capabilities["source-control"]).toBeUndefined();
    expect(removed.local.integrations["source-control"]).toBeUndefined();
    expect(removed.project.ai_agents["claude-code"]).toBeDefined();
    expect(removed.local.agents["claude-code"]).toBeDefined();
  });

  it("rejects unsupported combinations across every catalog agent", async () => {
    const root = await configured(["claude-code", "codex", "gemini-cli", "antigravity-cli", "github-copilot"]);
    const provider = loadFramework().integrationCatalog["source-control"]!.providers[0]!;
    expect(provider.supported_bindings).toEqual({
      "claude-code": ["mcp"], codex: ["mcp"], "gemini-cli": ["mcp"],
    });
    for (const agent of ["antigravity-cli", "github-copilot"]) {
      expect(() => composeIntegrationConfiguration(
        loadFramework(), { root }, buildNamespaceContext("poimen"), base(),
        [{ ...input([agent]), bindings: [
          { agent, provider: "github", transport: "mcp", connectionReference: "github-work" },
        ] }], "2026-07-26T00:00:00Z",
      )).toThrow(/not a verified compatible combination/);
    }
  });

  it.each(["pending", "failed", "passed", "unavailable"])(
    "keeps legacy verification %s at manual review until migration",
    (initial) => {
    const local = {
      agents: { "claude-code": { available: true } },
      integrations: { "source-control": { bindings: { "claude-code": {
        provider: "github", transport: "mcp", connection_reference: "github-work",
        connected: initial === "passed", authenticated: initial === "passed", available: initial === "passed",
        verification_status: initial, verified_at: null, verification_source: "none",
        verification_evidence: null,
      } } } },
    };
    const result = verifyIntegrationBindings(
      loadFramework(), local, { probeVersion: () => { throw new Error("legacy verifier must not execute"); } }, "2026-07-27T00:00:00Z",
    );
    expect(result.integrations["source-control"].bindings["claude-code"].verification_status)
      .toBe("manual-review-required");
    expect(result.integrations["source-control"].bindings["claude-code"].verification_evidence)
      .toContain("Refresh adapter-driven MCP discovery");
  });

  it("persists a human-classified discovered connection without new legacy discovery writes", async () => {
    const root = await configured(["codex"]);
    const unknown = {
      connection_id: "internal-documentation",
      provider: "notion",
      display_name: "Internal Documentation",
      capabilities: ["documentation-knowledge"],
      agents: ["codex"],
      native_connections: [{
        agent_id: "codex",
        native_id: "internal-documentation",
        display_name: "Internal Documentation",
        status: "available" as const,
        managed_by: "user" as const,
        discovered_at: "2026-07-30T00:00:00Z",
        discovery_source: "native-agent" as const,
        evidence: "Codex MCP list reported an explicit available status.",
        logical_connection_id: "internal-documentation",
      }],
      classification: "documentation-knowledge",
      classification_source: "manual" as const,
      activation: "manual-only" as const,
      permissions: {
        "read-external": "approval-required" as const,
        "write-external": "prohibited" as const,
      },
    };
    const result = composeDiscoveredMcpSelection(
      { root }, buildNamespaceContext("poimen"), base(), [unknown], ["internal-documentation"],
    );
    expect(result.project.integrations.connections["internal-documentation"]).toMatchObject({
      provider: "notion",
      capabilities: ["documentation-knowledge"],
      classification: "documentation-knowledge",
      classification_source: "manual",
      activation: "manual-only",
      permissions: { "read-external": "approval-required", "write-external": "prohibited" },
    });
    expect(result.local.integration_readiness["internal-documentation"].agents.codex).toMatchObject({
      status: "configured",
      verified_at: null,
    });
    expect(result.local.mcp_discovery).toBeUndefined();
    expect(yaml(result.project) + yaml(result.local)).not.toMatch(/token:|password:|client_secret:|private_key:/i);
  });

  it("disable and remove affect only the Poimen project association", async () => {
    const root = await configured(["codex"]);
    const projectFile = path.join(root, ".poimen-project/project.yaml");
    const project = parseYaml(fs.readFileSync(projectFile, "utf8"));
    project.integrations.connections.github = {
      display_name: "GitHub", enabled: true, activation: "on-demand",
      allowed_agents: ["codex"], classification: "source-control",
      classification_source: "poimen-catalog", permissions: { push: "prohibited" },
    };
    fs.writeFileSync(projectFile, yaml(project));
    const disabled = composeMcpProjectAction(
      { root }, buildNamespaceContext("poimen"), base(), "github", "disable",
    );
    expect(disabled.project.integrations.connections.github).toMatchObject({
      enabled: false, activation: "disabled",
    });
    const removed = composeMcpProjectAction(
      { root }, buildNamespaceContext("poimen"), disabled.plan, "github", "remove",
    );
    expect(removed.project.integrations.connections.github).toBeUndefined();
    expect(removed.local.agents.codex).toBeDefined();
  });

  it("previews and explicitly composes legacy migration while preserving stricter permissions", async () => {
    const root = await configured(["claude-code"]);
    const legacy = composeIntegrationConfiguration(
      loadFramework(), { root }, buildNamespaceContext("poimen"), base(),
      [input()], "2026-07-26T00:00:00Z",
    );
    const preview = previewLegacyIntegrationMigration(loadFramework(), legacy.project, legacy.local);
    expect(preview.required).toBe(true);
    expect(preview.connections[0]?.permissions.push).toBe("prohibited");
    const migrated = composeLegacyIntegrationMigration(
      { root }, buildNamespaceContext("poimen"), legacy.plan, preview.connections,
    );
    expect(migrated.project.capabilities["source-control"]).toBeDefined();
    expect(migrated.local.integrations["source-control"]).toBeDefined();
    expect(migrated.project.integrations.connections["github-work"].permissions.push).toBe("prohibited");
    expect(migrated.project.integrations.connections["github-work"].provider).toBe("github");
    expect(migrated.project.integrations.connections["github-work"].capabilities).toContain("source-control");
    expect(migrated.local.mcp_discovery).toBe(legacy.local.mcp_discovery);
  });

  it("partially migrates classified legacy entries and reports unclassified entries as pending", async () => {
    const root = await configured(["claude-code"]);
    const legacy = composeIntegrationConfiguration(
      loadFramework(), { root }, buildNamespaceContext("poimen"), base(),
      [input()], "2026-07-26T00:00:00Z",
    );
    legacy.project.capabilities["internal-search"] = {
      configured: true, enabled: true, activation: "manual-only", required: false,
      providers: [], allowed_agents: ["claude-code"],
      permissions: { "read-external": "approval-required", "write-external": "prohibited" },
    };
    const projectEntry = legacy.plan.entries.find((entry) => entry.path.endsWith("project.yaml"));
    projectEntry!.desiredContent = (await import("../../src/config/project-config.js")).serializeProjectConfig(legacy.project);
    const preview = previewLegacyIntegrationMigration(loadFramework(), legacy.project, legacy.local);
    expect(preview.pending_manual_classification).toContain("internal-search");
    const migrated = composeLegacyIntegrationMigration(
      { root }, buildNamespaceContext("poimen"), legacy.plan, preview.connections,
    );
    expect(migrated.project.integrations.connections["github-work"]).toBeDefined();
    expect(migrated.project.integrations.connections["internal-search"]).toBeUndefined();
    expect(migrated.pending_manual_classification).toContain("internal-search");
    expect(migrated.project.capabilities["internal-search"]).toBeDefined();
    expect(migrated.local.integrations["source-control"]).toBeDefined();
  });

  it("explicitly migrates legacy discovery to conservative readiness without discarding it", async () => {
    const root = await configured(["claude-code"]);
    const localFile = path.join(root, ".poimen-local/config.yaml");
    const local = parseYaml(fs.readFileSync(localFile, "utf8"));
    local.mcp_discovery = { agents: { "claude-code": { github: {
      agent_id: "claude-code",
      native_id: "github",
      display_name: "GitHub",
      status: "available",
      managed_by: "user",
      discovered_at: "2026-07-30T00:00:00Z",
      discovery_source: "native-agent",
      evidence: "legacy sanitized observation",
      logical_connection_id: "github",
    } } } };
    fs.writeFileSync(localFile, yaml(local));
    const selected = composeProviderIntentSelection(
      loadFramework(), { root }, buildNamespaceContext("poimen"), base(),
      ["github"], ["claude-code"],
    );
    const migrated = composeLegacyMcpReadinessMigration(
      { root }, buildNamespaceContext("poimen"), selected.plan,
    );
    expect(migrated.local.integration_readiness.github.agents["claude-code"]).toMatchObject({
      status: "configured",
      verified_at: null,
    });
    expect(migrated.local.mcp_discovery.agents["claude-code"].github).toBeDefined();
  });

  it("re-unions a provider's capabilities from the catalog instead of freezing them on first selection", async () => {
    const root = await configured(["claude-code"]);
    const baseCtx = loadFramework();
    const narrowedCtx = { ...baseCtx, integrationProviders: {
      ...baseCtx.integrationProviders,
      atlassian: { ...baseCtx.integrationProviders.atlassian, capabilities: ["issue-tracker"] },
    } };
    const firstSelection = composeProviderIntentSelection(
      narrowedCtx as any, { root }, buildNamespaceContext("poimen"), base(), ["atlassian"], ["claude-code"],
    );
    expect(firstSelection.project.integrations.connections.atlassian.capabilities).toEqual(["issue-tracker"]);
    for (const entry of firstSelection.plan.entries) if (entry.desiredContent) fs.writeFileSync(path.join(root, entry.path), entry.desiredContent);

    // The catalog gains documentation-knowledge for the same connector (as it does today for atlassian/Confluence);
    // re-selecting it must extend, not freeze, the recorded capabilities.
    const widenedCtx = loadFramework();
    expect(widenedCtx.integrationProviders.atlassian!.capabilities.sort()).toEqual(["documentation-knowledge", "issue-tracker"]);
    const secondSelection = composeProviderIntentSelection(
      widenedCtx, { root }, buildNamespaceContext("poimen"), base(), ["atlassian"], ["claude-code"],
    );
    expect(secondSelection.project.integrations.connections.atlassian.capabilities.sort())
      .toEqual(["documentation-knowledge", "issue-tracker"]);
  });
});
