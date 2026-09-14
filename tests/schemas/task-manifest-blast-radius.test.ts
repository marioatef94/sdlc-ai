import { describe, expect, it } from "../test-api.js";
import { parse as parseYaml } from "yaml";
import { loadFramework } from "../../src/config/framework-loader.js";
import { SchemaValidator } from "../../src/validation/schema-validator.js";

function requiredManifestShape() {
  return parseYaml(loadFramework().readText("templates/task-manifest.yaml"));
}

describe("task-manifest risk.blast_radius (optional, additive)", () => {
  it("the template manifest (no blast_radius) still validates — backward compatible", () => {
    const ctx = loadFramework();
    const schemas = new SchemaValidator(ctx);
    const manifest = requiredManifestShape();
    expect(manifest.risk).toEqual({ classification: "", reasons: [] });
    schemas.assertValid("task-manifest.schema.json", manifest, "templates/task-manifest.yaml");
  });

  it("accepts a populated blast_radius block", () => {
    const ctx = loadFramework();
    const schemas = new SchemaValidator(ctx);
    const manifest = {
      ...requiredManifestShape(),
      risk: {
        classification: "high",
        reasons: ["shared-component change", "breaking API contract"],
        blast_radius: {
          dimensions: ["shared/core component", "API contracts"],
          reasons: ["touches the shared auth middleware used by every service"],
          material_unknowns: [],
          assessed_at_phase: "plan",
        },
      },
    };
    schemas.assertValid("task-manifest.schema.json", manifest, "risk.blast_radius fixture");
  });

  it("rejects an unknown field inside blast_radius", () => {
    const ctx = loadFramework();
    const schemas = new SchemaValidator(ctx);
    const manifest = {
      ...requiredManifestShape(),
      risk: {
        classification: "medium",
        reasons: ["bounded internal contract change"],
        blast_radius: { made_up_field: "nope" },
      },
    };
    expect(schemas.isValid("task-manifest.schema.json", manifest)).toBe(false);
  });

  it("rejects an unknown assessed_at_phase value", () => {
    const ctx = loadFramework();
    const schemas = new SchemaValidator(ctx);
    const manifest = {
      ...requiredManifestShape(),
      risk: {
        classification: "low",
        reasons: ["narrow change"],
        blast_radius: { assessed_at_phase: "made-up-phase" },
      },
    };
    expect(schemas.isValid("task-manifest.schema.json", manifest)).toBe(false);
  });
});
