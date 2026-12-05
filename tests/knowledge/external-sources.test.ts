import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { stringify as stringifyYaml } from "yaml";
import { runKnowledgeSourcesCommand } from "../../src/commands/knowledge-sources-command.js";
import { loadFramework } from "../../src/config/framework-loader.js";
import { effectiveReadiness, resolveCapability, type CapabilityConnection } from "../../src/integrations/capability-resolution.js";
import { externalSourceProblems, selectExternalSources } from "../../src/knowledge/external-sources.js";
import { SchemaValidator } from "../../src/validation/schema-validator.js";
import { validateProjectMembership } from "../../src/validation/semantic-validator.js";

const roots: string[] = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop()!, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });

const atlassian: CapabilityConnection = {
  provider: "atlassian", display_name: "Atlassian", enabled: true, activation: "on-demand",
  capabilities: ["issue-tracker", "documentation-knowledge"], allowed_agents: ["claude-code"],
  permissions: { "read-work-item": "allowed", "read-documentation": "allowed" },
  fallback: { type: "pasted-content", description: "Paste source content." },
};

function source(id: string, repos: string[], authority = "intended-behavior", extra: Record<string, unknown> = {}) {
  return {
    id, title: id, connection: "atlassian", capability: "documentation-knowledge",
    locator: `https://example.atlassian.net/wiki/spaces/x/pages/${id.length}`, native_id: String(id.length),
    role: authority === "dated-evidence" ? "implementation-snapshot" : authority === "reference" ? "reference" : "requirements",
    authority, repos, ...extra,
  };
}

function project(sources: unknown[]) {
  return {
    repo: { id: "control" },
    ai_agents: { "claude-code": { enabled: true } },
    workspace: { id: "ws", role: "root", repos: [
      { id: "gateway-api", enabled: true },
      { id: "gateway-ui", enabled: true },
      { id: "landing-api", enabled: true },
      { id: "retired", enabled: false },
    ] },
    integrations: { connections: { atlassian } },
    external_sources: sources,
  };
}

describe("external source selection", () => {
  const sources = [
    source("gw-requirements", ["gateway-api", "gateway-ui"]),
    source("gw-status", ["gateway-api", "gateway-ui"], "dated-evidence"),
    source("platform-vision", ["*"], "reference"),
  ];

  it("applies repository-scoped sources only to their repositories", () => {
    const selection = selectExternalSources(project(sources), ["gateway-api"]);
    expect(selection.selected.map((entry) => entry.id)).toEqual(["gw-requirements", "gw-status", "platform-vision"]);
    expect(selection.selected.find((entry) => entry.id === "gw-status")).toMatchObject({ freshness: "reverify-against-repository", scope: "repository" });
    expect(selection.selected.find((entry) => entry.id === "gw-requirements")).toMatchObject({ freshness: "live-retrieval-required", authority: "intended-behavior" });
  });

  it("gives an unrelated repository only workspace-wide reference sources", () => {
    const selection = selectExternalSources(project(sources), ["landing-api"]);
    expect(selection.selected.map((entry) => [entry.id, entry.authority, entry.scope])).toEqual([["platform-vision", "reference", "workspace"]]);
    expect(selection.excluded.map((entry) => entry.id)).toEqual(["gw-requirements", "gw-status"]);
  });

  it("never selects sources for disabled or unregistered repositories", () => {
    expect(selectExternalSources(project(sources), ["retired", "unknown"]).selected).toEqual([]);
  });
});

describe("external source validation", () => {
  const ctx = loadFramework();

  it("accepts a well-formed registry in the project schema and semantic validation", () => {
    const doc = project([source("gw-requirements", ["gateway-api"], "intended-behavior", { recorded: { recorded_at: "2026-09-28T00:00:00Z", last_modified: "2026-08-30", version: null } })]);
    expect(externalSourceProblems(doc)).toEqual([]);
    expect(() => validateProjectMembership(ctx, doc)).not.toThrow();
  });

  it("rejects unknown connections, unadvertised capabilities, unregistered repositories, and duplicates", () => {
    const doc = project([
      source("dup", ["gateway-api"]),
      source("dup", ["nowhere"]),
      { ...source("wrong-connection", ["gateway-api"]), connection: "notion" },
      { ...source("wrong-capability", ["gateway-api"]), capability: "design" },
      source("mixed-scope", ["*", "gateway-api"]),
    ]);
    const problems = externalSourceProblems(doc).join("\n");
    expect(problems).toContain("duplicate external source id \"dup\"");
    expect(problems).toContain("unregistered repository \"nowhere\"");
    expect(problems).toContain("unknown connection \"notion\"");
    expect(problems).toContain("does not advertise \"design\"");
    expect(problems).toContain("combines \"*\" with explicit repositories");
  });

  it("rejects a non-https locator and an unknown authority at the schema layer", () => {
    const validator = new SchemaValidator(ctx);
    const base = {
      schema_version: 1, poimen: { framework_version: "0.1.0" }, namespace: { id: "poimen", display_name: "Poimen" }, mode: "workspace",
      repo: { id: "control" }, workspace: { id: "ws", role: "root", repos: [] }, onboarding: { status: "configured", configured_at: "2026-09-28T00:00:00Z", initialized_at: null, knowledge_status: "absent" },
      ai_agents: {}, profiles: { enabled: [] }, environment_policy: {},
    };
    expect(() => validator.assertValid("project.schema.json", { ...base, external_sources: [source("ok", ["gateway-api"])] }, "project.yaml")).not.toThrow();
    expect(() => validator.assertValid("project.schema.json", { ...base, external_sources: [{ ...source("bad", ["gateway-api"]), locator: "http://insecure" }] }, "project.yaml")).toThrow();
    expect(() => validator.assertValid("project.schema.json", { ...base, external_sources: [{ ...source("bad", ["gateway-api"]), authority: "gospel" }] }, "project.yaml")).toThrow();
  });
});

describe("per-capability readiness", () => {
  const local = { integration_readiness: { atlassian: { agents: { "claude-code": {
    status: "configured" as const, verified_at: null, evidence: "partial",
    capabilities: {
      "documentation-knowledge": { status: "verified" as const, verified_at: "2026-09-28T00:00:00Z", evidence: "page read" },
      "issue-tracker": { status: "unavailable" as const, verified_at: "2026-09-28T00:00:00Z", evidence: "403" },
    },
  } } } } };
  const proj = { integrations: { connections: { atlassian } } };

  it("uses the capability record when present and the connection status otherwise", () => {
    expect(effectiveReadiness(local, "atlassian", "claude-code", "documentation-knowledge")).toBe("verified");
    expect(effectiveReadiness(local, "atlassian", "claude-code", "issue-tracker")).toBe("unavailable");
    expect(effectiveReadiness(local, "atlassian", "claude-code", "design")).toBe("configured");
    expect(effectiveReadiness(local, "atlassian", "codex", "issue-tracker")).toBe("pending");
  });

  it("resolves documentation while reporting the unavailable issue tracker honestly", () => {
    expect(resolveCapability({ request: { capability: "documentation-knowledge", operations: ["read-documentation"], reason: "doc" }, agentId: "claude-code", project: proj, local }))
      .toMatchObject({ status: "resolved", connection: "atlassian" });
    const tracker = resolveCapability({ request: { capability: "issue-tracker", operations: ["read-work-item"], reason: "key" }, agentId: "claude-code", project: proj, local });
    expect(tracker.status).toBe("fallback");
  });
});

describe("poimen knowledge sources", () => {
  function workspace() {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-sources-")); roots.push(parent);
    const control = path.join(parent, "control");
    const member = path.join(parent, "gateway-api");
    for (const dir of [control, member]) { fs.mkdirSync(dir, { recursive: true }); execFileSync("git", ["init", "--quiet"], { cwd: dir }); }
    execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "--allow-empty", "-m", "init", "--quiet"], { cwd: member });
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: member, encoding: "utf8" }).trim();
    const write = (relative: string, content: string) => { const file = path.join(control, relative); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
    write(".acme/manifest.yaml", `schema_version: 1
engine: { id: poimen, cli_package: poimen-cli-local, cli_version: 0.1.0, framework_version: 0.1.0 }
namespace: { id: acme, display_name: Acme, locked: true }
paths: { runtime: .acme, project: .acme-project, local: .acme-local, tasks: .acme-local/tasks }
commands: { skill_prefix: acme }
identity:
  mode: workspace
  repo: { id: control }
  workspace: { id: ws, role: root }
`);
    const doc = project([
      source("gw-requirements", ["gateway-api", "gateway-ui"]),
      source("gw-status", ["gateway-api"], "dated-evidence", { recorded: { recorded_at: "2026-09-28T00:00:00Z", evidence_commits: { "gateway-api": head.slice(0, 7), "gateway-ui": "abcdef1" } } }),
    ]);
    write(".acme-project/project.yaml", stringifyYaml(doc));
    write(".acme-local/config.yaml", stringifyYaml({ repo_connections: { "gateway-api": { path: member } } }));
    return control;
  }

  function run(root: string, repositoryId?: string) {
    const output: string[] = [];
    const exitCode = runKnowledgeSourcesCommand(root, { repositoryId, all: !repositoryId, json: true }, { out: (line) => output.push(line) });
    return { exitCode, result: JSON.parse(output.join("\n")) };
  }

  it("reports scoped sources, readiness, and dated-evidence commit drift without contacting providers", () => {
    const control = workspace();
    const { exitCode, result } = run(control, "gateway-api");
    expect(exitCode).toBe(0);
    const repo = result.repositories[0];
    expect(repo.sources.map((entry: any) => entry.id)).toEqual(["gw-requirements", "gw-status"]);
    expect(repo.sources[0].readiness).toEqual({ "claude-code": "pending" });
    const checks = repo.sources[1].evidence_commits;
    expect(checks.find((check: any) => check.repo_id === "gateway-api").state).toBe("same-commit");
    expect(checks.find((check: any) => check.repo_id === "gateway-ui").state).toBe("unavailable");
  });

  it("reports no gateway sources for an unrelated repository", () => {
    const { result } = run(workspace(), "landing-api");
    expect(result.repositories[0].sources).toEqual([]);
    expect(result.repositories[0].excluded.map((entry: any) => entry.id)).toEqual(["gw-requirements", "gw-status"]);
  });

  it("rejects an unregistered repository", () => {
    expect(() => run(workspace(), "unknown-repo")).toThrow();
  });
});
