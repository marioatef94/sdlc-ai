import { describe, expect, it } from "./test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { loadFramework } from "../src/config/framework-loader.js";
import { buildDocsData } from "../scripts/docs-lib.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..");

describe("open-source readiness", () => {
  it("keeps package metadata publish-ready", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
    expect(manifest.name).toBe("poimen");
    expect(manifest.license).toBe("MIT");
    expect(manifest.engines.node).toBe(">=22");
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

  it("public README and generated docs expose only beta-supported adapters", () => {
    const readme = fs.readFileSync(path.join(repoRoot, "README.md"), "utf8");
    const docsData = JSON.stringify(buildDocsData(repoRoot));
    const entries = Object.entries<any>(loadFramework().adapterCatalog);
    const publicIds = entries.filter(([, value]) => value.release_support === "beta").map(([id]) => id);
    const internalIds = entries.filter(([, value]) => value.release_support !== "beta").map(([id]) => id);
    expect(publicIds).toHaveLength(3);
    for (const id of internalIds) {
      expect(readme).not.toContain(id);
      expect(docsData).not.toContain(id);
    }
  });
});
