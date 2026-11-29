import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { cleanup, makeDeps, makeRepo } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

// Human-only entry points (task closure, knowledge approval) must never be eligible for
// Codex implicit invocation; every Poimen skill ships an explicit-only policy.
describe("Codex skill invocation policy", () => {
  it("emits allow_implicit_invocation: false for every generated Codex skill", async () => {
    const root = makeRepo();
    dirs.push(root);
    expect(await runConfigCommand(root, { agent: ["codex"], dryRun: false, yes: false }, makeDeps().deps)).toBe(0);
    const skillsRoot = path.join(root, ".agents", "skills");
    const skills = fs.readdirSync(skillsRoot).filter((name) => fs.existsSync(path.join(skillsRoot, name, "SKILL.md")));
    expect(skills).toContain("poimen-approve");
    expect(skills).toContain("poimen-knowledge-approve");
    const missing = skills.filter((name) => {
      const policy = path.join(skillsRoot, name, "agents", "openai.yaml");
      return !fs.existsSync(policy) || !/allow_implicit_invocation:\s*false/.test(fs.readFileSync(policy, "utf8"));
    });
    expect(missing).toEqual([]);
  });
});
