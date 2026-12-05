import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";

const OBJECT_CONTAINING = Symbol("objectContaining");
const ARRAY_CONTAINING = Symbol("arrayContaining");

interface ObjectContaining {
  [OBJECT_CONTAINING]: true;
  value: Record<string, unknown>;
}

interface ArrayContaining {
  [ARRAY_CONTAINING]: true;
  value: unknown[];
}

function isObjectContaining(value: unknown): value is ObjectContaining {
  return Boolean(value && typeof value === "object" && OBJECT_CONTAINING in value);
}

function isArrayContaining(value: unknown): value is ArrayContaining {
  return Boolean(value && typeof value === "object" && ARRAY_CONTAINING in value);
}

function containsMatcher(value: unknown): boolean {
  if (isObjectContaining(value) || isArrayContaining(value)) return true;
  if (Array.isArray(value)) return value.some(containsMatcher);
  return Boolean(value && typeof value === "object" && Object.values(value).some(containsMatcher));
}

function partialMatch(actual: unknown, expected: unknown): boolean {
  if (isObjectContaining(expected)) return partialMatch(actual, expected.value);
  if (isArrayContaining(expected)) {
    return Array.isArray(actual) && expected.value.every((wanted) => actual.some((item) => partialMatch(item, wanted)));
  }
  if (Array.isArray(expected)) {
    return Array.isArray(actual)
      && actual.length === expected.length
      && expected.every((value, index) => partialMatch(actual[index], value));
  }
  if (expected && typeof expected === "object") {
    if (!actual || typeof actual !== "object") return false;
    return Object.entries(expected).every(([key, value]) => partialMatch((actual as Record<string, unknown>)[key], value));
  }
  return isDeepStrictEqual(actual, expected);
}

function propertyValue(actual: unknown, property: string): { exists: boolean; value: unknown } {
  let cursor: unknown = actual;
  for (const part of property.split(".")) {
    if (!cursor || typeof cursor !== "object" || !(part in cursor)) return { exists: false, value: undefined };
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return { exists: true, value: cursor };
}

function thrownMatches(error: unknown, expected?: string | RegExp | (new (...args: any[]) => Error)): boolean {
  if (expected === undefined) return true;
  if (typeof expected === "string") return error instanceof Error && error.message.includes(expected);
  if (expected instanceof RegExp) return error instanceof Error && expected.test(error.message);
  return error instanceof expected;
}

function callsOf(actual: unknown): unknown[][] {
  if (typeof actual !== "function") return [];
  const calls = (actual as any).mock?.calls;
  if (!Array.isArray(calls)) return [];
  return calls.map((call: any) => Array.isArray(call) ? call : call.arguments ?? []);
}

class Expectation {
  constructor(private readonly actual: unknown, private readonly negated = false, private readonly message?: string) {}

  get not(): Expectation {
    return new Expectation(this.actual, !this.negated, this.message);
  }

  get rejects(): PromiseExpectation {
    return new PromiseExpectation(Promise.resolve(this.actual), "rejects", this.message);
  }

  get resolves(): PromiseExpectation {
    return new PromiseExpectation(Promise.resolve(this.actual), "resolves", this.message);
  }

  private check(value: boolean, fallback: string): void {
    assert.ok(this.negated ? !value : value, this.message ?? fallback);
  }

  toBe(expected: unknown): void { this.check(Object.is(this.actual, expected), "values are not strictly equal"); }
  toEqual(expected: unknown): void {
    this.check(containsMatcher(expected) ? partialMatch(this.actual, expected) : isDeepStrictEqual(this.actual, expected), "values are not deeply equal");
  }
  toContain(expected: unknown): void {
    const contains = typeof this.actual === "string"
      ? this.actual.includes(String(expected))
      : Array.isArray(this.actual) && this.actual.includes(expected);
    this.check(contains, "value does not contain expected item");
  }
  toContainEqual(expected: unknown): void {
    this.check(Array.isArray(this.actual) && this.actual.some((item) => isDeepStrictEqual(item, expected)), "array does not contain an equal item");
  }
  toMatch(expected: string | RegExp): void {
    const value = String(this.actual);
    this.check(typeof expected === "string" ? value.includes(expected) : expected.test(value), "value does not match");
  }
  toMatchObject(expected: Record<string, unknown>): void { this.check(partialMatch(this.actual, expected), "object does not contain expected fields"); }
  toHaveLength(expected: number): void { this.check((this.actual as { length?: number })?.length === expected, "length differs"); }
  toBeUndefined(): void { this.check(this.actual === undefined, "value is not undefined"); }
  toBeDefined(): void { this.check(this.actual !== undefined, "value is undefined"); }
  toBeNull(): void { this.check(this.actual === null, "value is not null"); }
  toBeTruthy(): void { this.check(Boolean(this.actual), "value is not truthy"); }
  toBeGreaterThan(expected: number): void { this.check((this.actual as number) > expected, "value is not greater than expected"); }
  toBeGreaterThanOrEqual(expected: number): void { this.check((this.actual as number) >= expected, "value is less than expected"); }
  toBeLessThan(expected: number): void { this.check((this.actual as number) < expected, "value is not less than expected"); }
  toBeLessThanOrEqual(expected: number): void { this.check((this.actual as number) <= expected, "value is greater than expected"); }
  toBeInstanceOf(expected: new (...args: any[]) => unknown): void { this.check(this.actual instanceof expected, "value has the wrong prototype"); }
  toHaveProperty(property: string, expected?: unknown): void {
    const result = propertyValue(this.actual, property);
    this.check(result.exists && (arguments.length < 2 || isDeepStrictEqual(result.value, expected)), `property ${property} differs or is missing`);
  }
  toThrow(expected?: string | RegExp | (new (...args: any[]) => Error)): void {
    let caught = false;
    let thrown: unknown;
    try { (this.actual as () => unknown)(); } catch (error) { caught = true; thrown = error; }
    this.check(caught && thrownMatches(thrown, expected), "function did not throw the expected error");
  }
  toThrowError(expected?: string | RegExp | (new (...args: any[]) => Error)): void { this.toThrow(expected); }
  toHaveBeenCalled(): void { this.check(callsOf(this.actual).length > 0, "mock was not called"); }
  toHaveBeenCalledOnce(): void { this.check(callsOf(this.actual).length === 1, "mock was not called exactly once"); }
  toHaveBeenCalledWith(...expected: unknown[]): void {
    this.check(callsOf(this.actual).some((call) => partialMatch(call, expected)), "mock was not called with expected arguments");
  }
  toHaveBeenNthCalledWith(index: number, ...expected: unknown[]): void {
    this.check(partialMatch(callsOf(this.actual)[index - 1], expected), `mock call ${index} does not match`);
  }
}

class PromiseExpectation {
  constructor(private readonly promise: Promise<unknown>, private readonly mode: "rejects" | "resolves", private readonly message?: string) {}

  async toThrow(expected?: string | RegExp | (new (...args: any[]) => Error)): Promise<void> {
    let resolved = false;
    let result: unknown;
    try { result = await this.promise; resolved = true; } catch (error) { result = error; }
    assert.ok(!resolved && thrownMatches(result, expected), this.message ?? "promise did not reject with the expected error");
  }

  async toEqual(expected: unknown): Promise<void> {
    if (this.mode !== "resolves") throw new assert.AssertionError({ message: "rejects.toEqual is unsupported" });
    assert.deepStrictEqual(await this.promise, expected, this.message);
  }

  async toBeInstanceOf(expected: new (...args: any[]) => unknown): Promise<void> {
    if (this.mode !== "rejects") throw new assert.AssertionError({ message: "resolves.toBeInstanceOf is unsupported" });
    let resolved = false;
    let result: unknown;
    try { result = await this.promise; resolved = true; } catch (error) { result = error; }
    assert.ok(!resolved && result instanceof expected, this.message ?? "promise did not reject with the expected error type");
  }
}

interface ExpectFunction {
  (actual: unknown, message?: string): Expectation;
  objectContaining(value: Record<string, unknown>): ObjectContaining;
  arrayContaining(value: unknown[]): ArrayContaining;
}

export const expect: ExpectFunction = Object.assign(
  (actual: unknown, message?: string) => new Expectation(actual, false, message),
  {
    objectContaining: (value: Record<string, unknown>): ObjectContaining => ({ [OBJECT_CONTAINING]: true, value }),
    arrayContaining: (value: unknown[]): ArrayContaining => ({ [ARRAY_CONTAINING]: true, value }),
  },
);
