import { describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";

// Regression (E2E finding): knowledge templates shipped `owner: ""`, which the knowledge
// validator rejects, so first-run knowledge generation on real repos failed validation and
// blocked onboarding. Template defaults must satisfy the validator's required fields.
describe("knowledge template defaults", () => {
  it("never ship an empty owner", () => {
    const root = path.resolve(import.meta.dirname, "../../../framework/templates/knowledge");
    const files: string[] = [];
    const walk = (dir: string) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith(".md")) files.push(p); } };
    walk(root);
    expect(files.length).toBeGreaterThan(3);
    const empty = files.filter((file) => /^owner:\s*(""|'')?\s*$/m.test(fs.readFileSync(file, "utf8")));
    expect(empty.map((file) => path.relative(root, file))).toEqual([]);
  });
});
