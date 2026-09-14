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
    const semanticProblems = schemaName === "task-manifest.schema.json" ? taskCapabilityContextProblems(doc as any) : [];
    if (semanticProblems.length) throw new ValidationFailure(semanticProblems, context);
  }

  isValid(schemaName: string, doc: unknown): boolean {
    const validate = this.getValidator(schemaName);
    return !!validate && !!validate(doc) && (schemaName !== "task-manifest.schema.json" || taskCapabilityContextProblems(doc as any).length === 0);
  }
}

/** Dynamic key/equality invariants that JSON Schema cannot express without custom vocabulary. */
function taskCapabilityContextProblems(manifest: any): string[] {
  const block = manifest?.capability_context;
  if (!block || !Array.isArray(block.usage) || block.usage.length === 0) return [];
  const problems: string[] = [];
  if (!block.agent?.trim()) problems.push("task-capability-context: usage requires a non-empty active agent");
  if (!block.frozen_at?.trim()) problems.push("task-capability-context: usage requires a frozen_at timestamp");
  for (const [index, usage] of block.usage.entries()) {
    const selected = block.resolution?.[usage.capability];
    if (!selected) problems.push(`task-capability-context: usage[${index}] capability "${usage.capability}" has no frozen resolution`);
    else if (selected.connection !== usage.connection) problems.push(`task-capability-context: usage[${index}] connection "${usage.connection}" does not match frozen resolution "${selected.connection}"`);
    if (selected && selected.agent !== block.agent) problems.push(`task-capability-context: resolution for "${usage.capability}" belongs to agent "${selected.agent}", not active agent "${block.agent}"`);
  }
  return problems;
}
