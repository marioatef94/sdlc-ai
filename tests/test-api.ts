import {
  after as afterAll,
  afterEach,
  before as beforeAll,
  beforeEach,
  describe,
  it as nodeIt,
  mock,
  test,
} from "node:test";
import { expect } from "./test-assertions.js";

type EachCallback = (...values: any[]) => unknown | Promise<unknown>;

function renderName(template: string, values: unknown[]): string {
  let index = 0;
  return template.replace(/%[sid]/g, () => String(values[index++]));
}

const it = Object.assign(nodeIt, {
  each(rows: readonly unknown[]) {
    return (name: string, callback: EachCallback): void => {
      for (const row of rows) {
        const values = Array.isArray(row) ? row : [row];
        nodeIt(renderName(name, values), async () => { await callback(...values); });
      }
    };
  },
});

export { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, mock, test };
