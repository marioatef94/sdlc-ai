import { createRequire } from "node:module";
import { FrameworkContext, ValidationFailure } from "../types/index.js";

interface StandaloneError {
  instancePath?: string;
  message?: string;
}

interface StandaloneValidator {
  (doc: unknown): boolean;
  errors?: StandaloneError[] | null;
}

const require = createRequire(import.meta.url);
const compiledValidators = require("./standalone-validators.cjs") as Record<string, StandaloneValidator>;

function validatorExportName(schemaName: string): string {
  return schemaName.replace(/[^A-Za-z0-9_$]/g, "_");
}

/**
 * Layer 2 (JSON Schema, Draft 2020-12) of .poimen/validation/README.md.
 * Schema validity alone does not prove Poimen conformance — layer 3 lives in
 * semantic-validator.ts.
 */
export class SchemaValidator {
  private readonly availableSchemas: Set<string>;

  constructor(ctx: FrameworkContext) {
    this.availableSchemas = new Set(Object.keys(ctx.schemas));
  }

  private getValidator(schemaName: string): StandaloneValidator | undefined {
    if (!this.availableSchemas.has(schemaName)) return undefined;
    return compiledValidators[validatorExportName(schemaName)];
  }

  /** Validate a document against a framework schema; throws ValidationFailure. */
  assertValid(schemaName: string, doc: unknown, context: string): void {
    const validate = this.getValidator(schemaName);
    if (!validate) throw new ValidationFailure([`schema not found: ${schemaName}`], context);
    if (!validate(doc)) {
      const problems = (validate.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message ?? "invalid"}`);
      throw new ValidationFailure(problems, context);
    }
  }

  isValid(schemaName: string, doc: unknown): boolean {
    const validate = this.getValidator(schemaName);
    return !!validate && !!validate(doc);
  }
}
