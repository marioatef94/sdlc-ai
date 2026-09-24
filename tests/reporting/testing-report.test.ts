import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { loadFramework } from "../../src/config/framework-loader.js";
import { SchemaValidator } from "../../src/validation/schema-validator.js";
import { cleanup, FRAMEWORK_SRC, makeDeps, makeRepo } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

function reportFixture(): any {
  return {
    schema_version: 1,
    task: { id: "TASK-72", title: "Testing <script>alert(1)</script>" },
    generated_at: "2026-09-14T12:00:00.000Z",
    blast_radius: { classification: "high", reasons: ["Shared <core> contract"] },
    impacted_repos: [{ id: "app", display_name: "Application & API", impact: "Native and browser paths" }],
    acceptance_criteria: { total: 4, evidenced: 3, gaps: 1 },
    execution_sources: {
      native_runners: [{
        id: "native-1", runner: "node:test", command: "npm test", status: "EXECUTED-FAIL",
        summary: "One product assertion failed", evidence: ["raw/native.log"],
      }],
      integrations: [{
        id: "browser-1", capability: "browser-testing", provider: "playwright",
        status: "EXECUTED-PASS", summary: "Visible state inspected; not a native spec run",
        evidence: ["raw/browser.png"],
      }],
    },
    test_cases: [
      { id: "TC-1", scenario: "Native pass", traces_to: ["R1"], source: "native-runner:npm-test", classification: "AUTOMATABLE_NOW", status: "EXECUTED-PASS", failure_classification: "NONE", severity: null, duration_ms: 10, summary: "Passed", evidence: ["raw/pass.log"] },
      { id: "TC-2", scenario: "Native failure", traces_to: ["R2"], source: "native-runner:npm-test", classification: "AUTOMATABLE_NOW", status: "EXECUTED-FAIL", failure_classification: "PRODUCT_DEFECT", severity: "medium", duration_ms: 20, summary: "<script>alert(1)</script>", evidence: ["raw/fail.log"] },
      { id: "TC-3", scenario: "Code inspection", traces_to: ["R3"], source: "inspection", classification: "PARTIALLY_AUTOMATABLE", status: "INSPECTED", failure_classification: "NONE", severity: null, duration_ms: null, summary: "Inspected only", evidence: ["src/example.ts"] },
      { id: "TC-4", scenario: "Proposed setup", traces_to: ["R4"], source: "plan", classification: "AUTOMATABLE_WITH_SETUP", status: "PROPOSED", failure_classification: "NONE", severity: null, duration_ms: null, summary: "Not executed", evidence: [] },
      { id: "TC-5", scenario: "Unavailable environment", traces_to: ["BR-auth"], source: "browser-integration", classification: "AUTOMATABLE_WITH_SETUP", status: "UNAVAILABLE", failure_classification: "NONE", severity: null, duration_ms: null, summary: "QA auth unavailable", evidence: [] },
    ],
    issues: [{
      id: "ISSUE-1", title: "Incorrect result", classification: "PRODUCT_DEFECT",
      severity: "medium", test_case_ids: ["TC-2"], summary: "Bounded impact",
      evidence: ["raw/fail.log"],
    }],
    limitations: ["QA credentials unavailable"],
    human_only_validation: ["Confirm production policy without production execution"],
  };
}

describe("normalized testing report and deterministic dashboard", () => {
  it("validates and renders the synthetic lifecycle showcase with review-first charts", async () => {
    const fixture = JSON.parse(fs.readFileSync(path.join(FRAMEWORK_SRC, "reporting", "fixtures", "lifecycle-testing-demo.json"), "utf8"));
    const schemas = new SchemaValidator(loadFramework());
    expect(() => schemas.assertValid("testing-report.schema.json", fixture, "lifecycle demo")).not.toThrow();
    const renderer = await import(pathToFileURL(path.join(FRAMEWORK_SRC, "reporting", "render-testing-report.mjs")).href);
    const schema = JSON.parse(fs.readFileSync(path.join(FRAMEWORK_SRC, "schemas", "testing-report.schema.json"), "utf8"));
    expect(() => renderer.validateTestingResults(fixture, schema)).not.toThrow();
    const html = renderer.renderTestingReport(fixture);
    expect(html).toContain("Evidence status distribution · 5 checks");
    expect(html).toContain("Acceptance criteria: 3 evidenced; 1 gaps; 4 total");
    expect(html).toContain("Synthetic documentation task for user-authentication");
    expect(html).toContain('id="review-first"');
    expect(html).not.toContain("Standalone Testing Report");
  });

  it("validates the normalized contract and rejects unknown fields/statuses", () => {
    const ctx = loadFramework();
    const schemas = new SchemaValidator(ctx);
    expect(() => schemas.assertValid("testing-report.schema.json", reportFixture(), "testing report")).not.toThrow();
    expect(() => schemas.assertValid("testing-report.schema.json", {
      ...reportFixture(),
      test_cases: [{ ...reportFixture().test_cases[0], status: "PASSED" }],
    }, "invalid status")).toThrow(/allowed values/);
    expect(() => schemas.assertValid("testing-report.schema.json", {
      ...reportFixture(), secret_token: "must-not-exist",
    }, "unknown field")).toThrow(/additional properties/i);
  });

  it("renders every status separately, uses Poimen styling, and escapes untrusted values", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-report-")); dirs.push(root);
    const input = path.join(root, "testing-results.json");
    const output = path.join(root, "testing-report.html");
    fs.writeFileSync(input, JSON.stringify(reportFixture()));
    const renderer = await import(pathToFileURL(path.join(FRAMEWORK_SRC, "reporting", "render-testing-report.mjs")).href);
    renderer.renderTestingReportFile(input, output);
    const first = fs.readFileSync(output, "utf8");
    renderer.renderTestingReportFile(input, output);
    const second = fs.readFileSync(output, "utf8");

    expect(second).toBe(first);
    for (const heading of ["Overall", "Blast radius", "Impacted repositories", "Acceptance-criteria coverage", "Issues", "Test cases", "Native project runners", "Browser / external integrations", "Limitations", "Human-only validation"]) {
      expect(first).toContain(heading);
    }
    for (const status of ["EXECUTED-PASS", "EXECUTED-FAIL", "INSPECTED", "PROPOSED", "UNAVAILABLE"]) expect(first).toContain(status);
    for (const id of ["TC-1", "TC-2", "TC-3", "TC-4", "TC-5"]) expect(first).toContain(id);
    expect(first).toContain("--gold:#ffaf00");
    expect(first).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(first).not.toContain("<script>");
    expect(first).not.toMatch(/<(script|link)[^>]+(?:https?:)?\/\//i);
    expect(first).toContain("<span>Evidence gaps</span><strong>3</strong>");
    expect(first).toContain("<span>Failed</span><strong>1</strong>");
    expect(first).toContain("Evidence status distribution · 5 checks");
    expect(first).toContain("Acceptance criteria: 3 evidenced; 1 gaps; 4 total");
    expect(first).toContain('id="review-first"');
    expect(first).toContain('href="#test-cases"');
  });

  it("rejects semantically inconsistent result data before writing HTML", async () => {
    const renderer = await import(pathToFileURL(path.join(FRAMEWORK_SRC, "reporting", "render-testing-report.mjs")).href);
    const schema = JSON.parse(fs.readFileSync(path.join(FRAMEWORK_SRC, "schemas", "testing-report.schema.json"), "utf8"));
    expect(() => renderer.validateTestingResults({
      ...reportFixture(),
      acceptance_criteria: { total: 4, evidenced: 4, gaps: 1 },
    }, schema)).toThrow(/evidenced \+ gaps/);
    expect(() => renderer.validateTestingResults({
      ...reportFixture(),
      test_cases: [{ ...reportFixture().test_cases[0], status: "EXECUTED-PASS", failure_classification: "TEST_DEFECT" }],
      issues: [],
    }, schema)).toThrow(/failure classification/);
    expect(() => renderer.validateTestingResults({
      ...reportFixture(),
      test_cases: [{ ...reportFixture().test_cases[1], failure_classification: "NONE" }],
      issues: [],
    }, schema)).toThrow(/must diagnose an executed failure/);
  });

  it("packages the schema, template, governance, and renderer into a configured runtime", async () => {
    const root = makeRepo(); dirs.push(root);
    const deps = makeDeps();
    expect(await runConfigCommand(root, { agent: ["codex"], dryRun: false, yes: true }, deps.deps)).toBe(0);
    for (const relative of [
      "governance/automated-test-lifecycle.md",
      "schemas/testing-report.schema.json",
      "templates/testing-report.json",
      "reporting/render-testing-report.mjs",
    ]) {
      expect(fs.existsSync(path.join(root, ".poimen", relative)), relative).toBe(true);
    }
    const localRenderer = await import(pathToFileURL(path.join(root, ".poimen", "reporting", "render-testing-report.mjs")).href);
    const input = path.join(root, "runtime-testing-results.json");
    const output = path.join(root, ".poimen-local", "tasks", "TASK-72", "reports", "testing-report.html");
    fs.writeFileSync(input, JSON.stringify(reportFixture()));
    localRenderer.renderTestingReportFile(input, output);
    expect(fs.readFileSync(output, "utf8")).toContain("Native project runners");
  });
});
