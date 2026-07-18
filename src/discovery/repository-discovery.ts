import * as fs from "node:fs";
import * as path from "node:path";
import { DiscoveredFact, DiscoveryResult } from "../types/index.js";

/**
 * Deterministic local repository discovery. No Claude Code, MCP, APIs, or
 * network. Detects filenames only for env files — never reads or prints
 * secret values (PG-007).
 */
export function discoverRepository(root: string): DiscoveryResult {
  const facts: DiscoveredFact[] = [];
  const has = (rel: string) => fs.existsSync(path.join(root, rel));
  const confirmed = (fact: string, evidence: string) => facts.push({ fact, classification: "CONFIRMED", evidence });
  const inferred = (fact: string, evidence: string) => facts.push({ fact, classification: "INFERRED", evidence });

  let packageJson: Record<string, unknown> | undefined;
  if (has("package.json")) {
    try {
      packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as Record<string, unknown>;
      confirmed("architecture: Node.js package manifest present", "package.json");
      const desc = typeof packageJson.description === "string" ? packageJson.description : "";
      if (desc) inferred(`architecture: package description: "${desc}"`, "package.json");
    } catch {
      facts.push({ fact: "architecture: package.json present but unparseable", classification: "CONFIRMED", evidence: "package.json" });
    }
  }
  for (const lock of ["package-lock.json", "pnpm-lock.yaml", "yarn.lock"]) {
    if (has(lock)) confirmed(`architecture: dependency lockfile ${lock}`, lock);
  }
  const hasTsconfig = has("tsconfig.json");
  if (hasTsconfig) confirmed("architecture: TypeScript configuration present", "tsconfig.json");
  const hasCdkJson = has("cdk.json");
  if (hasCdkJson) confirmed("operations: AWS CDK app configuration present", "cdk.json");

  const deps = {
    ...((packageJson?.dependencies as Record<string, string>) ?? {}),
    ...((packageJson?.devDependencies as Record<string, string>) ?? {}),
  };
  const hasAwsCdkDependency = Object.keys(deps).some((d) => d === "aws-cdk-lib" || d.startsWith("@aws-cdk/"));
  if (hasAwsCdkDependency) confirmed("operations: AWS CDK dependency declared", "package.json");

  const sourceDirs: string[] = [];
  for (const d of ["src", "lib", "app", "packages"]) {
    if (has(d) && fs.statSync(path.join(root, d)).isDirectory()) {
      sourceDirs.push(`${d}/**`);
      confirmed(`architecture: source directory ${d}/`, `${d}/`);
    }
  }

  const testSignals: string[] = [];
  for (const t of ["test", "tests", "__tests__"]) {
    if (has(t)) {
      testSignals.push(`${t}/**`);
      confirmed(`testing: test directory ${t}/`, `${t}/`);
    }
  }
  for (const cfg of ["vitest.config.ts", "vitest.config.js", "jest.config.js", "jest.config.ts", "playwright.config.ts"]) {
    if (has(cfg)) {
      testSignals.push(cfg);
      confirmed(`testing: test configuration ${cfg}`, cfg);
    }
  }
  const scripts = (packageJson?.scripts as Record<string, string>) ?? {};
  for (const s of ["test", "build", "lint"]) {
    if (scripts[s]) confirmed(`testing: npm script "${s}": ${scripts[s]}`, "package.json");
  }

  const infraSignals: string[] = [];
  for (const i of ["cdk.json", "terraform", "infra", "infrastructure", "cloudformation"]) {
    if (has(i)) {
      infraSignals.push(i.includes(".") ? i : `${i}/**`);
      confirmed(`operations: infrastructure signal ${i}`, i);
    }
  }
  const ciSignals: string[] = [];
  if (has(".github/workflows")) {
    ciSignals.push(".github/workflows/**");
    confirmed("operations: GitHub Actions workflows present", ".github/workflows/");
  }
  const docsSignals: string[] = [];
  for (const d of ["docs", "README.md"]) {
    if (has(d)) {
      docsSignals.push(d);
      confirmed(`architecture: documentation ${d}`, d);
    }
  }
  const hasGit = has(".git");
  if (hasGit) confirmed("operations: git repository metadata present", ".git/");

  const entryPoints: string[] = [];
  if (typeof packageJson?.main === "string") entryPoints.push(packageJson.main);
  if (packageJson?.bin && typeof packageJson.bin === "object") entryPoints.push(...Object.values(packageJson.bin as Record<string, string>));
  for (const e of entryPoints) inferred(`architecture: entry point ${e}`, "package.json");

  // Env files: filename detection only. Values are never read or printed.
  for (const envFile of [".env", ".env.local", ".env.example"]) {
    if (has(envFile)) confirmed(`operations: environment file ${envFile} exists (values never read by Poimen)`, envFile);
  }

  if (has(".poimen-project/project.yaml")) confirmed("architecture: existing Poimen project state", ".poimen-project/project.yaml");

  facts.push({ fact: "domain: business-domain purpose and invariants", classification: "UNKNOWN" });

  return {
    facts,
    packageJson,
    hasTsconfig,
    hasCdkJson,
    hasAwsCdkDependency,
    sourceDirs,
    testSignals,
    infraSignals,
    docsSignals,
    ciSignals,
    hasGit,
    entryPoints,
  };
}
