import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import {
  inferRepositoryRegistrationDefaults,
  prepareRepositoryRegistrations,
  repositoryTypeChoices,
} from "../../src/workspace/repository-registration.js";
import { cleanup, makeRepo, snapshot } from "../helpers.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

function gitRepository(name: string): string {
  const root = makeRepo(); dirs.push(root);
  spawnSync("git", ["init", "-q", root], { shell: false });
  fs.writeFileSync(path.join(root, "README.md"), `# ${name}\n`);
  return root;
}

function workspaceDocuments() {
  return {
    project: {
      mode: "workspace",
      repository: { id: "control-repository" },
      workspace: { id: "platform", role: "root", repositories: [] },
    },
    local: { repository_connections: {} },
  };
}

describe("shared workspace repository registration", () => {
  it("infers editable ID and display-name defaults from path-first input", () => {
    const control = makeRepo(); dirs.push(control);
    const defaults = inferRepositoryRegistrationDefaults(
      control,
      path.join("..", "Apollo-External_API"),
    );

    expect(defaults.id).toBe("apollo-external-api");
    expect(defaults.displayName).toBe("Apollo External API");
    expect(defaults.resolvedPath).toBe(path.resolve(control, "..", "Apollo-External_API"));
  });

  it.each(["relative", "absolute"] as const)("accepts a valid %s Git repository path", (kind) => {
    const control = makeRepo(); dirs.push(control);
    const source = gitRepository("Source");
    const docs = workspaceDocuments();
    const configuredPath = kind === "relative" ? path.relative(control, source) : source;

    const prepared = prepareRepositoryRegistrations(control, docs.project, docs.local, [{
      path: configuredPath,
      id: "source-service",
      displayName: "Source Service",
      repositoryType: "service",
    }]);

    expect(prepared.registrations[0]?.canonicalPath).toBe(fs.realpathSync.native(source));
    expect(prepared.project.workspace.repositories[0]).toEqual({
      id: "source-service",
      display_name: "Source Service",
      enabled: true,
      classification: {
        repository_type: "service",
        source: "human",
        status: "confirmed",
      },
    });
    expect(JSON.stringify(prepared.project)).not.toContain(fs.realpathSync.native(source));
    expect(prepared.local.repository_connections["source-service"].path).toBe(fs.realpathSync.native(source));
  });

  it("rejects missing and non-Git paths with actionable zero-write errors", () => {
    const control = makeRepo(); dirs.push(control);
    const plain = makeRepo(); dirs.push(plain);
    const docs = workspaceDocuments();
    const input = { id: "source-service", displayName: "Source Service", repositoryType: "service" as const };

    expect(() => prepareRepositoryRegistrations(control, docs.project, docs.local, [{
      ...input,
      path: path.join(control, "missing"),
    }])).toThrow(/path is missing/i);
    expect(() => prepareRepositoryRegistrations(control, docs.project, docs.local, [{
      ...input,
      path: plain,
    }])).toThrow(/not-git/i);
    expect(docs.project.workspace.repositories).toEqual([]);
    expect(docs.local.repository_connections).toEqual({});
  });

  it("rejects duplicate repository IDs and duplicate canonical paths across a batch", () => {
    const control = makeRepo(); dirs.push(control);
    const first = gitRepository("First");
    const second = gitRepository("Second");
    const docs = workspaceDocuments();

    expect(() => prepareRepositoryRegistrations(control, docs.project, docs.local, [
      { path: first, id: "duplicate", displayName: "First", repositoryType: "service" },
      { path: second, id: "duplicate", displayName: "Second", repositoryType: "library" },
    ])).toThrow(/already registered/i);
    expect(() => prepareRepositoryRegistrations(control, docs.project, docs.local, [
      { path: first, id: "first", displayName: "First", repositoryType: "service" },
      { path: path.join(first, "."), id: "second", displayName: "Second", repositoryType: "library" },
    ])).toThrow(/canonical Git repository/i);
  });

  it("rejects invalid identifiers without silently normalizing the entered value", () => {
    const control = makeRepo(); dirs.push(control);
    const source = gitRepository("Source");
    const docs = workspaceDocuments();

    expect(() => prepareRepositoryRegistrations(control, docs.project, docs.local, [{
      path: source,
      id: "Source Service",
      displayName: "Source Service",
      repositoryType: "service",
    }])).toThrow(/lower-case kebab-case/i);
  });

  it("does not modify or initialize registered repository source", () => {
    const control = makeRepo(); dirs.push(control);
    const source = gitRepository("Source");
    const before = snapshot(source);
    const docs = workspaceDocuments();

    prepareRepositoryRegistrations(control, docs.project, docs.local, [{
      path: source,
      id: "source-service",
      displayName: "Source Service",
      repositoryType: "service",
    }]);

    expect(snapshot(source)).toEqual(before);
    expect(fs.existsSync(path.join(source, ".poimen-project"))).toBe(false);
    expect(fs.existsSync(path.join(source, ".poimen-local"))).toBe(false);
  });

  it("uses a conservative UI vocabulary without changing the schema into an enum", () => {
    expect(repositoryTypeChoices.map((choice) => choice.value)).toEqual([
      "service",
      "web-application",
      "mobile-application",
      "library",
      "infrastructure",
      "design-system",
      "documentation",
      "monolith",
      "unspecified",
    ]);
  });
});
