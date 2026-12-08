import { afterEach, describe, expect, it } from "./test-api.js";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, makeRepo } from "./helpers.js";

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "cli.js");
const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });
const run = (args: string[], cwd: string) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8", timeout: 30_000 });
const repoDir = () => { const r = makeRepo(); dirs.push(r); return r; };
const json = (args: string[], cwd: string) => { const result = run(args, cwd); expect(result.status).toBe(0); return JSON.parse(result.stdout); };
const workspace = () => {
  const control = repoDir();
  expect(run(["config", "--agent", "codex", "--mode", "workspace", "--workspace-role", "root", "--workspace-id", "ws", "--repo-id", "control", "--yes"], control).status).toBe(0);
  return control;
};
const snapshot = (root: string) => fs.readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter((name) => !name.startsWith(".git")).sort()
  .map((name) => { const file = path.join(root, name); return fs.statSync(file).isFile() ? `${name}\n${fs.readFileSync(file, "utf8")}` : name; });

describe("P-07: --json on read commands", () => {
  it("status --json reports the unconfigured state and exits 0", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-json-")); dirs.push(dir);
    spawnSync("git", ["init", "-q", dir]);
    const report = json(["status", "--json"], dir);
    expect(report.configured).toBe(false);
    expect(report.ready).toBe(false);
    expect(report.next.kind).toBe("setup");
    for (const args of [["agent", "list"], ["repo", "list"], ["model", "list"]]) {
      const result = run([...args, "--json"], dir);
      expect(result.status).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain("not configured");
    }
  });

  it("emits one read-only JSON document per command, with ready and blocked repositories", () => {
    const control = workspace();
    expect(json(["repo", "list", "--json"], control)).toEqual({ repositories: [] });
    const member = repoDir();
    expect(run(["repo", "add", "--path", member, "--id", "api", "--yes"], control).status).toBe(0);
    const before = snapshot(control);

    const repos = json(["repo", "list", "--json"], control).repositories;
    expect(repos.length).toBe(1);
    expect(repos[0]).toEqual({ id: "api", display_name: repos[0].display_name, repo_type: "unspecified", enabled: true, knowledge_placement: "target-repo", base_branch: repos[0].base_branch, initialization_status: "registered", bound: true, path: fs.realpathSync.native(member) });

    const agents = json(["agent", "list", "--json"], control).agents;
    const codex = agents.find((agent: { id: string }) => agent.id === "codex");
    expect(codex.enabled).toBe(true);
    expect(typeof codex.available).toBe("boolean");

    const mappings = json(["model", "list", "--json"], control).mappings;
    expect(mappings.length).toBeGreaterThan(0);
    expect(mappings[0].agent_id).toBe("codex");
    expect(mappings[0].model).toBe(null);
    expect(mappings[0].status).toBe("not-configured");

    const status = json(["status", "--json"], control);
    expect(status.configured).toBe(true);
    expect(status.mode).toBe("workspace");
    expect(status.repositories[0].id).toBe("api");
    expect(status.repositories[0].binding).toBe("ready");
    expect(JSON.stringify(status)).not.toContain("knowledgeLabel");
    expect(snapshot(control)).toEqual(before);

    fs.rmSync(member, { recursive: true, force: true });
    expect(json(["status", "--json"], control).repositories[0].binding).toBe("unavailable");
  });

  it("never echoes a credential found in machine-local configuration", () => {
    const control = workspace();
    const secret = `ghp_${"a1B2".repeat(9)}`;
    const file = path.join(control, ".poimen-local/config.yaml");
    const text = fs.readFileSync(file, "utf8");
    const next = text.replace("model_mapping: {}", `model_mapping:\n      analysis-high: ${secret}`);
    expect(next).not.toBe(text);
    fs.writeFileSync(file, next);
    for (const args of [["status"], ["agent", "list"], ["repo", "list"], ["model", "list"]]) {
      expect(run([...args, "--json"], control).stdout).not.toContain(secret);
    }
  });

  it("each command's help declares --json", () => {
    for (const args of [["status"], ["agent", "list"], ["repo", "list"], ["model", "list"]]) {
      expect(run([...args, "--help"], os.tmpdir()).stdout).toContain("--json");
    }
  });
});
