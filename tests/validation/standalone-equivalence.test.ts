import { createRequire } from "node:module";
import { describe, expect, it } from "../test-api.js";
import { parse as parseYaml } from "yaml";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { loadFramework } from "../../src/config/framework-loader.js";

interface ValidationError {
  instancePath?: string;
  schemaPath?: string;
  keyword?: string;
  message?: string;
}

interface Validate {
  (value: unknown): boolean;
  errors?: ValidationError[] | null;
}

const require = createRequire(import.meta.url);
const standalone = require("../../dist/validation/standalone-validators.cjs") as Record<string, Validate>;
const exportName = (schemaName: string) => schemaName.replace(/[^A-Za-z0-9_$]/g, "_");
const clone = <T>(value: T): T => structuredClone(value);

function outcome(validate: Validate, value: unknown) {
  return {
    valid: validate(value),
    errors: (validate.errors ?? []).map(({ instancePath, schemaPath, keyword, message }) => ({
      instancePath, schemaPath, keyword, message,
    })),
  };
}

describe("Ajv standalone validator equivalence", () => {
  const ctx = loadFramework();
  const dynamic = new (Ajv2020 as any)({ allErrors: true, strict: false });
  (addFormats as any)(dynamic);
  for (const [name, schema] of Object.entries(ctx.schemas)) dynamic.addSchema(schema, name);

  const baseProject = parseYaml(ctx.readText("templates/project.yaml")) as any;
  const workspaceProject = clone(baseProject);
  workspaceProject.mode = "workspace";
  workspaceProject.workspace = {
    id: "example-workspace",
    role: "root",
    repos: [{ id: "service-a", classification: "service", knowledge: { initialization_status: "registered" } }],
  };
  const extensionCatalog = {
    catalog_version: 1,
    providers: {
      example: [{
        id: "example",
        supported_transports: ["api"],
        provenance: {
          publisher: "Example",
          type: "first-party",
          official_source: "https://example.com/provider",
          last_verified_at: "2026-08-26",
        },
      }],
    },
  };

  const fixtures: Array<{ feature: string; schema: string; value: unknown }> = [
    { feature: "VALID document", schema: "project.schema.json", value: baseProject },
    { feature: "missing required field", schema: "project.schema.json", value: (() => { const v = clone(baseProject); delete v.schema_version; return v; })() },
    { feature: "wrong primitive type", schema: "project.schema.json", value: { ...clone(baseProject), schema_version: "1" } },
    { feature: "unknown property", schema: "project.schema.json", value: { ...clone(baseProject), unexpected: true } },
    { feature: "enum violation", schema: "project.schema.json", value: { ...clone(baseProject), mode: "federated" } },
    { feature: "pattern violation", schema: "project.schema.json", value: { ...clone(baseProject), repo: { id: "INVALID" } } },
    { feature: "nested property violation", schema: "project.schema.json", value: { ...clone(baseProject), onboarding: { ...baseProject.onboarding, knowledge_status: "unknown" } } },
    { feature: "oneOf", schema: "project.schema.json", value: (() => { const v = clone(workspaceProject); v.workspace.repos[0].classification = 42; return v; })() },
    { feature: "allOf", schema: "project.schema.json", value: { ...clone(baseProject), mode: "workspace" } },
    { feature: "if/then", schema: "project.schema.json", value: (() => { const v = clone(workspaceProject); v.workspace.role = "member"; return v; })() },
    { feature: "$ref and $defs", schema: "project.schema.json", value: workspaceProject },
    { feature: "patternProperties", schema: "integration-extension-catalog.schema.json", value: extensionCatalog },
    { feature: "additionalProperties", schema: "integration-extension-catalog.schema.json", value: { ...clone(extensionCatalog), extra: true } },
    { feature: "ajv-formats URI", schema: "integration-extension-catalog.schema.json", value: (() => { const v = clone(extensionCatalog); v.providers.example[0]!.provenance!.official_source = "not a uri"; return v; })() },
    { feature: "ajv-formats date", schema: "integration-extension-catalog.schema.json", value: (() => { const v = clone(extensionCatalog); v.providers.example[0]!.provenance!.last_verified_at = "2026-99-99"; return v; })() },
  ];

  for (const fixture of fixtures) {
    it(`matches runtime compilation for ${fixture.feature}`, () => {
      const compiled = dynamic.getSchema(fixture.schema) as Validate;
      const generated = standalone[exportName(fixture.schema)];
      expect(outcome(generated!, fixture.value)).toEqual(outcome(compiled!, fixture.value));
    });
  }
});
