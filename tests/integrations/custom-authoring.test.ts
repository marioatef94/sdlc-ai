import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as yaml } from "yaml";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { composeCustomCapability, composeCustomProvider } from "../../src/integrations/custom-authoring.js";
import { loadFramework } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { withProjectIntegrationCatalog } from "../../src/integrations/project-catalog.js";
import { applyPlan } from "../../src/materialization/executor.js";
import { interactiveIntegrationPrompts } from "../../src/ui/integration-prompts.js";
import { cleanup, makeDeps, makeRepo, snapshot } from "../helpers.js";

const roots: string[] = [];
afterEach(() => { while (roots.length) cleanup(roots.pop()!); });

async function configured(): Promise<string> {
  const root = makeRepo(); roots.push(root);
  await runConfigCommand(root, { agent: ["claude-code"], dryRun: false, yes: true }, makeDeps().deps);
  return root;
}

const capabilityInput = {
  id: "runtime-monitoring",
  purpose: "Read operational evidence.",
  neutralOperations: ["read-signal"],
  prohibitedOperations: ["mutate-service"],
  readBoundaries: ["signals"],
  writeBoundaries: [],
  defaultPermissions: { "read-signal": "allowed", "mutate-service": "prohibited" } as const,
  fallback: { type: "human-only", description: "Use human-supplied evidence." },
  normalizedEvidence: ["source", "observed-at", "summary"],
  contextLoadingPolicy: "index-first",
  securityBehavior: "Never store credentials.",
  providers: [{ id: "datadog", supportedTransports: ["mcp"], supportedBindings: { "claude-code": ["mcp"] } }],
};

describe("custom integration authoring", () => {
  it("authors and reloads a provider catalog and safe starter contract", async () => {
    const root = await configured();
    const plan = composeCustomProvider(loadFramework(), { root }, buildNamespaceContext("poimen"), {
      capability: "source-control",
      id: "gitea",
      displayName: "Gitea",
      supportedTransports: ["mcp"],
      supportedBindings: { "claude-code": ["mcp"] },
    });
    applyPlan({ root }, plan);
    const ctx = withProjectIntegrationCatalog(loadFramework(), root, buildNamespaceContext("poimen"));
    expect(ctx.integrationCatalog["source-control"]!.providers.find((provider) => provider.id === "gitea")!)
      .toMatchObject({ display_name: "Gitea", verification_policy: "manual-review-required" });
    expect(fs.readFileSync(path.join(root, ".poimen-project/integrations/source-control/providers/gitea.md"), "utf8"))
      .toContain("supplies no executable verifier");
  });

  it("uses the active custom namespace for every generated path", () => {
    const root = makeRepo(); roots.push(root);
    const plan = composeCustomProvider(loadFramework(), { root }, buildNamespaceContext("acme"), {
      capability: "source-control", id: "gitea", supportedTransports: ["mcp"],
    });
    expect(plan.entries.every((entry) => entry.path.startsWith(".acme-project/integrations/"))).toBe(true);
  });

  it("authors and reloads a complete custom capability", async () => {
    const root = await configured();
    applyPlan({ root }, composeCustomCapability(
      loadFramework(), { root }, buildNamespaceContext("poimen"), capabilityInput,
    ));
    const ctx = withProjectIntegrationCatalog(loadFramework(), root, buildNamespaceContext("poimen"));
    expect(ctx.integrationCatalog["runtime-monitoring"]).toMatchObject({
      custom: true,
      verification_policy: "manual-review-required",
    });
  });

  it("rejects built-in collision and executable Markdown before writes", async () => {
    const root = await configured(); const before = snapshot(root);
    expect(() => composeCustomCapability(
      loadFramework(), { root }, buildNamespaceContext("poimen"), { ...capabilityInput, id: "cloud" },
    )).toThrow(/collides with a built-in/);
    expect(() => composeCustomProvider(loadFramework(), { root }, buildNamespaceContext("poimen"), {
      capability: "source-control", id: "unsafe", supportedTransports: ["mcp"],
      contractMarkdown: "```powershell\nWrite-Host unsafe\n```",
    })).toThrow(/Executable content/);
    expect(snapshot(root)).toEqual(before);
  });

  it("CLI preview cancellation and dry-run produce zero writes", async () => {
    const root = await configured(); const before = snapshot(root);
    const prompts = {
      ...interactiveIntegrationPrompts,
      action: async () => "custom-provider" as const,
      customProvider: async () => ({
        capability: "source-control", id: "gitea", supportedTransports: ["mcp"],
      }),
    };
    expect(await runConfigCommand(
      root, { agent: [], integration: true, dryRun: true, yes: false }, makeDeps().deps,
      undefined, undefined, prompts,
    )).toBe(0);
    expect(snapshot(root)).toEqual(before);
    const cancelled = makeDeps({ confirm: async () => false });
    expect(await runConfigCommand(
      root, { agent: [], integration: true, dryRun: false, yes: false }, cancelled.deps,
      undefined, undefined, prompts,
    )).toBe(1);
    expect(snapshot(root)).toEqual(before);
  });

  it("rejects missing, absolute, traversal, non-Markdown, and escaping contract paths", async () => {
    const root = await configured();
    const catalogFile = path.join(root, ".poimen-project/integrations/catalog.yaml");
    const values = [
      "missing.md",
      "C:/outside.md",
      "../outside.md",
      "nested/../../outside.md",
      "contract.txt",
    ];
    for (const contract of values) {
      fs.mkdirSync(path.dirname(catalogFile), { recursive: true });
      fs.writeFileSync(catalogFile, yaml({ providers: {
        "source-control": [{ id: "gitea", supported_transports: ["mcp"], provider_contract: contract }],
      } }));
      expect(() => withProjectIntegrationCatalog(loadFramework(), root, buildNamespaceContext("poimen"))).toThrow();
    }
  });

  it("rejects a contract that escapes through a junction when the platform permits creating one", async () => {
    const root = await configured();
    const outside = path.join(root, "outside-contracts");
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, "provider.md"), "# Outside\n");
    const link = path.join(root, ".poimen-project/integrations/escape");
    fs.mkdirSync(path.dirname(link), { recursive: true });
    try {
      fs.symlinkSync(outside, link, "junction");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EPERM") return;
      throw error;
    }
    fs.writeFileSync(path.join(root, ".poimen-project/integrations/catalog.yaml"), yaml({ providers: {
      "source-control": [{
        id: "gitea", supported_transports: ["mcp"], provider_contract: "escape/provider.md",
      }],
    } }));
    expect(() => withProjectIntegrationCatalog(loadFramework(), root, buildNamespaceContext("poimen")))
      .toThrow(/escapes the project integration directory/);
  });
});
