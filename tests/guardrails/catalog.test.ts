import * as fs from "node:fs";
import * as path from "node:path";
import { describe, it, expect, afterAll } from "../test-api.js";
import { parse as parseYaml } from "yaml";
import { makeFrameworkFixture, cleanup, FRAMEWORK_SRC } from "../helpers.js";
import { createFrameworkAssetContext } from "../../src/framework/asset-context.js";
import { loadGuardrailCatalog, resolveRules } from "../../src/guardrails/catalog.js";
import { SchemaValidator } from "../../src/validation/schema-validator.js";
import { CliError } from "../../src/types/index.js";

const ALL_IDS = Array.from({ length: 18 }, (_, i) => `PG-${String(i + 1).padStart(3, "0")}`);
const KERNEL_IDS = ["PG-001", "PG-003", "PG-004", "PG-005", "PG-007", "PG-008", "PG-012", "PG-013", "PG-014", "PG-017"];

const CATEGORY_ASSIGNMENT: Record<string, string[]> = {
  core: KERNEL_IDS,
  "requirements-and-scope": ["PG-002"],
  "architecture-and-planning": ["PG-011", "PG-016"],
  "implementation-and-operations": ["PG-010", "PG-015", "PG-018"],
  "testing-evidence-and-review": ["PG-006"],
  "integrations-and-security": ["PG-009"],
};

const fixtures: string[] = [];
afterAll(() => fixtures.forEach(cleanup));

describe("categorized guardrail catalog", () => {
  const { packageRoot, ctx } = makeFrameworkFixture();
  fixtures.push(packageRoot);
  const catalog = ctx.guardrailCatalog;

  it("reconstructs all 18 universal rules from the category files (no rule lost)", () => {
    expect([...catalog.rules.keys()].sort()).toEqual(ALL_IDS);
  });

  it("assigns every rule to its approved category", () => {
    for (const [categoryId, ids] of Object.entries(CATEGORY_ASSIGNMENT)) {
      const cat = catalog.categories.get(categoryId);
      expect(cat, `category ${categoryId} missing`).toBeDefined();
      expect(cat!.rules.map((r) => r.id).sort()).toEqual([...ids].sort());
    }
  });

  it("kernel contains exactly the approved kernel rules and only core.yaml is kernel", () => {
    expect([...catalog.kernelRuleIds].sort()).toEqual([...KERNEL_IDS].sort());
    for (const [id, cat] of catalog.categories) {
      expect(cat.kernel).toBe(id === "core");
    }
  });

  it("preserves rule bodies verbatim (fields intact, spot-checked wording)", () => {
    for (const rule of catalog.rules.values()) {
      for (const field of ["id", "title", "category", "scope", "risk", "rule", "status", "owner_role"] as const) {
        expect(rule[field], `${rule.id} missing ${field}`).toBeTruthy();
      }
      expect(rule.scope).toBe("universal");
      expect(rule.minimum_enforcement.length).toBeGreaterThan(0);
      expect(rule.recommended_enforcement.length).toBeGreaterThan(0);
    }
    // Verbatim spot checks against the original monolithic registry wording.
    expect(catalog.rules.get("PG-005")!.rule.trim()).toBe(
      "Manual mode keeps human approval at requirements, scope, plan, and review gates. Eligible Auto Mode may record requirements, scope, and plan as auditable not-required decisions under governance/automatic-execution.md, because the human's explicit Auto Mode authorization satisfies those routine intermediate gates; every mandatory-pause condition and final human review remain human-only in both modes. AI approval, including a clean independent review, never substitutes for human approval.",
    );
    expect(catalog.rules.get("PG-013")!.rule.trim()).toBe(
      "Agents never merge. Pull-request creation is approval-gated; merging is a human action.",
    );
    expect(catalog.rules.get("PG-002")!.rule.trim()).toBe(
      "Requirements come from the requester or recorded sources. Gaps become questions, never assumptions. External work-item identifiers are never fabricated.",
    );
  });

  it("computes a deterministic catalog hash", () => {
    const again = loadGuardrailCatalog(createFrameworkAssetContext(packageRoot));
    expect(again.catalogHash).toBe(catalog.catalogHash);
    expect(catalog.catalogHash).toMatch(/^[0-9a-f]{64}$/);
    expect(catalog.catalogVersion).toBe(2);
  });

  it("every category file validates against guardrail-category.schema.json (Layer 2)", () => {
    const validator = new SchemaValidator(ctx);
    for (const entry of catalog.index) {
      const doc = parseYaml(fs.readFileSync(path.join(FRAMEWORK_SRC, "guardrails", entry.file), "utf8"));
      validator.assertValid("guardrail-category.schema.json", doc, `guardrails/${entry.file}`);
    }
  });

  it("resolves rule ids to bodies and rejects unknown ids together", () => {
    const resolved = resolveRules(catalog, ["PG-001", "PG-009"]);
    expect(resolved.map((r) => r.id)).toEqual(["PG-001", "PG-009"]);
    expect(() => resolveRules(catalog, ["PG-001", "PG-999", "XX-000"])).toThrowError(/PG-999, XX-000/);
  });
});

describe("categorized guardrail catalog — broken installations", () => {
  it("fails actionably when a referenced category file is missing", () => {
    expect(() => {
      const { packageRoot } = makeFrameworkFixture((root) => {
        fs.rmSync(path.join(root, "framework", "guardrails", "integrations-and-security.yaml"));
      });
      fixtures.push(packageRoot);
    }).toThrowError(CliError);
  });

  it("fails when no kernel category is declared", () => {
    expect(() => {
      const { packageRoot } = makeFrameworkFixture((root) => {
        const p = path.join(root, "framework", "guardrails", "catalog.yaml");
        fs.writeFileSync(
          p,
          [
            "catalog_version: 2",
            "categories:",
            "  - id: requirements-and-scope",
            "    file: requirements-and-scope.yaml",
            "    kernel: false",
            "    title: Requirements and Scope",
            "",
          ].join("\n"),
        );
      });
      fixtures.push(packageRoot);
    }).toThrowError(/kernel/i);
  });

  it("fails on a category id mismatch between index and file", () => {
    expect(() => {
      const { packageRoot } = makeFrameworkFixture((root) => {
        const p = path.join(root, "framework", "guardrails", "requirements-and-scope.yaml");
        fs.writeFileSync(p, fs.readFileSync(p, "utf8").replace("category_id: requirements-and-scope", "category_id: wrong-id"));
      });
      fixtures.push(packageRoot);
    }).toThrowError(/mismatch/i);
  });
});
