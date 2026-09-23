import { describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const RETIRED = [
  ["workspace", "init"].join("-"),
  ["workspace", "reviewer"].join("-"),
];

describe("retired workflow terminology", () => {
  it("is absent from project-owned executable and public sources", () => {
    const files = ["src", "framework", "design", "README.md", "AGENTS.md"]
      .flatMap((entry) => collect(path.join(ROOT, entry)))
      .filter((file) => !file.endsWith("framework/architecture/decision-log.md"))
      .filter((file) => !file.endsWith("framework/architecture/source-audit.md"));
    const matches = files.flatMap((file) => {
      const text = fs.readFileSync(file, "utf8").toLowerCase();
      return RETIRED.filter((term) => text.includes(term)).map((term) => `${path.relative(ROOT, file)}: ${term}`);
    });
    expect(matches).toEqual([]);
  });
});

function collect(target: string): string[] {
  if (!fs.existsSync(target)) return [];
  const stat = fs.statSync(target);
  if (stat.isFile()) return [target.replaceAll("\\", "/")];
  return fs.readdirSync(target, { withFileTypes: true }).flatMap((entry) =>
    collect(path.join(target, entry.name)));
}
