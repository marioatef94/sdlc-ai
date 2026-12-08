import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { stringify as yaml } from "yaml";
import { loadFramework } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { withProjectIntegrationCatalog } from "../../src/integrations/project-catalog.js";
import { cleanup, makeRepo } from "../helpers.js";

const roots: string[] = [];
afterEach(() => { while (roots.length) cleanup(roots.pop()!); });

function writeCatalog(value: unknown): string {
  const root = makeRepo(); roots.push(root);
  const dir = path.join(root, ".poimen-project", "integrations");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "catalog.yaml"), yaml(value));
  return root;
}

describe("project-scoped custom integration catalogs", () => {
  it("merges multi-capability providers into one stable provider identity", () => {
    const ctx = loadFramework();
    expect(ctx.integrationProviders.github!.capabilities.sort())
      .toEqual(["issue-tracker", "source-control"]);
    expect(ctx.integrationProviders.gitlab!.capabilities.sort())
      .toEqual(["issue-tracker", "source-control"]);
    expect(Object.keys(ctx.integrationProviders).filter((id) => id === "github")).toHaveLength(1);
    expect(ctx.integrationProviders.bitbucket!.capabilities).toEqual(["source-control"]);
    expect(ctx.integrationProviders["azure-devops"]!.capabilities).toEqual(["issue-tracker"]);
  });

  it("parses curated catalog additions with optional provenance/maturity, leaving older providers unbackfilled", () => {
    const ctx = loadFramework();
    expect(ctx.integrationProviders.supabase!.capabilities).toEqual(["database-backend"]);
    expect(ctx.integrationProviders.supabase!.provenance).toMatchObject({
      publisher: "Supabase", type: "first-party",
    });
    expect(ctx.integrationProviders.supabase!.maturity).toBe("unverified");
    expect(ctx.integrationProviders.grafana!.capabilities).toEqual(["observability"]);
    expect(ctx.integrationProviders.datadog!.capabilities).toEqual(["observability"]);
    expect(ctx.integrationProviders.notion!.capabilities).toEqual(["documentation-knowledge"]);
    expect(ctx.integrationProviders.context7!.capabilities).toEqual(["documentation-knowledge"]);
    expect(ctx.integrationProviders.gitlab).toMatchObject({
      maturity: "Beta",
      supported_bindings: { "claude-code": ["mcp"], codex: ["mcp"], "gemini-cli": ["mcp"] },
      provenance: { publisher: "GitLab", type: "first-party", last_verified_at: "2026-08-26" },
    });
    expect(ctx.integrationProviders["azure-devops"]).toMatchObject({
      maturity: "GA",
      supported_bindings: { "claude-code": ["mcp"], codex: ["mcp"] },
      provenance: { publisher: "Microsoft", type: "first-party", last_verified_at: "2026-08-26" },
    });
    // Older providers are untouched — no backfilled provenance/maturity fields.
    expect(ctx.integrationProviders.aws!.provenance).toBeUndefined();
    expect(ctx.integrationProviders.aws!.maturity).toBeUndefined();
  });

  it("unions atlassian across issue-tracker and documentation-knowledge into one provider identity", () => {
    const ctx = loadFramework();
    expect(ctx.integrationProviders.atlassian!.capabilities.sort())
      .toEqual(["documentation-knowledge", "issue-tracker"]);
    expect(Object.keys(ctx.integrationProviders).filter((id) => id === "atlassian")).toHaveLength(1);
  });

  it("registers a custom provider for a built-in capability deterministically", () => {
    const root = writeCatalog({ providers: {
      "source-control": [{ id: "gitea", supported_transports: ["mcp", "api"] }],
    } });
    const ctx = withProjectIntegrationCatalog(loadFramework(), root, buildNamespaceContext("poimen"));
    expect(ctx.integrationCatalog["source-control"]!.providers.map((p) => p.id)).toContain("gitea");
  });

  it("registers a fully declarative custom capability with pending-only verification", () => {
    const root = writeCatalog({ capabilities: { "runtime-monitoring": {
      purpose: "Read operational evidence.",
      neutral_operations: ["read-signal"],
      prohibited_operations: ["mutate-service"],
      read_write_boundaries: { read: ["signals"], write: [] },
      default_permissions: { "read-signal": "allowed", "mutate-service": "prohibited" },
      default_fallback: { type: "human-only", description: "Use human-supplied evidence." },
      normalized_evidence: { fields: ["source", "observed_at", "summary"] },
      context_loading_policy: "index-first",
      security_behavior: "Never store credentials.",
      providers: [{ id: "datadog", supported_transports: ["mcp", "api"] }],
    } } });
    const ctx = withProjectIntegrationCatalog(loadFramework(), root, buildNamespaceContext("poimen"));
    expect(ctx.integrationCatalog["runtime-monitoring"]).toMatchObject({
      custom: true,
      verification_policy: "manual-review-required",
    });
  });

  it("rejects built-in collisions and executable project content", () => {
    const collision = writeCatalog({ capabilities: { "source-control": {} } });
    expect(() => withProjectIntegrationCatalog(loadFramework(), collision, buildNamespaceContext("poimen")))
      .toThrow(/collides with a built-in ID/);
    const executable = writeCatalog({ providers: {
      "source-control": [{ id: "unsafe", supported_transports: ["mcp"], verifier: "./verify.js" }],
    } });
    expect(() => withProjectIntegrationCatalog(loadFramework(), executable, buildNamespaceContext("poimen")))
      .toThrow(/Executable custom integration field/);
  });
});
