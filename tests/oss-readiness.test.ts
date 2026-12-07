import { describe, expect, it } from "./test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { loadFramework } from "../src/config/framework-loader.js";

const repoRoot = path.resolve(import.meta.dirname, "..");

describe("open-source readiness", () => {
  it("keeps package metadata publish-ready", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
    expect(manifest.name).toBe("poimen");
    expect(manifest.license).toBe("MIT");
    expect(manifest.engines.node).toBe("^22.13.0 || >=23.5.0");
  });

  it("states the exact supported Node.js range wherever prerequisites are listed", () => {
    const range = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8")).engines.node as string;
    for (const file of ["README.md", "CONTRIBUTING.md"]) {
      // Inside a Markdown table a pipe is written \| and renders as |.
      const text = fs.readFileSync(path.join(repoRoot, file), "utf8").replaceAll("\\|", "|");
      expect(text).toContain(`\`${range}\``);
      expect(/Node\.js 22\.13 or newer/.test(text)).toBe(false);
    }
    const readme = fs.readFileSync(path.join(repoRoot, "README.md"), "utf8").replaceAll("\\|", "|");
    expect(readme.match(new RegExp(range.replaceAll(/[.^|]/g, "\\$&"), "g"))?.length).toBeGreaterThanOrEqual(2);
  });

  it("keeps every README table row to its header's cell count (R-08)", () => {
    let cells = 0;
    for (const line of fs.readFileSync(path.join(repoRoot, "README.md"), "utf8").split(/\r?\n/)) {
      if (!line.startsWith("|")) { cells = 0; continue; }
      const count = line.split(/(?<!\\)\|/).length;
      cells ||= count;
      expect(count).toBe(cells);
    }
  });

  it("release workflow separates verification from publication", async () => {
    const { parse } = await import("yaml");
    const text = fs.readFileSync(path.join(repoRoot, ".github/workflows/release.yml"), "utf8");
    const workflow = parse(text);
    const { verify, publish } = workflow.jobs;
    expect(Object.keys(workflow.jobs).sort()).toEqual(["publish", "verify"]);
    expect(workflow.permissions).toEqual({ contents: "read" });
    // verify runs untrusted ref code: read-only, no OIDC token.
    expect(verify.permissions).toEqual({ contents: "read" });
    expect(verify.permissions["id-token"]).toBeUndefined();
    expect(verify.environment).toBeUndefined();
    const verifyRuns = verify.steps.map((step: any) => String(step.run ?? "")).join("\n");
    for (const command of ["npm ci", "npm test", "npm pack", "npm run test:package"]) expect(verifyRuns).toContain(command);
    expect(verify.steps.some((step: any) => /^actions\/upload-artifact@[0-9a-f]{40}\b/.test(step.uses ?? ""))).toBe(true);
    // publish: gated, protected, minimal permissions, publishes only the verified tarball.
    expect(publish.needs).toBe("verify");
    expect(publish.environment).toBe("npm-publish");
    expect(publish.permissions).toEqual({ contents: "read", "id-token": "write" });
    expect(publish.if).toContain("inputs.dry_run");
    expect(publish.if).toContain("refs/heads/master");
    expect(publish.if).toContain("refs/tags/");
    const publishUses = publish.steps.map((step: any) => String(step.uses ?? ""));
    expect(publishUses.some((uses: string) => uses.startsWith("actions/checkout"))).toBe(false);
    expect(publishUses.some((uses: string) => /^actions\/download-artifact@[0-9a-f]{40}\b/.test(uses))).toBe(true);
    const publishRuns = publish.steps.map((step: any) => String(step.run ?? "")).join("\n");
    expect(publishRuns).not.toContain("npm ci");
    expect(publishRuns).toMatch(/npm publish "release\/\$\{TARBALL\}"/);
    expect(publishRuns).toContain("--ignore-scripts");
    expect(publishRuns).toContain("--provenance");
    expect(publishRuns).toContain("--tag beta");
    // Every third-party action is pinned to a full commit SHA.
    for (const job of [verify, publish]) {
      for (const step of job.steps) if (step.uses) expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
    }
  });

  it("contains no residual client-specific naming outside build output", () => {
    // Assemble the term at runtime so this assertion file is not itself a match.
    const clientTerm = ["kon", "ovo"].join("");
    let matches: string[] = [];
    try {
      const output = execFileSync("git", ["grep", "-il", clientTerm], {
        cwd: repoRoot,
        encoding: "utf8",
      });
      matches = output.split("\n").filter(Boolean);
    } catch (error: any) {
      if (error.status !== 1) throw error;
    }
    expect(matches).toEqual([]);
  });

  it("public README exposes only beta-supported adapters", () => {
    const readme = fs.readFileSync(path.join(repoRoot, "README.md"), "utf8");
    const entries = Object.entries<any>(loadFramework().adapterCatalog);
    const publicIds = entries.filter(([, value]) => value.release_support === "beta").map(([id]) => id);
    const internalIds = entries.filter(([, value]) => value.release_support !== "beta").map(([id]) => id);
    expect(publicIds).toHaveLength(3);
    for (const id of internalIds) {
      expect(readme).not.toContain(id);
    }
  });
});

describe("source-checkout install path", () => {
  it("every rebuild leaves the declared bin entry executable so a linked `poimen` keeps working", () => {
    const root = repoRoot;
    const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    expect(manifest.scripts.postbuild).toBe("node scripts/finalize-build.mjs");
    if (process.platform === "win32") return;
    for (const relative of Object.values(manifest.bin) as string[]) {
      expect((fs.statSync(path.join(root, relative)).mode & 0o111) !== 0).toBe(true);
    }
  });
});
