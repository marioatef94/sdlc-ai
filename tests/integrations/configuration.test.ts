import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as yaml } from "yaml";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { composeIntegrationConfiguration, type IntegrationConfigurationInput } from "../../src/integrations/configuration.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { loadFramework } from "../../src/config/framework-loader.js";
import { cleanup, makeDeps, makeRepo, snapshot } from "../helpers.js";
import { validateLocalMembership } from "../../src/validation/semantic-validator.js";
import { verifyIntegrationBindings } from "../../src/integrations/verification.js";

const roots: string[] = [];
afterEach(() => { while (roots.length) cleanup(roots.pop()!); });

async function configured(agents = ["claude-code"]): Promise<string> {
  const root = makeRepo(); roots.push(root);
  await runConfigCommand(root, { agent: agents, dryRun: false, yes: true }, makeDeps().deps);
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
  it("loads safe defaults and creates independent pending bindings", async () => {
    const root = await configured(["claude-code", "codex"]);
    const result = composeIntegrationConfiguration(
      loadFramework(), { root }, buildNamespaceContext("poimen"), base(),
      [{ ...input(["claude-code", "codex"]), bindings: [
        { agent: "claude-code", provider: "github", transport: "mcp", connectionReference: "github-work" },
        { agent: "codex", provider: "github", transport: "cli", connectionReference: "gh-default" },
      ] }], "2026-07-26T00:00:00Z",
    );
    expect(result.project.capabilities["source-control"].permissions).toMatchObject({
      "read-repository": "allowed",
      push: "prohibited",
      merge: "prohibited",
    });
    expect(Object.keys(result.local.integrations["source-control"].bindings)).toEqual(["claude-code", "codex"]);
    expect(result.local.integrations["source-control"].bindings.codex).toMatchObject({
      transport: "cli",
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
    project.capabilities["source-control"] = {
      configured: true, enabled: true, activation: "on-demand", required: false,
      provider: "github", agents: ["claude-code"], permissions: { "read-repository": "allowed" },
    };
    const local = parseYaml(fs.readFileSync(localFile, "utf8"));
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
      verification_status: "manual-review-required",
      verification_source: "legacy-reconciled",
    });
  });

  it("reports ambiguous multi-agent legacy state instead of guessing", async () => {
    const root = await configured(["claude-code", "codex"]);
    const localFile = path.join(root, ".poimen-local", "config.yaml");
    const local = parseYaml(fs.readFileSync(localFile, "utf8"));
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

  it("marks passed only when the trusted Claude native inspector executes successfully", () => {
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
      connected: true,
      authenticated: true,
      available: true,
      verification_status: "passed",
      verification_source: "automated",
      verification_evidence: "verifier: claude:mcp:get",
    });
  });
});
