import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { makeRepo, cleanup } from "../helpers.js";
import { validateKnowledgeTree } from "../../src/knowledge/validator.js";
import { runKnowledgeValidateCommand } from "../../src/commands/knowledge-command.js";

const roots: string[] = [];
afterEach(() => { while (roots.length) cleanup(roots.pop()!); });

function write(root: string, relative: string, content: string): void {
  const target = path.join(root, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

function documentMeta(extra = "", status = "draft"): string {
  return `---\n${extra}status: ${status}\ntrust: ${status}\nowner: team\ntopic_triggers: []\npath_triggers: []\nlast_validated: 2026-07-31\nevidence: [source-inspection]\n---\n`;
}

function canonicalFixture(): string {
  const root = makeRepo(); roots.push(root);
  write(root, ".konovo-project/knowledge/index.md", documentMeta(
    "layout: feature-oriented\nrepo_id: api\nscan_mode: full\ncoverage: complete\nservices: [api]\n",
  ) + "# Knowledge\n[Service](services/api/index.md)\n");
  write(root, ".konovo-project/knowledge/system/overview.md", documentMeta() + "# Overview\n");
  write(root, ".konovo-project/knowledge/system/architecture.md", documentMeta() + "# Architecture\n");
  const coverage = ["architecture", "business", "contracts", "data", "testing", "operations"]
    .map((category) => `  - category: ${category}\n    status: covered`).join("\n");
  write(root, ".konovo-project/knowledge/services/api/index.md", documentMeta(
    `service: api\npurpose: Public API\ncategory_coverage:\n${coverage}\n`,
  ) + "# API\n");
  for (const category of ["architecture", "business", "contracts", "data", "testing", "operations"]) {
    write(root, `.konovo-project/knowledge/services/api/${category}/main.md`, documentMeta(
      `feature: main-${category}\nservice: api\ncategory: ${category}\n`,
    ) + `# ${category}\n`);
  }
  return root;
}

function validate(root: string, approvalReady = false) {
  return validateKnowledgeTree(root, ".konovo-project", "api", approvalReady);
}

function replaceAll(root: string, from: string, to: string): void {
  const base = path.join(root, ".konovo-project", "knowledge");
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const target = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(target);
      else fs.writeFileSync(target, fs.readFileSync(target, "utf8").replaceAll(from, to));
    }
  };
  walk(base);
}

describe("knowledge validator", () => {
  it("accepts a canonical full-scan tree including the data category", () => {
    const result = validate(canonicalFixture(), true);
    expect(result.status).toBe("valid");
    expect(result.errors).toEqual([]);
    expect(Object.keys(result.artifact_hashes)).toHaveLength(10);
  });

  it("reports actionable failures for the current Apollo-style flat service tree", () => {
    const root = makeRepo(); roots.push(root);
    write(root, ".konovo-project/knowledge/index.md", "# Knowledge\n");
    for (const name of ["architecture", "auth-and-guardrails", "data-access", "versioning"]) {
      write(root, `.konovo-project/knowledge/services/apollo-external-api/${name}.md`, "---\nstatus: approved\ntrust: approved\n---\n# Legacy\n");
    }
    const result = validateKnowledgeTree(root, ".konovo-project", "apollo-external-api", true);
    expect(result.status).toBe("invalid");
    expect(result.errors.join("\n")).toMatch(/structured frontmatter is required/);
    expect(result.warnings.join("\n")).toMatch(/legacy flat index/);
  });

  it("detects missing system documents, service indexes, metadata, and wrong category directories", () => {
    const root = canonicalFixture();
    fs.rmSync(path.join(root, ".konovo-project/knowledge/system/overview.md"));
    fs.rmSync(path.join(root, ".konovo-project/knowledge/services/api/index.md"));
    write(root, ".konovo-project/knowledge/services/api/invalid/item.md", "# Missing metadata\n");
    const result = validate(root);
    expect(result.errors.join("\n")).toMatch(/required system document missing/);
    expect(result.errors.join("\n")).toMatch(/service index missing/);
    expect(result.errors.join("\n")).toMatch(/unsupported knowledge category/);
  });

  it("requires reasons and evidence for unknown or not-applicable full-scan coverage", () => {
    const root = canonicalFixture();
    const index = path.join(root, ".konovo-project/knowledge/services/api/index.md");
    fs.writeFileSync(index, fs.readFileSync(index, "utf8")
      .replace("category: data\n    status: covered", "category: data\n    status: unknown"));
    fs.rmSync(path.join(root, ".konovo-project/knowledge/services/api/data/main.md"));
    const invalid = validate(root, true);
    expect(invalid.errors.join("\n")).toMatch(/category "data" requires a coverage reason/);
    expect(invalid.errors.join("\n")).toMatch(/category "data" requires coverage evidence/);
    fs.writeFileSync(index, fs.readFileSync(index, "utf8")
      .replace("status: unknown", "status: unknown\n    reason: Source evidence was inconclusive\n    evidence: [inspection-log]"));
    const valid = validate(root, true);
    expect(valid.status).toBe("valid");
    expect(valid.warnings.join("\n")).toMatch(/remains unknown/);
  });

  it("detects broken references, invalid status/trust, aggregate status, and approval conflicts", () => {
    const root = canonicalFixture();
    const feature = path.join(root, ".konovo-project/knowledge/services/api/business/main.md");
    fs.writeFileSync(feature, fs.readFileSync(feature, "utf8")
      .replace("status: draft\ntrust: draft", "status: conflicted\ntrust: approved") + "\n[Missing](missing.md)\n");
    const result = validate(root, true);
    expect(result.errors.join("\n")).toMatch(/trust "approved" is inconsistent/);
    expect(result.errors.join("\n")).toMatch(/aggregate status must be "conflicted"/);
    expect(result.errors.join("\n")).toMatch(/broken link/);
    expect(result.errors.join("\n")).toMatch(/unresolved conflicted items/);
  });

  it("keeps semantic revision stable across ordering and approval promotion but changes on body edits", () => {
    const root = canonicalFixture();
    const first = validate(root).content_revision;
    const overview = path.join(root, ".konovo-project/knowledge/system/overview.md");
    fs.writeFileSync(overview, fs.readFileSync(overview, "utf8")
      .replace("status: draft\ntrust: draft\nowner: team", "owner: team\ntrust: draft\nstatus: draft"));
    expect(validate(root).content_revision).toBe(first);
    replaceAll(root, "status: draft\ntrust: draft", "status: approved\ntrust: approved");
    expect(validate(root, true).content_revision).toBe(first);
    fs.appendFileSync(overview, "Semantic change.\n");
    expect(validate(root, true).content_revision).not.toBe(first);
  });

  it("exposes human and JSON CLI output with exit codes and performs zero writes", () => {
    const root = canonicalFixture();
    write(root, ".konovo/manifest.yaml", `schema_version: 1\nengine:\n  id: poimen\nnamespace:\n  id: konovo\n  display_name: Konovo\n  locked: true\npaths:\n  runtime: .konovo\n  project: .konovo-project\n  local: .konovo-local\ncommands:\n  skill_prefix: konovo\nidentity:\n  mode: standalone\n  repo:\n    id: api\n`);
    const before = snapshot(root);
    const json: string[] = [];
    expect(runKnowledgeValidateCommand(root, { approvalReady: false, json: true }, { out: (line) => json.push(line) })).toBe(0);
    expect(JSON.parse(json.join("\n"))).toMatchObject({ status: "valid", repo_id: "api", layout: "feature-oriented" });
    const human: string[] = [];
    expect(runKnowledgeValidateCommand(root, { approvalReady: true, json: false }, { out: (line) => human.push(line) })).toBe(0);
    expect(human.join("\n")).toContain("Knowledge validation: VALID (approval-ready)");
    expect(snapshot(root)).toEqual(before);
  });

  it("publishes validate help and exits one with stable JSON when not configured", () => {
    const root = makeRepo(); roots.push(root);
    const cli = path.join(process.cwd(), "dist", "cli.js");
    const help = spawnSync(process.execPath, [cli, "knowledge", "validate", "--help"], { cwd: root, encoding: "utf8" });
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("--approval-ready");
    expect(help.stdout).toContain("--json");
    const invalid = spawnSync(process.execPath, [cli, "knowledge", "validate", "--json"], { cwd: root, encoding: "utf8" });
    expect(invalid.status).toBe(1);
    expect(JSON.parse(invalid.stdout)).toMatchObject({ status: "invalid", repo_id: "unknown" });
  });
});

function snapshot(root: string): Record<string, string> {
  const result: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const target = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(target);
      else result[path.relative(root, target).replaceAll("\\", "/")] = fs.readFileSync(target, "utf8");
    }
  };
  walk(root);
  return result;
}
