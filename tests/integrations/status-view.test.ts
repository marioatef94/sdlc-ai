import { describe, expect, it } from "../test-api.js";
import { deriveIntegrationStatus } from "../../src/integrations/status-view.js";
import { computeBindingFingerprint } from "../../src/integrations/binding-resolver.js";
import type { FrameworkContext } from "../../src/types/index.js";

const CAPABILITY = "issue-tracker";
const AGENT = "claude-code";
const PROVIDER = "atlassian";
const TRANSPORT = "mcp";
const TOOL_MAPPING = { "read-work-item": ["get_issue"] };

function ctxFixture(): FrameworkContext {
  return {
    integrationCatalog: {
      [CAPABILITY]: {
        providers: [{ id: PROVIDER, supported_bindings: { [AGENT]: [TRANSPORT] } }],
      },
    },
  } as unknown as FrameworkContext;
}

function goodBinding() {
  const connectionRef = "atlassian-work";
  const fingerprint = computeBindingFingerprint({
    integrationId: CAPABILITY,
    capability: CAPABILITY,
    agentId: AGENT,
    provider: PROVIDER,
    transport: TRANSPORT,
    connectionRef,
    toolMapping: TOOL_MAPPING,
  });
  return {
    provider: PROVIDER,
    transport: TRANSPORT,
    connection_reference: connectionRef,
    connected: true,
    authenticated: true,
    available: true,
    verification_status: "verified",
    tool_mapping: TOOL_MAPPING,
    binding_fingerprint: fingerprint,
  };
}

function documents(binding: any, policyOverrides: any = {}) {
  return {
    project: { capabilities: { [CAPABILITY]: {
      configured: true, enabled: true, activation: "on-demand",
      allowed_agents: [AGENT], providers: [PROVIDER], permissions: {},
      ...policyOverrides,
    } } },
    local: { integrations: { [CAPABILITY]: { bindings: { [AGENT]: binding } } } },
  };
}

describe("deriveIntegrationStatus", () => {
  it("reports every dimension as its healthy value for a fully verified binding", () => {
    const { project, local } = documents(goodBinding());
    const dims = deriveIntegrationStatus(ctxFixture(), project, local, CAPABILITY, AGENT);
    expect(dims).toEqual({
      desired_state: "enabled",
      binding_installation: "bound",
      connectivity: "connected",
      authentication: "authenticated",
      trust: "trusted-catalog",
      inventory: "declared",
      conformance: "verified",
      runtime: "passed",
    });
  });

  it("isolates authentication=false to the authentication dimension only", () => {
    const binding = { ...goodBinding(), authenticated: false };
    const { project, local } = documents(binding);
    const dims = deriveIntegrationStatus(ctxFixture(), project, local, CAPABILITY, AGENT);
    expect(dims.authentication).toBe("not-authenticated");
    expect(dims.connectivity).toBe("connected");
    expect(dims.desired_state).toBe("enabled");
    expect(dims.trust).toBe("trusted-catalog");
  });

  it("isolates connected=false to the connectivity dimension only", () => {
    const binding = { ...goodBinding(), connected: false };
    const { project, local } = documents(binding);
    const dims = deriveIntegrationStatus(ctxFixture(), project, local, CAPABILITY, AGENT);
    expect(dims.connectivity).toBe("not-connected");
    expect(dims.authentication).toBe("authenticated");
    expect(dims.runtime).toBe("pending");
  });

  it("reports desired_state=disabled without disturbing binding-derived dimensions", () => {
    const { project, local } = documents(goodBinding(), { enabled: false, activation: "disabled" });
    const dims = deriveIntegrationStatus(ctxFixture(), project, local, CAPABILITY, AGENT);
    expect(dims.desired_state).toBe("disabled");
    expect(dims.connectivity).toBe("connected");
    expect(dims.authentication).toBe("authenticated");
  });

  it("reports desired_state=not-selected when the capability was never configured", () => {
    const dims = deriveIntegrationStatus(ctxFixture(), { capabilities: {} }, { integrations: {} }, CAPABILITY, AGENT);
    expect(dims.desired_state).toBe("not-selected");
    expect(dims.binding_installation).toBe("unbound");
    expect(dims.connectivity).toBe("unknown");
    expect(dims.authentication).toBe("unknown");
  });

  it("flags a stale binding fingerprint as conformance=stale-fingerprint, matching the resolver's own block condition", () => {
    const binding = { ...goodBinding(), tool_mapping: { "read-work-item": ["get_issue", "search_issues"] } };
    const { project, local } = documents(binding);
    const dims = deriveIntegrationStatus(ctxFixture(), project, local, CAPABILITY, AGENT);
    expect(dims.conformance).toBe("stale-fingerprint");
    expect(dims.connectivity).toBe("connected");
    expect(dims.authentication).toBe("authenticated");
  });

  it("reports trust=custom-manual-review-required for a provider outside the catalog", () => {
    const binding = { ...goodBinding(), provider: "unlisted-vendor" };
    const { project, local } = documents(binding, { providers: ["unlisted-vendor"], custom: true });
    const dims = deriveIntegrationStatus(ctxFixture(), project, local, CAPABILITY, AGENT);
    expect(dims.trust).toBe("custom-manual-review-required");
  });
});
