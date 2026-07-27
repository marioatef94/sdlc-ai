import { afterEach, describe, expect, it } from "vitest";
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
  it("registers a custom provider for a built-in capability deterministically", () => {
    const root = writeCatalog({ providers: {
      "source-control": [{ id: "gitlab", supported_transports: ["mcp", "api"] }],
    } });
    const ctx = withProjectIntegrationCatalog(loadFramework(), root, buildNamespaceContext("poimen"));
    expect(ctx.integrationCatalog["source-control"].providers.map((p) => p.id)).toContain("gitlab");
  });

  it("registers a fully declarative custom capability with pending-only verification", () => {
    const root = writeCatalog({ capabilities: { observability: {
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
    expect(ctx.integrationCatalog.observability).toMatchObject({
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
