import { describe, expect, it, afterEach } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { cleanup, makeFrameworkFixture } from "../helpers.js";
import { loadFramework } from "../../src/config/framework-loader.js";
import { SchemaValidator } from "../../src/validation/schema-validator.js";
import { validateRoleReferences, validateProjectRoleCatalog } from "../../src/validation/semantic-validator.js";
import { selectRoles, recordRoleSelection } from "../../src/context/role-selector.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) cleanup(dirs.pop()!);
});

const CORE_ROLES = ["requirements-analyst", "repo-analyst", "solution-architect", "senior-engineer", "test-engineer", "independent-reviewer"];

describe("role catalog validation", () => {
  it("the real global role catalog is schema-valid and reference-valid", () => {
    const ctx = loadFramework();
    const schemas = new SchemaValidator(ctx);
    schemas.assertValid("roles-catalog.schema.json", { catalog_version: 1, roles: ctx.roleCatalog }, "framework/roles/catalog.yaml");
    expect(() => validateRoleReferences(ctx)).not.toThrow();
    expect(Object.keys(ctx.roleCatalog).sort()).toEqual(
      [...CORE_ROLES, "security-reviewer", "ui-ux-designer", "code-reviewer", "architecture-reviewer", "test-reviewer"].sort(),
    );
    for (const id of CORE_ROLES) {
      expect(ctx.roleCatalog[id]).toMatchObject({ type: "core", binding: "required" });
    }
    for (const id of ["ui-ux-designer", "security-reviewer", "code-reviewer", "architecture-reviewer", "test-reviewer"]) {
      expect(ctx.roleCatalog[id]).toMatchObject({ type: "specialist", binding: "additive" });
      expect(ctx.roleCatalog[id]!.activation_conditions.length).toBeGreaterThan(0);
    }
  });

  it("schema rejects an invalid type, invalid binding, and a missing mandatory field", () => {
    const ctx = loadFramework();
    const schemas = new SchemaValidator(ctx);
    const base = ctx.roleCatalog["senior-engineer"]!;
    expect(schemas.isValid("roles-catalog.schema.json", { catalog_version: 1, roles: { x: { ...base, type: "made-up" } } })).toBe(false);
    expect(schemas.isValid("roles-catalog.schema.json", { catalog_version: 1, roles: { x: { ...base, binding: "sometimes" } } })).toBe(false);
    const { maintainer, ...missingMaintainer } = base;
    expect(schemas.isValid("roles-catalog.schema.json", { catalog_version: 1, roles: { x: missingMaintainer } })).toBe(false);
  });

  it("a missing role contract file fails reference validation before any write", () => {
    const { packageRoot, ctx } = makeFrameworkFixture((dir) => {
      fs.rmSync(path.join(dir, "framework/roles/repo-analyst.md"));
    });
    dirs.push(packageRoot);
    expect(() => validateRoleReferences(ctx)).toThrow(/role-contract-resolution: missing roles\/repo-analyst\.md/);
  });

  it("a duplicate contract_path within the catalog is rejected", () => {
    const ctx = loadFramework();
    const mutated = { ...ctx, roleCatalog: { ...ctx.roleCatalog, "senior-engineer": { ...ctx.roleCatalog["senior-engineer"]!, contract_path: "repo-analyst.md" } } };
    expect(() => validateRoleReferences(mutated)).toThrow(/contract_path "repo-analyst\.md" is used by both/);
  });

  it("an unknown workflow reference is rejected", () => {
    const ctx = loadFramework();
    const mutated = { ...ctx, roleCatalog: { ...ctx.roleCatalog, "ui-ux-designer": { ...ctx.roleCatalog["ui-ux-designer"]!, applicable_workflows: ["made-up-workflow"] } } };
    expect(() => validateRoleReferences(mutated)).toThrow(/role-workflow-membership: role "ui-ux-designer" references unknown workflow "made-up-workflow"/);
  });

  it("a project role catalog cannot replace a mandatory core role", () => {
    const ctx = loadFramework();
    expect(() =>
      validateProjectRoleCatalog(ctx, { catalog_version: 1, roles: { "senior-engineer": { id: "senior-engineer", type: "specialist", binding: "additive", applicable_workflows: ["implementation"] } } }),
    ).toThrow(/role-core-immutability: project role catalog cannot replace mandatory core role "senior-engineer"/);
  });

  it("a project role catalog accepts a valid additive custom role", () => {
    const ctx = loadFramework();
    expect(() =>
      validateProjectRoleCatalog(ctx, { catalog_version: 1, roles: { "data-migration-reviewer": { id: "data-migration-reviewer", type: "specialist", binding: "additive", applicable_workflows: ["plan", "reviewer"] } } }),
    ).not.toThrow();
  });

  it("a non-core role cannot be marked binding: required", () => {
    const ctx = loadFramework();
    expect(() =>
      validateProjectRoleCatalog(ctx, { catalog_version: 1, roles: { "custom-role": { id: "custom-role", type: "specialist", binding: "required", applicable_workflows: ["plan"] } } }),
    ).toThrow(/role-invalid-binding: non-core role "custom-role" cannot be binding: required/);
  });

  it("duplicate ids and unknown workflow references in a project catalog are rejected", () => {
    const ctx = loadFramework();
    expect(() =>
      validateProjectRoleCatalog(ctx, {
        catalog_version: 1,
        roles: {
          a: { id: "custom-role", type: "specialist", binding: "additive", applicable_workflows: ["plan"] },
          b: { id: "custom-role", type: "specialist", binding: "additive", applicable_workflows: ["plan"] },
        },
      }),
    ).toThrow(/role-duplicate-id: duplicate project role id "custom-role"/);
    expect(() =>
      validateProjectRoleCatalog(ctx, { catalog_version: 1, roles: { c: { id: "custom-role-2", type: "specialist", binding: "additive", applicable_workflows: ["made-up"] } } }),
    ).toThrow(/project-role-membership: role "custom-role-2" references unknown workflow "made-up"/);
  });

  it("the legacy repository-analyst id is flagged as a deprecated alias, not silently accepted", () => {
    const ctx = loadFramework();
    expect(() =>
      validateProjectRoleCatalog(ctx, { catalog_version: 1, roles: { "repository-analyst": { id: "repository-analyst", type: "specialist", binding: "additive", applicable_workflows: ["analysis"] } } }),
    ).toThrow(/role-legacy-alias: "repository-analyst" is deprecated — treat as "repo-analyst"/);
  });
});

describe("deterministic role selection", () => {
  const ctx = loadFramework();
  const now = "2026-08-04T12:00:00.000Z";

  it("core roles are always selected for their bound phase regardless of topics or paths", () => {
    const selection = selectRoles(ctx, "plan", [], [], [], now);
    expect(selection).toEqual([{ role_id: "solution-architect", binding: "required", phase: "plan", selection_reasons: ["core:required-for-phase"], resolved_at: now }]);
  });

  it("ui-ux-designer is never auto-activated by topics or paths — Poimen no longer routes specialists by trigger", () => {
    const noMatch = selectRoles(ctx, "plan", ["billing"], ["src/payments/service.ts"], [], now);
    expect(noMatch.find((r) => r.role_id === "ui-ux-designer")).toBeUndefined();

    const topicIgnored = selectRoles(ctx, "plan", ["accessibility"], [], [], now);
    expect(topicIgnored.find((r) => r.role_id === "ui-ux-designer")).toBeUndefined();

    const pathIgnored = selectRoles(ctx, "reviewer", [], ["web/components/Button.tsx"], [], now);
    expect(pathIgnored.find((r) => r.role_id === "ui-ux-designer")).toBeUndefined();

    const explicit = selectRoles(ctx, "plan", ["accessibility"], ["web/components/Button.tsx"], ["ui-ux-designer"], now);
    expect(explicit.find((r) => r.role_id === "ui-ux-designer")).toMatchObject({ binding: "additive", selection_reasons: ["explicit-selection"] });
  });

  it("ui-ux-designer is never selected for a workflow it is not bound to, even with explicit selection", () => {
    const selection = selectRoles(ctx, "testing", ["ui", "accessibility"], ["web/components/Button.tsx"], ["ui-ux-designer"], now);
    expect(selection.find((r) => r.role_id === "ui-ux-designer")).toBeUndefined();
  });

  it("security-reviewer is never auto-activated by security-sensitive topics or paths — only explicit selection activates it", () => {
    const topicIgnored = selectRoles(ctx, "analysis", ["authorization"], [], [], now);
    expect(topicIgnored.find((r) => r.role_id === "security-reviewer")).toBeUndefined();

    const pathIgnored = selectRoles(ctx, "testing", [], ["src/auth/session.ts"], [], now);
    expect(pathIgnored.find((r) => r.role_id === "security-reviewer")).toBeUndefined();
  });

  it("explicit selection activates a specialist role with no topic/path match", () => {
    const selection = selectRoles(ctx, "reviewer", [], [], ["security-reviewer"], now);
    expect(selection.find((r) => r.role_id === "security-reviewer")?.selection_reasons).toContain("explicit-selection");
  });

  for (const id of ["code-reviewer", "architecture-reviewer", "test-reviewer"]) {
    it(`${id} is never auto-activated by topics or paths and activates only by explicit selection`, () => {
      const noMatch = selectRoles(ctx, "reviewer", ["architecture", "testing"], ["src/anything.ts"], [], now);
      expect(noMatch.find((r) => r.role_id === id)).toBeUndefined();

      const selection = selectRoles(ctx, "reviewer", [], [], [id], now);
      expect(selection.find((r) => r.role_id === id)?.selection_reasons).toContain("explicit-selection");
    });
  }

  it("records the selected roles and reasons into the task manifest without loading every role", () => {
    const manifest = { task: { id: "t" } };
    const selection = selectRoles(ctx, "reviewer", ["auth"], [], ["security-reviewer"], now);
    const persisted = recordRoleSelection(manifest, selection);
    expect(persisted.roles.selected.map((r: any) => r.role_id).sort()).toEqual(["independent-reviewer", "security-reviewer"].sort());
    const schemas = new SchemaValidator(ctx);
    expect(schemas.isValid("task-manifest.schema.json", { ...requiredManifestShape(), roles: persisted.roles })).toBe(true);
  });
});

function requiredManifestShape() {
  return parseYaml(loadFramework().readText("templates/task-manifest.yaml"));
}
