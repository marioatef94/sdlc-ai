import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";
import * as formatsModule from "ajv-formats";
import { FrameworkContext, ValidationFailure } from "../types/index.js";

// ajv-formats ships CJS (exports.default = plugin); unwrap for NodeNext ESM interop.
type FormatsPlugin = (ajv: Ajv2020) => unknown;
const formatsNs = formatsModule as unknown as { default: FormatsPlugin | { default: FormatsPlugin } };
const addFormats: FormatsPlugin =
  typeof formatsNs.default === "function" ? formatsNs.default : formatsNs.default.default;

/**
 * Layer 2 (JSON Schema, Draft 2020-12) of .poimen/validation/README.md.
 * Schema validity alone does not prove Poimen conformance — layer 3 lives in
 * semantic-validator.ts.
 */
export class SchemaValidator {
  private readonly ajv: Ajv2020;

  constructor(ctx: FrameworkContext) {
    this.ajv = new Ajv2020({ allErrors: true, strict: false });
    addFormats(this.ajv);
    for (const [name, schema] of Object.entries(ctx.schemas)) {
      this.ajv.addSchema(schema, name);
    }
  }

  /** Validate a document against a framework schema; throws ValidationFailure. */
  assertValid(schemaName: string, doc: unknown, context: string): void {
    const validate: ValidateFunction | undefined = this.ajv.getSchema(schemaName);
    if (!validate) throw new ValidationFailure([`schema not found: ${schemaName}`], context);
    if (!validate(doc)) {
      const problems = (validate.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message ?? "invalid"}`);
      throw new ValidationFailure(problems, context);
    }
  }

  isValid(schemaName: string, doc: unknown): boolean {
    const validate = this.ajv.getSchema(schemaName);
    return !!validate && !!validate(doc);
  }
}
