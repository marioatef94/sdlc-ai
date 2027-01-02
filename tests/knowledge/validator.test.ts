import { loadKnowledgeStore, readKnowledge } from "../../src/knowledge/query.js";
import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { makeRepo, cleanup } from "../helpers.js";
import { validateKnowledgeTree } from "../../src/knowledge/validator.js";
import { runKnowledgeValidateCommand } from "../../src/commands/knowledge-command.js";
import { findBrokenKnowledgeTree } from "../../src/validation/reference-validator.js";

const categories = ["architecture", "business", "contracts", "data", "testing", "operations"];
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
  const coverage = categories.map((category) => `  - category: ${category}\n    status: covered`).join("\n");
  const links = categories.map((category) => `- [${category}](./${category}/main.md)`).join("\n");
  write(root, ".acme-project/knowledge/index.md", documentMeta(
    `layout: repo-feature-oriented\nrepo_id: api\nscan_mode: full\ncoverage: complete\ncategory_coverage:\n${coverage}\n`,
  ) + `# Knowledge\n${links}\n`);
  write(root, ".acme-project/knowledge/system/overview.md", documentMeta() + "# Overview\n");
  write(root, ".acme-project/knowledge/system/architecture.md", documentMeta() + "# Architecture\n");
  for (const category of categories) {
    write(root, `.acme-project/knowledge/${category}/main.md`, documentMeta(
      `feature: main-${category}\ncategory: ${category}\n`,
    ) + `# ${category}\n`);
  }
  return root;
}

function legacyServiceFixture(): string {
  const root = makeRepo(); roots.push(root);
  const coverage = categories.map((category) => `  - category: ${category}\n    status: covered`).join("\n");
  write(root, ".acme-project/knowledge/index.md", documentMeta(
    "layout: feature-oriented\nrepo_id: api\nscan_mode: full\ncoverage: complete\nservices: [api]\n",
  ) + "# Knowledge\n[Service](services/api/index.md)\n");
  write(root, ".acme-project/knowledge/system/overview.md", documentMeta() + "# Overview\n");
  write(root, ".acme-project/knowledge/system/architecture.md", documentMeta() + "# Architecture\n");
  write(root, ".acme-project/knowledge/services/api/index.md", documentMeta(
    `service: api\npurpose: Public API\ncategory_coverage:\n${coverage}\n`,
  ) + "# API\n");
  for (const category of categories) {
    write(root, `.acme-project/knowledge/services/api/${category}/main.md`, documentMeta(
      `feature: main-${category}\nservice: api\ncategory: ${category}\n`,
    ) + `# ${category}\n`);
  }
  return root;
}

function validate(root: string, approvalReady = false) {
  return validateKnowledgeTree(root, ".acme-project", "api", approvalReady);
}

function replaceAll(root: string, from: string, to: string): void {
  const base = path.join(root, ".acme-project", "knowledge");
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
  it("accepts canonical repo-local knowledge with all six supported categories", () => {
    const result = validate(canonicalFixture(), true);
    expect(result.status).toBe("valid");
    expect(result.layout).toBe("repo-feature-oriented");
    expect(result.errors).toEqual([]);
    expect(Object.keys(result.artifact_hashes)).toHaveLength(9);
  });

  it("uses the same angle-bracket index links for validation and retrieval", () => {
    const root = canonicalFixture();
    replaceAll(root, "(./data/main.md)", "(<data/main.md>)");
    expect(validate(root, true).status).toBe("valid");
    const store = loadKnowledgeStore({ repoRoot: root, repoId: "api", knowledgeRoot: path.join(root, ".acme-project/knowledge") });
    expect(store.documents).toHaveLength(6);
    expect(readKnowledge(store, "main-data").path).toBe("data/main.md");
  });

  it("excludes migrated copies from the canonical revision", () => {
    const root = canonicalFixture();
    const before = validate(root, true);
    write(root, ".acme-project/knowledge/adopted/docs/shipments.md", "# Unverified reference");
    expect(validate(root, true)).toEqual(before);
  });

  it("allows structural inspection but refuses approval or retrieval of stale facts", () => {
    const root = canonicalFixture();
    replaceAll(root, ": draft", ": stale");
    expect(validate(root).status).toBe("valid");
    expect(validate(root, true).errors.join(" ")).toContain("stale");
    const store = loadKnowledgeStore({ repoRoot: root, repoId: "api", knowledgeRoot: path.join(root, ".acme-project/knowledge") });
    expect(() => readKnowledge(store, "main-data")).toThrow(/Stale/);
  });

  it("refuses an over-deep directory chain with a clear error instead of recursing without bound", () => {
    const root = canonicalFixture();
    const deep = Array.from({ length: 40 }, (_, i) => `d${i}`).join("/");
    write(root, `.acme-project/knowledge/system/${deep}/note.md`, documentMeta() + "# Deep\n");
    const result = validate(root, true);
    expect(result.status).not.toBe("valid");
    expect(result.errors.join("\n")).toMatch(/nesting exceeds 32 levels/);
  });

  it("requires every repo-local feature document to be indexed exactly once", () => {
    const root = canonicalFixture();
    const index = path.join(root, ".acme-project/knowledge/index.md");
    fs.writeFileSync(index, fs.readFileSync(index, "utf8").replace("- [business](./business/main.md)\n", ""));
    expect(validate(root).errors.join("\n")).toMatch(/business\/main\.md.*not indexed/);
    fs.appendFileSync(index, "[business](./business/main.md)\n[business again](business/main.md)\n");
    expect(validate(root).errors.join("\n")).toMatch(/business\/main\.md.*indexed more than once/);
  });

  it("rejects unsupported categories and nested feature documents", () => {
    const root = canonicalFixture();
    write(root, ".acme-project/knowledge/invalid/item.md", documentMeta("feature: bad\ncategory: invalid\n") + "# Bad\n");
    write(root, ".acme-project/knowledge/business/nested/item.md", documentMeta("feature: nested\ncategory: business\n") + "# Nested\n");
    const errors = validate(root).errors.join("\n");
    expect(errors).toMatch(/unsupported knowledge category "invalid"/);
    expect(errors).toMatch(/live directly under their category directory/);
  });

  it("requires feature metadata and rejects empty placeholders", () => {
    const root = canonicalFixture();
    const feature = path.join(root, ".acme-project/knowledge/business/main.md");
    fs.writeFileSync(feature, documentMeta("category: business\n") + "");
    const errors = validate(root).errors.join("\n");
    expect(errors).toMatch(/frontmatter field "feature" is required/);
    expect(errors).toMatch(/empty placeholder documents are prohibited/);
  });

  it("requires complete full-scan coverage and documents for covered categories", () => {
    const root = canonicalFixture();
    const index = path.join(root, ".acme-project/knowledge/index.md");
    fs.writeFileSync(index, fs.readFileSync(index, "utf8").replace(/  - category: data\n    status: covered\n/, ""));
    expect(validate(root).errors.join("\n")).toMatch(/full scan must account for category "data"/);
    fs.writeFileSync(index, fs.readFileSync(index, "utf8")
      .replace("  - category: testing", "  - category: data\n    status: covered\n  - category: testing"));
    fs.rmSync(path.join(root, ".acme-project/knowledge/data/main.md"));
    expect(validate(root).errors.join("\n")).toMatch(/category "data" is covered but has no feature document/);
  });

  it("requires reasons and evidence for unknown and not-applicable coverage", () => {
    const root = canonicalFixture();
    const index = path.join(root, ".acme-project/knowledge/index.md");
    fs.writeFileSync(index, fs.readFileSync(index, "utf8")
      .replace("category: data\n    status: covered", "category: data\n    status: unknown")
      .replace("- [data](./data/main.md)\n", ""));
    fs.rmSync(path.join(root, ".acme-project/knowledge/data/main.md"));
    let result = validate(root, true);
    expect(result.errors.join("\n")).toMatch(/category "data" requires a coverage reason/);
    expect(result.errors.join("\n")).toMatch(/category "data" requires coverage evidence/);
    fs.writeFileSync(index, fs.readFileSync(index, "utf8")
      .replace("status: unknown", "status: unknown\n    reason: No evidence found\n    evidence: [inspection-log]"));
    result = validate(root, true);
    expect(result.status).toBe("valid");
    expect(result.warnings.join("\n")).toMatch(/remains unknown/);
  });

  it("validates aggregate root status, broken references, and approval conflicts", () => {
    const root = canonicalFixture();
    const feature = path.join(root, ".acme-project/knowledge/business/main.md");
    fs.writeFileSync(feature, fs.readFileSync(feature, "utf8")
      .replace("status: draft\ntrust: draft", "status: conflicted\ntrust: approved") + "\n[Missing](missing.md)\n");
    const result = validate(root, true);
    expect(result.errors.join("\n")).toMatch(/trust "approved" is inconsistent/);
    expect(result.errors.join("\n")).toMatch(/aggregate status must be "conflicted"/);
    expect(result.errors.join("\n")).toMatch(/broken link/);
    expect(result.errors.join("\n")).toMatch(/unresolved conflicted items/);
  });

  it("preserves legacy flat and service-oriented read compatibility", () => {
    const service = validate(legacyServiceFixture(), true);
    expect(service.status).toBe("valid");
    expect(service.warnings.join("\n")).toMatch(/service-oriented.*compatibility/);
    const root = makeRepo(); roots.push(root);
    write(root, ".acme-project/knowledge/index.md", "# Legacy knowledge\n");
    const flat = validate(root);
    expect(flat.status).toBe("valid");
    expect(flat.layout).toBe("flat");
    expect(validate(root, true).errors.join("\n")).toMatch(/structured frontmatter is required/);
  });

  it("reports actionable approval failures for an Apollo-style legacy tree", () => {
    const root = makeRepo(); roots.push(root);
    write(root, ".acme-project/knowledge/index.md", "# Knowledge\n");
    for (const name of ["architecture", "auth-and-guardrails", "data-access", "versioning"]) {
      write(root, `.acme-project/knowledge/services/apollo-external-api/${name}.md`,
        "---\nstatus: approved\ntrust: approved\n---\n# Legacy\n");
    }
    const result = validateKnowledgeTree(root, ".acme-project", "apollo-external-api", true);
    expect(result.status).toBe("invalid");
    expect(result.errors.join("\n")).toMatch(/structured frontmatter is required/);
    expect(result.warnings.join("\n")).toMatch(/legacy flat index/);
  });

  it("checks canonical and legacy reference routes without bulk-loading knowledge", () => {
    const canonical = canonicalFixture();
    expect(findBrokenKnowledgeTree(canonical, ".acme-project")).toEqual([]);
    fs.rmSync(path.join(canonical, ".acme-project/knowledge/contracts/main.md"));
    expect(findBrokenKnowledgeTree(canonical, ".acme-project").join("\n")).toMatch(/broken reference.*contracts\/main\.md/);

    const legacy = legacyServiceFixture();
    expect(findBrokenKnowledgeTree(legacy, ".acme-project")).toEqual([]);
  });

  it("keeps semantic revision stable across ordering and approval promotion but changes on body edits", () => {
    const root = canonicalFixture();
    const first = validate(root).content_revision;
    const overview = path.join(root, ".acme-project/knowledge/system/overview.md");
    fs.writeFileSync(overview, fs.readFileSync(overview, "utf8")
      .replace("status: draft\ntrust: draft\nowner: team", "owner: team\ntrust: draft\nstatus: draft"));
    expect(validate(root).content_revision).toBe(first);
    replaceAll(root, "status: draft\ntrust: draft", "status: approved\ntrust: approved");
    expect(validate(root, true).content_revision).toBe(first);
    fs.appendFileSync(overview, "Semantic change.\n");
    expect(validate(root, true).content_revision).not.toBe(first);
  });

  it("exposes human and JSON CLI output and performs zero writes", () => {
    const root = canonicalFixture();
    write(root, ".acme/manifest.yaml", `schema_version: 1\nengine:\n  id: poimen\nnamespace:\n  id: acme\n  display_name: Acme\n  locked: true\npaths:\n  runtime: .acme\n  project: .acme-project\n  local: .acme-local\ncommands:\n  skill_prefix: acme\nidentity:\n  mode: standalone\n  repo:\n    id: api\n`);
    const before = snapshot(root);
    const json: string[] = [];
    expect(runKnowledgeValidateCommand(root, { approvalReady: false, json: true }, { out: (line) => json.push(line) })).toBe(0);
    expect(JSON.parse(json.join("\n"))).toMatchObject({
      status: "valid",
      repo_id: "api",
      target_repository_id: "api",
      validation_ran: true,
      layout: "repo-feature-oriented",
    });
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
    expect(help.stdout).toContain("--repository-id");
    expect(help.stdout).toContain("--json");
    expect(help.stdout).toContain("validates the current configured repository");
    expect(help.stdout).toContain("run from the configured control repository");
    expect(help.stdout).toContain("does not require its own project configuration");
    const invalid = spawnSync(process.execPath, [cli, "knowledge", "validate", "--json"], { cwd: root, encoding: "utf8" });
    expect(invalid.status).toBe(1);
    expect(JSON.parse(invalid.stdout)).toMatchObject({
      status: "invalid",
      repo_id: "unknown",
      validation_ran: false,
    });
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
