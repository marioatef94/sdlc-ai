import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import {
  inferRepoRegistrationDefaults,
  knowledgePlacementChoices,
  prepareRepoRegistrations,
  repoTypeChoices,
  type RepoType,
} from "../../src/workspace/repo-registration.js";
import { cleanup, makePlainDir, makeRepo, snapshot } from "../helpers.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

function gitRepo(name: string): string {
  const root = makeRepo(); dirs.push(root);
  spawnSync("git", ["init", "-q", root], { shell: false });
  fs.writeFileSync(path.join(root, "README.md"), `# ${name}\n`);
  return root;
}

function workspaceDocuments() {
  return {
    project: {
      mode: "workspace",
      repo: { id: "control-repo" },
      workspace: { id: "platform", role: "root", repos: [] },
    },
    local: { repo_connections: {} },
  };
}

describe("shared workspace repo registration", () => {
  it("keeps target-repo recommended and exposes canonical reference-only placement", () => {
    expect(knowledgePlacementChoices.map((choice) => choice.value)).toEqual([
      "target-repo", "reference-only",
    ]);
    expect(knowledgePlacementChoices[0].label).toContain("Recommended");
    expect(knowledgePlacementChoices[0].label).toContain("Detailed knowledge");
    expect(knowledgePlacementChoices[1].label).toContain("Task-scoped read-only");
  });
  it("infers editable ID and display-name defaults from path-first input", () => {
    const control = makeRepo(); dirs.push(control);
    const defaults = inferRepoRegistrationDefaults(
      control,
      path.join("..", "Apollo-External_API"),
    );

    expect(defaults.id).toBe("apollo-external-api");
    expect(defaults.displayName).toBe("Apollo External API");
    expect(defaults.resolvedPath).toBe(path.resolve(control, "..", "Apollo-External_API"));
  });

  it.each(["relative", "absolute"] as const)("accepts a valid %s Git repo path", (kind) => {
    const control = makeRepo(); dirs.push(control);
    const source = gitRepo("Source");
    const docs = workspaceDocuments();
    const configuredPath = kind === "relative" ? path.relative(control, source) : source;

    const prepared = prepareRepoRegistrations(control, docs.project, docs.local, [{
      path: configuredPath,
      id: "source-service",
      displayName: "Source Service",
      repoType: "service",
      baseBranch: "release",
    }]);

    expect(prepared.registrations[0]?.canonicalPath).toBe(fs.realpathSync.native(source));
    expect(prepared.project.workspace.repos[0]).toEqual({
      id: "source-service",
      display_name: "Source Service",
      enabled: true,
      base_branch: "release",
      classification: {
        repo_type: "service",
        source: "human",
        status: "confirmed",
      },
      knowledge: {
        initialization_status: "registered",
        placement_policy: "target-repo",
      },
    });
    expect(JSON.stringify(prepared.project)).not.toContain(fs.realpathSync.native(source));
    expect(prepared.local.repo_connections["source-service"].path).toBe(fs.realpathSync.native(source));
  });

  it("rejects missing and non-Git paths with actionable zero-write errors", () => {
    const control = makeRepo(); dirs.push(control);
    const plain = makePlainDir(); dirs.push(plain);
    const docs = workspaceDocuments();
    const input = { id: "source-service", displayName: "Source Service", repoType: "service" as const };

    expect(() => prepareRepoRegistrations(control, docs.project, docs.local, [{
      ...input,
      path: path.join(control, "missing"),
    }])).toThrow(/path is missing/i);
    expect(() => prepareRepoRegistrations(control, docs.project, docs.local, [{
      ...input,
      path: plain,
    }])).toThrow(/not-git/i);
    expect(docs.project.workspace.repos).toEqual([]);
    expect(docs.local.repo_connections).toEqual({});
  });

  it("rejects duplicate repo IDs and duplicate canonical paths across a batch", () => {
    const control = makeRepo(); dirs.push(control);
    const first = gitRepo("First");
    const second = gitRepo("Second");
    const docs = workspaceDocuments();

    expect(() => prepareRepoRegistrations(control, docs.project, docs.local, [
      { path: first, id: "duplicate", displayName: "First", repoType: "service" },
      { path: second, id: "duplicate", displayName: "Second", repoType: "library" },
    ])).toThrow(/already registered/i);
    expect(() => prepareRepoRegistrations(control, docs.project, docs.local, [
      { path: first, id: "first", displayName: "First", repoType: "service" },
      { path: path.join(first, "."), id: "second", displayName: "Second", repoType: "library" },
    ])).toThrow(/canonical Git repo/i);
  });

  it("rejects invalid identifiers without silently normalizing the entered value", () => {
    const control = makeRepo(); dirs.push(control);
    const source = gitRepo("Source");
    const docs = workspaceDocuments();

    expect(() => prepareRepoRegistrations(control, docs.project, docs.local, [{
      path: source,
      id: "Source Service",
      displayName: "Source Service",
      repoType: "service",
    }])).toThrow(/lower-case kebab-case/i);
  });

  it("rejects invalid repo type, knowledge placement, and enabled values", () => {
    const control = makeRepo(); dirs.push(control);
    const source = gitRepo("Source");
    const docs = workspaceDocuments();
    const valid = {
      path: source,
      id: "source-service",
      displayName: "Source Service",
      repoType: "service" as const,
    };

    expect(() => prepareRepoRegistrations(control, docs.project, docs.local, [{
      ...valid,
      repoType: "unknown" as any,
    }])).toThrow(/unsupported repo type/i);
    expect(() => prepareRepoRegistrations(control, docs.project, docs.local, [{
      ...valid,
      knowledgePlacementPolicy: "somewhere" as any,
    }])).toThrow(/unsupported knowledge-placement policy/i);
    expect(() => prepareRepoRegistrations(control, docs.project, docs.local, [{
      ...valid,
      enabled: "yes" as any,
    }])).toThrow(/enabled state must be true or false/i);
    expect(docs.project.workspace.repos).toEqual([]);
    expect(docs.local.repo_connections).toEqual({});
  });

  it.each([
    ["api-gateway", "Gateway"],
    ["desktop-application", "Desktop"],
    ["cli-tooling", "CLI"],
  ] as const)("accepts and persists the new %s repo type", (repoType, displayName) => {
    const control = makeRepo(); dirs.push(control);
    const source = gitRepo(displayName);
    const docs = workspaceDocuments();

    const prepared = prepareRepoRegistrations(control, docs.project, docs.local, [{
      path: source,
      id: `source-${repoType}`,
      displayName,
      repoType: repoType as RepoType,
    }]);

    expect(prepared.project.workspace.repos[0]?.classification.repo_type).toBe(repoType);
  });

  it("does not modify or initialize registered repo source", () => {
    const control = makeRepo(); dirs.push(control);
    const source = gitRepo("Source");
    const before = snapshot(source);
    const docs = workspaceDocuments();

    prepareRepoRegistrations(control, docs.project, docs.local, [{
      path: source,
      id: "source-service",
      displayName: "Source Service",
      repoType: "service",
    }]);

    expect(snapshot(source)).toEqual(before);
    expect(fs.existsSync(path.join(source, ".poimen-project"))).toBe(false);
    expect(fs.existsSync(path.join(source, ".poimen-local"))).toBe(false);
  });

  it("uses a conservative UI vocabulary without changing the schema into an enum", () => {
    expect(repoTypeChoices.map((choice) => choice.value)).toEqual([
      "service",
      "api-gateway",
      "web-application",
      "mobile-application",
      "desktop-application",
      "cli-tooling",
      "library",
      "infrastructure",
      "design-system",
      "documentation",
      "monolith",
      "unspecified",
    ]);
    expect(Object.fromEntries(repoTypeChoices.map((choice) => [choice.value, choice.label]))).toMatchObject({
      service: "Backend service",
      "api-gateway": "API gateway",
      "desktop-application": "Desktop application",
      "cli-tooling": "CLI/tooling",
      infrastructure: "Infrastructure",
      "design-system": "Design system",
    });
  });
});
