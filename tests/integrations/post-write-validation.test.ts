import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { applyPlanWithValidation } from "../../src/materialization/executor.js";
import { cleanup, makeRepo } from "../helpers.js";

const roots: string[] = [];
afterEach(() => { while (roots.length) cleanup(roots.pop()!); });

describe("integration post-write validation", () => {
  it("validates persisted content and restores the previous file on failure", () => {
    const root = makeRepo(); roots.push(root);
    const rel = ".poimen-project/project.yaml";
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "state: valid\n");
    expect(() => applyPlanWithValidation({ root }, { entries: [{
      path: rel, action: "UPDATE", owner: "core", reason: "test persisted validation",
      desiredContent: "state: invalid\n",
    }] }, () => {
      const persisted = fs.readFileSync(file, "utf8");
      if (persisted.includes("invalid")) throw new Error("persisted validation failed");
    })).toThrow(/persisted validation failed/);
    expect(fs.readFileSync(file, "utf8")).toBe("state: valid\n");
  });

  it("removes newly created managed files when persisted validation fails", () => {
    const root = makeRepo(); roots.push(root);
    const rel = ".poimen-project/integrations/catalog.yaml";
    expect(() => applyPlanWithValidation({ root }, { entries: [{
      path: rel, action: "CREATE", owner: "core", reason: "test persisted validation",
      desiredContent: "invalid: true\n",
    }] }, () => { throw new Error("semantic validation failed"); })).toThrow(/semantic validation failed/);
    expect(fs.existsSync(path.join(root, rel))).toBe(false);
  });
});
