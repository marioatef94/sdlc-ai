import { describe, expect, it } from "../test-api.js";
import { loadFramework } from "../../src/config/framework-loader.js";

const compact = (value: string): string => value.replace(/\r\n/g, "\n").replace(/\s+/g, " ").trim();

describe("durable automated-test lifecycle contracts", () => {
  const ctx = loadFramework();

  it("assigns decisions to Plan, artifacts to Implementation, and evidence to Testing", () => {
    const contract = compact(ctx.readText("governance/automated-test-lifecycle.md"));
    expect(contract).toMatch(/Plan.*add \| update \| remove \| none/);
    expect(contract).toMatch(/Implementation.*Create, update, or remove the approved durable project test artifacts/);
    expect(contract).toMatch(/Testing must not silently create, delete, or rewrite durable repository test files/);
    expect(contract).toMatch(/required coverage is missing.*return to Implementation/i);

    const plan = compact(ctx.readText("workflows/plan.md"));
    const implementation = compact(ctx.readText("workflows/implementation.md"));
    const testing = compact(ctx.readText("workflows/testing.md"));
    expect(plan).toMatch(/every materially changed behavior.*add \| update \| remove \| none/);
    expect(implementation).toMatch(/Implementation owns durable project test artifacts/);
    expect(testing).toMatch(/Testing does not write durable repository test files or application code/);
  });

  it("makes native runners authoritative and browser integration supplemental", () => {
    const evidence = compact(ctx.readText("workers/evidence-runner.md"));
    const integration = compact(ctx.readText("workers/integration-agent.md"));
    const capability = compact(ctx.readText("integrations/browser-testing/capability.md"));
    const playwright = compact(ctx.readText("integrations/browser-testing/providers/playwright.md"));
    expect(evidence).toMatch(/native runner.*never substitutes browser integration evidence/i);
    expect(integration).toMatch(/integration output never becomes native-runner evidence/i);
    expect(capability).toMatch(/supplemental evidence/);
    expect(capability).toMatch(/approved Testing matrix/);
    expect(playwright).toContain("Native Playwright Test boundary");
    expect(playwright).toMatch(/Playwright Test.*Playwright MCP/);
    expect(playwright).toMatch(/does not execute the spec.*never be labeled.*Playwright Test passed/i);
    expect(playwright).toMatch(/does not require.*Playwright MCP.*install Playwright Test/i);
  });

  it("keeps execution status, diagnosis, severity, and blast-radius evidence distinct", () => {
    const lifecycle = compact(ctx.readText("governance/automated-test-lifecycle.md"));
    for (const diagnosis of ["NONE", "PRODUCT_DEFECT", "TEST_DEFECT", "ENVIRONMENT_FAILURE", "AUTH_SETUP_FAILURE", "FLAKY", "UNKNOWN"]) {
      expect(lifecycle).toContain(diagnosis);
    }
    expect(lifecycle).toMatch(/Execution status and diagnosis are separate/);
    expect(lifecycle).toMatch(/EXECUTED-FAIL.*never maps automatically/);
    expect(lifecycle).toMatch(/never maps automatically to.*critical/);
    expect(lifecycle).toMatch(/low: focused regression.*medium: bounded related-flow.*high\/critical: expanded cross-boundary/);
  });

  it("defines the governed testing order and review integrity checks", () => {
    const testing = compact(ctx.readText("workflows/testing.md"));
    const review = compact(ctx.readText("workflows/reviewer.md"));
    for (const invariant of [
      /Build the complete acceptance-criteria and blast-radius test matrix/,
      /Reconcile Plan durable-test decisions with the Implementation test diff/,
      /Execute relevant native tests through.*evidence-runner/,
      /Invoke browser\/external integrations only for distinct matrix evidence/,
      /Write and validate.*reports\/testing-results.json/,
      /Generate deterministic.*reports\/testing-report.html/,
    ]) expect(testing).toMatch(invariant);
    expect(review).toMatch(/Plan decision = Implementation test diff = Testing native-runner evidence/);
    expect(review).toMatch(/browser\/MCP observations are not presented as native execution/);
    expect(review).toMatch(/testing.md.*agrees.*normalized JSON.*dashboard/);
  });
});
