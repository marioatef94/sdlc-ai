import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { parse as parseYaml } from "yaml";
import { cleanup, makeDeps, makePlainDir } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { detectDefaultBaseBranch } from "../../src/config/default-branch.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

function git(root: string, ...args: string[]): void {
  const result = spawnSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { encoding: "utf8", shell: false });
  expect(result.status).toBe(0);
}

function gitRepo(branch: string): string {
  const root = makePlainDir();
  dirs.push(root);
  git(root, "init", "-q", "-b", branch);
  fs.writeFileSync(path.join(root, "package.json"), '{"name":"branch-fixture"}\n');
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "init");
  return root;
}

describe("default base branch detection (BUG-05)", () => {
  it("detects main, and keeps master as the fallback when nothing is detectable", () => {
    expect(detectDefaultBaseBranch(gitRepo("main"))).toBe("main");
    expect(detectDefaultBaseBranch(gitRepo("trunk"))).toBe("trunk");
    const plain = makePlainDir();
    dirs.push(plain);
    expect(detectDefaultBaseBranch(plain)).toBe("master");
  });

  it("uses the unborn initial branch before the first commit", () => {
    for (const branch of ["main", "trunk"]) {
      const root = makePlainDir();
      dirs.push(root);
      git(root, "init", "-q", "-b", branch);
      expect(detectDefaultBaseBranch(root)).toBe(branch);
    }
  });

  it("first configuration records the detected branch instead of master", async () => {
    const root = gitRepo("main");
    expect(await runConfigCommand(root, { agent: ["claude-code"], dryRun: false, yes: false }, makeDeps().deps)).toBe(0);
    const project = parseYaml(fs.readFileSync(path.join(root, ".poimen-project/project.yaml"), "utf8"));
    expect(project.source_control).toEqual({ default_base_branch: "main" });
  });
});
