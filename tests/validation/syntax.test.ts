import { describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { validatePlannedContent } from "../../src/materialization/planner.js";
import { applyStaged, snapshotDir } from "../../src/utils/filesystem.js";
import { loadFramework } from "../../src/config/framework-loader.js";
import { SchemaValidator } from "../../src/validation/schema-validator.js";
import { assertJsonParses, assertYamlParses } from "../../src/validation/syntax-validator.js";
import { Plan } from "../../src/types/index.js";

describe("syntax validation (layer 1)", () => {
  it("rejects malformed YAML and identifies the source path", () => {
    expect(() => assertYamlParses("key: [unterminated", "framework/adapters/catalog.yaml")).toThrow(
      /Invalid YAML \(framework\/adapters\/catalog\.yaml\)/,
    );
  });

  it("rejects malformed JSON and identifies the source path", () => {
    expect(() => assertJsonParses('{"broken":', "framework/schemas/project.schema.json")).toThrow(
      /Invalid JSON \(framework\/schemas\/project\.schema\.json\)/,
    );
  });

  it("valid YAML and JSON pass syntax and proceed to later validation", () => {
    expect(assertYamlParses("key: value\n", "valid.yaml")).toEqual({ key: "value" });
    expect(assertJsonParses('{"key":"value"}', "valid.json")).toEqual({ key: "value" });

    const ctx = loadFramework();
    const schemas = new SchemaValidator(ctx);
    const ns = buildNamespaceContext("poimen");
    const plan: Plan = {
      entries: [{
        path: ".poimen-project/project.yaml",
        action: "CREATE",
        owner: "core",
        reason: "test later schema validation",
        desiredContent: "schema_version: 1\n",
      }],
    };
    expect(() => validatePlannedContent(ctx, ns, plan, schemas)).toThrow(/project\.yaml:[\s\S]*must have required property/);
  });

  it("syntax failure occurs before apply and leaves no partial generated state", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-syntax-"));
    try {
      fs.writeFileSync(path.join(root, "existing.txt"), "unchanged");
      const before = snapshotDir(root);
      const ctx = loadFramework();
      const schemas = new SchemaValidator(ctx);
      const ns = buildNamespaceContext("poimen");
      const plan: Plan = {
        entries: [
          { path: "generated/valid.json", action: "CREATE", owner: "test", reason: "valid peer", desiredContent: "{}\n" },
          { path: "generated/broken.yaml", action: "CREATE", owner: "test", reason: "syntax failure", desiredContent: "key: [unterminated" },
        ],
      };

      expect(() => {
        validatePlannedContent(ctx, ns, plan, schemas);
        applyStaged(root, plan.entries.map((entry) => ({ relPath: entry.path, content: entry.desiredContent! })));
      }).toThrow(/generated\/broken\.yaml/);
      expect(snapshotDir(root)).toEqual(before);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
