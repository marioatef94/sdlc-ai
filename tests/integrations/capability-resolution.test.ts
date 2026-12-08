import { describe, expect, it } from "../test-api.js";
import {
  discoverCapabilityRequests,
  freezePhaseCapabilityContext,
  recordCapabilityUsage,
  resolveCapability,
  type CapabilityConnection,
} from "../../src/integrations/capability-resolution.js";

const connection = (provider: string, capabilities = ["issue-tracker"], agents = ["claude-code", "codex"]): CapabilityConnection => ({
  provider, display_name: provider, enabled: true, activation: "on-demand", capabilities, allowed_agents: agents,
  permissions: { "read-work-item": "allowed", "read-design": "allowed", "run-test": "approval-required" },
  fallback: { type: "pasted-content", description: "Paste source content." },
});

const project = (connections: Record<string, CapabilityConnection>, preferences: any = {}) => ({
  integrations: { connections, capability_preferences: preferences },
});
const local = (states: Record<string, Record<string, string>>) => ({ integration_readiness: Object.fromEntries(
  Object.entries(states).map(([id, agents]) => [id, { agents: Object.fromEntries(Object.entries(agents).map(([agent, status]) => [agent, { status, verified_at: status === "verified" ? "2026-09-01T00:00:00Z" : null, evidence: status }])) }]),
) as any });
const request = { capability: "issue-tracker", operations: ["read-work-item"], reason: "primary source" };

describe("capability discovery", () => {
  it("discovers issue tracking from a Jira-style ID", () => expect(discoverCapabilityRequests({ phase: "requirements", commandInput: "IGNITE-123" })).toEqual([
    expect.objectContaining({ capability: "issue-tracker", operations: ["read-work-item"] }),
  ]));

  it("adds design when task evidence contains a Figma link", () => {
    const found = discoverCapabilityRequests({ phase: "requirements", commandInput: "IGNITE-123", taskText: "See https://figma.com/file/abc" });
    expect(found.map((item) => item.capability)).toEqual(["issue-tracker", "design"]);
  });

  it("does not request design for an unrelated backend task", () => {
    expect(discoverCapabilityRequests({ phase: "analysis", taskText: "Refactor the queue consumer backend" })).toEqual([]);
  });

  const catalog: any = {
    design: { phase_affinity: { testing: "contextual" } },
    "browser-testing": { phase_affinity: { testing: "high" } },
    cloud: { phase_affinity: { analysis: "contextual", testing: "contextual" } },
    observability: { phase_affinity: { analysis: "contextual", testing: "contextual" } },
    "documentation-knowledge": { phase_affinity: { requirements: "contextual", analysis: "contextual" } },
    "source-control": { phase_affinity: { requirements: "contextual", review: "contextual" } },
  };

  it("requests browser testing and design only for justified UI testing", () => {
    const found = discoverCapabilityRequests({ phase: "testing", approvedPlanText: "Verify the frontend screen against the design mockup", capabilityCatalog: catalog });
    expect(found.map((item) => item.capability)).toEqual(["design", "browser-testing"]);
  });

  it("uses catalog affinity to discover cloud and observability outside testing", () => {
    const found = discoverCapabilityRequests({ phase: "analysis", taskText: "Investigate Lambda runtime logs", capabilityCatalog: catalog });
    expect(found.map((item) => item.capability)).toEqual(["cloud", "observability"]);
  });

  it("discovers documentation outside testing", () => {
    const found = discoverCapabilityRequests({ phase: "requirements", taskText: "Read the internal documentation and knowledge base", capabilityCatalog: catalog });
    expect(found.map((item) => item.capability)).toContain("documentation-knowledge");
  });

  it("uses source-control task signals through catalog affinity", () => {
    const found = discoverCapabilityRequests({ phase: "review", taskText: "Review the pull request checks", capabilityCatalog: catalog });
    expect(found.map((item) => item.capability)).toContain("source-control");
  });

  it("treats explicit source URLs as stronger than phase affinity", () => {
    expect(discoverCapabilityRequests({ phase: "plan", taskText: "See https://figma.com/file/abc", capabilityCatalog: catalog })
      .map((item) => item.capability)).toContain("design");
    expect(discoverCapabilityRequests({ phase: "implementation", taskText: "See https://github.com/acme/repo/pull/1", capabilityCatalog: catalog })
      .map((item) => item.capability)).toContain("source-control");
  });

  it.each(["utf-8", "PG-001", "step-3", "iso-8601", "sha-256", "UTF-8", "SHA-256", "ISO-8601", "RFC-7231", "AES-256", "HTTP-2"])("does not treat %s as a work-item key", (text) => {
    expect(discoverCapabilityRequests({ phase: "requirements", taskText: text })).toEqual([]);
  });

  it("still discovers a genuine multi-digit work-item key", () => {
    expect(discoverCapabilityRequests({ phase: "requirements", taskText: "Implement IGNITE-123" }))
      .toEqual([expect.objectContaining({ capability: "issue-tracker" })]);
  });
});

describe("capability resolution", () => {
  const connections = { "corporate-jira": connection("atlassian"), "client-jira": connection("atlassian"), "github-issues": connection("github") };
  const allReady = local({ "corporate-jira": { codex: "verified", "claude-code": "verified" }, "client-jira": { codex: "verified" }, "github-issues": { codex: "verified" } });

  it("keeps provider and connection identity distinct and supports two Atlassian connections", () => {
    const result = resolveCapability({ request: { ...request, explicitConnection: "client-jira" }, agentId: "codex", project: project(connections), local: allReady });
    expect(result).toMatchObject({ status: "resolved", connection: "client-jira", provider: "atlassian" });
  });

  it("gives explicit source precedence", () => {
    const result = resolveCapability({ request: { ...request, explicitConnection: "github-issues" }, agentId: "codex", project: project(connections, { "issue-tracker": { default_connection: "corporate-jira" } }), local: allReady });
    expect(result).toMatchObject({ status: "resolved", connection: "github-issues", precedence: "explicit-source" });
  });

  it("gives task override precedence over project default", () => {
    const result = resolveCapability({ request, agentId: "codex", taskOverrides: { "issue-tracker": "client-jira" }, project: project(connections, { "issue-tracker": { default_connection: "corporate-jira" } }), local: allReady });
    expect(result).toMatchObject({ status: "resolved", connection: "client-jira", precedence: "task-override" });
  });

  it("uses per-agent preference before project default", () => {
    const prefs = { "issue-tracker": { default_connection: "corporate-jira", agents: { codex: { connection: "github-issues" } } } };
    expect(resolveCapability({ request, agentId: "codex", project: project(connections, prefs), local: allReady })).toMatchObject({ status: "resolved", connection: "github-issues", precedence: "agent-preference" });
  });

  it("uses project default", () => expect(resolveCapability({ request, agentId: "codex", project: project(connections, { "issue-tracker": { default_connection: "corporate-jira" } }), local: allReady })).toMatchObject({ status: "resolved", connection: "corporate-jira", precedence: "project-preference" }));

  it("automatically resolves the only eligible ready connection", () => expect(resolveCapability({ request, agentId: "claude-code", project: project(connections), local: allReady })).toMatchObject({ status: "resolved", connection: "corporate-jira", precedence: "single-eligible-ready" }));

  it("requires human choice when multiple ready connections remain", () => expect(resolveCapability({ request, agentId: "codex", project: project(connections), local: allReady })).toMatchObject({ status: "ambiguous", eligible_connections: ["client-jira", "corporate-jira", "github-issues"] }));

  it("excludes disabled connections", () => {
    const disabled = { ...connections, "corporate-jira": { ...connections["corporate-jira"], enabled: false } };
    expect(resolveCapability({ request, agentId: "claude-code", project: project(disabled), local: allReady })).toMatchObject({ status: "fallback" });
  });

  it.each([
    ["explicit", { request: { ...request, explicitConnection: "disabled" } }],
    ["task override", { taskOverrides: { "issue-tracker": "disabled" } }],
    ["agent preference", { taskPreferences: { "issue-tracker": "disabled" } }],
    ["project default", { projectPreferences: { "issue-tracker": { default_connection: "disabled" } } }],
  ])("does not fall through when an ineligible %s names a connection", (_label, variant: any) => {
    const named = { disabled: { ...connection("atlassian"), enabled: false }, ready: connection("github") };
    const result = resolveCapability({
      request: variant.request ?? request,
      agentId: "codex",
      taskOverrides: variant.taskOverrides,
      taskPreferences: variant.taskPreferences,
      project: project(named, variant.projectPreferences),
      local: local({ disabled: { codex: "verified" }, ready: { codex: "verified" } }),
    });
    expect(result).toMatchObject({ status: "unavailable" });
    expect((result as any).reason).toMatch(/disabled.*disabled/i);
  });

  it("rejects prohibited operations", () => {
    const prohibited = { jira: { ...connection("atlassian"), permissions: { "read-work-item": "prohibited" as const } } };
    expect(resolveCapability({ request, agentId: "codex", project: project(prohibited), local: local({ jira: { codex: "verified" } }) })).toMatchObject({ status: "fallback" });
  });

  it("allows manual-only only through explicit source or task override", () => {
    const manual = { jira: { ...connection("atlassian"), activation: "manual-only" as const } };
    const ready = local({ jira: { codex: "verified" } });
    expect(resolveCapability({ request, agentId: "codex", project: project(manual), local: ready })).toMatchObject({ status: "fallback" });
    expect(resolveCapability({ request: { ...request, explicitConnection: "jira" }, agentId: "codex", project: project(manual), local: ready })).toMatchObject({ status: "resolved", connection: "jira" });
    expect(resolveCapability({ request, agentId: "codex", taskOverrides: { "issue-tracker": "jira" }, project: project(manual), local: ready })).toMatchObject({ status: "resolved", connection: "jira" });
  });

  it("surfaces approval-required operations on a resolved result", () => {
    const approval = { jira: { ...connection("atlassian"), permissions: { "read-work-item": "approval-required" as const } } };
    expect(resolveCapability({ request, agentId: "codex", project: project(approval), local: local({ jira: { codex: "verified" } }) })).toMatchObject({ status: "resolved", approval_required: ["read-work-item"] });
  });

  it("does not use a disabled connection's fallback", () => {
    const disabled = { disabled: { ...connection("atlassian"), enabled: false, fallback: { type: "bad", description: "disabled" } } };
    expect(resolveCapability({ request, agentId: "codex", project: project(disabled), local: local({ disabled: { codex: "verified" } }) })).toMatchObject({ status: "unavailable" });
  });

  it("distinguishes not-allowed from per-agent unavailability through eligibility", () => {
    const restricted = { one: connection("atlassian", ["issue-tracker"], ["claude-code"]) };
    expect(resolveCapability({ request, agentId: "codex", project: project(restricted), local: local({ one: { codex: "verified" } }) }).status).toBe("unavailable");
    expect(resolveCapability({ request, agentId: "claude-code", project: project(restricted), local: local({ one: { "claude-code": "unavailable" } }) }).status).toBe("fallback");
  });

  it("allows different agents to resolve different providers", () => {
    const designs = { figma: connection("figma", ["design"]), "claude-design": connection("claude", ["design"], ["claude-code"]) };
    const prefs = { design: { agents: { "claude-code": { connection: "claude-design" }, codex: { connection: "figma" } } } };
    const ready = local({ figma: { codex: "verified" }, "claude-design": { "claude-code": "verified" } });
    const design = { capability: "design", operations: ["read-design"], reason: "design reference" };
    expect(resolveCapability({ request: design, agentId: "claude-code", project: project(designs, prefs), local: ready })).toMatchObject({ status: "resolved", connection: "claude-design" });
    expect(resolveCapability({ request: design, agentId: "codex", project: project(designs, prefs), local: ready })).toMatchObject({ status: "resolved", connection: "figma" });
  });

  it("uses declared fallback without upgrading pending readiness", () => expect(resolveCapability({ request, agentId: "codex", project: project({ jira: connection("atlassian") }), local: local({ jira: { codex: "pending" } }) })).toMatchObject({ status: "fallback", connection: undefined }));
});

describe("phase capability evidence", () => {
  it("freezes resolution and does not mutate it when project preferences later change", () => {
    const resolved: any = { status: "resolved", capability: "issue-tracker", connection: "corporate-jira", provider: "atlassian", agent: "codex", precedence: "project-preference" };
    const context = freezePhaseCapabilityContext("analysis", "codex", [request], [resolved], "2026-09-01T00:00:00Z");
    expect(context.resolution["issue-tracker"]!.connection).toBe("corporate-jira");
    expect(() => (context as any).phase = "testing").toThrow();
    expect(() => (context.resolution["issue-tracker"] as any).connection = "client-jira").toThrow();
  });

  it("keeps the returned context deeply frozen after usage is recorded", () => {
    const resolved: any = { status: "resolved", capability: "issue-tracker", connection: "corporate-jira", provider: "atlassian", agent: "codex", precedence: "explicit-source" };
    const context = freezePhaseCapabilityContext("analysis", "codex", [request], [resolved], "2026-09-01T00:00:00Z");
    const used = recordCapabilityUsage(context, { capability: "issue-tracker", connection: "corporate-jira", executed: true, evidence_ref: "artifact:test" });
    expect(() => (used.usage[0] as any).connection = "client-jira").toThrow();
    expect(Object.isFrozen(used)).toBe(true);
  });

  it("keeps discovered and resolved distinct", () => {
    const context = freezePhaseCapabilityContext("analysis", "codex", [request], [], "2026-09-01T00:00:00Z");
    expect(context.requests).toHaveLength(1);
    expect(context.resolution).toEqual({});
  });

  it("requires executed evidence before recording used", () => {
    const resolved: any = { status: "resolved", capability: "issue-tracker", connection: "corporate-jira", provider: "atlassian", agent: "codex", precedence: "project-preference" };
    const context = freezePhaseCapabilityContext("requirements", "codex", [request], [resolved], "2026-09-01T00:00:00Z");
    expect(() => recordCapabilityUsage(context, { capability: "issue-tracker", connection: "corporate-jira", evidence_ref: "", executed: true })).toThrow(/executed evidence/);
    expect(recordCapabilityUsage(context, { capability: "issue-tracker", connection: "corporate-jira", evidence_ref: "evidence/jira.json", executed: true }).usage).toHaveLength(1);
  });

  it("rejects usage from a connection outside the frozen resolution", () => {
    const resolved: any = { status: "resolved", capability: "issue-tracker", connection: "corporate-jira", provider: "atlassian", agent: "codex", precedence: "project-preference" };
    const context = freezePhaseCapabilityContext("requirements", "codex", [request], [resolved], "2026-09-01T00:00:00Z");
    expect(() => recordCapabilityUsage(context, { capability: "issue-tracker", connection: "client-jira", evidence_ref: "evidence/x", executed: true })).toThrow(/frozen/);
  });
});
