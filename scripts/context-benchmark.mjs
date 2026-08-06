import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { runContextBenchmark } from "../dist/context/benchmark.js";

const roots = [];
const namespace = "benchmark";

function gitRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-context-benchmark-"));
  roots.push(root);
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  return root;
}

function document(id, relevant, ordinal) {
  const topic = relevant ? "order-routing" : `unrelated-${ordinal}`;
  const trigger = relevant ? "src/orders/**" : `src/unrelated-${ordinal}/**`;
  const state = relevant ? "approved" : (["draft", "stale", "conflicted"][Math.max(0, ordinal - 1)] ?? "approved");
  const relationship = ordinal === 3 ? "\nrelationships: [{ type: supersedes, target: retired-background }]" : "";
  return `---\nfeature: ${id}\ncategory: business\nstatus: ${state}\ntrust: ${state}\ntopic_triggers: [${topic}]\npath_triggers: [${trigger}]\nlast_validated: 2026-08-01\nevidence: [fixture]${relationship}\n---\n# ${id}\n${"evidence ".repeat(600 + ordinal * 10)}\n`;
}

function workspace(repoCount, referenceOnlyLast = false) {
  const controlRoot = gitRepo();
  const repos = [];
  const connections = {};
  for (let index = 0; index < repoCount; index += 1) {
    const repoId = `service-${String(index + 1).padStart(2, "0")}`;
    const root = gitRepo();
    const referenceOnly = referenceOnlyLast && index === repoCount - 1;
    repos.push({ id: repoId, enabled: true, knowledge: { initialization_status: referenceOnly ? "registered" : "initialized", placement_policy: referenceOnly ? "reference-only" : "target-repo" } });
    connections[repoId] = { path: root };
    if (referenceOnly) continue;
    const knowledge = path.join(root, `.${namespace}-project`, "knowledge", "business");
    fs.mkdirSync(knowledge, { recursive: true });
    const files = [];
    for (let doc = 0; doc < 4; doc += 1) {
      const name = `${doc === 0 ? "order-routing" : `background-${doc}`}.md`;
      files.push(name);
      fs.writeFileSync(path.join(knowledge, name), document(name.replace(".md", ""), doc === 0 && index === 0, doc));
    }
    fs.writeFileSync(path.join(knowledge, "..", "index.md"), `---\nlayout: repo-feature-oriented\nrepo_id: ${repoId}\nscan_mode: full\ncoverage: benchmark\nstatus: approved\ntrust: approved\n---\n${files.map((file) => `- [${file}](business/${file})`).join("\n")}\n`);
  }
  return {
    controlRoot, namespace,
    project: { repo: { id: "control-hub" }, context: { mode: "knowledge-aware" }, workspace: { role: "root", repos } },
    local: { repo_connections: connections }, taskId: "BENCH-1", phase: "analysis",
    repositories: { primary: repos[0].id, supporting: repos.slice(1).map((repo) => repo.id) },
    changedPaths: ["src/orders/OrderRouter.ts"], topics: ["order-routing"], now: "2026-08-04T12:00:00.000Z",
  };
}

try {
  const single = workspace(1);
  const five = workspace(5, true);
  const twenty = workspace(20, true);
  const results = [
    runContextBenchmark("single-repository-knowledge-aware", { ...single, contextMode: "knowledge-aware" }),
    runContextBenchmark("five-repository-knowledge-aware", { ...five, contextMode: "knowledge-aware" }),
    runContextBenchmark("five-repository-cost-optimized", { ...five, contextMode: "cost-optimized" }),
    runContextBenchmark("twenty-repository-cost-optimized", { ...twenty, contextMode: "cost-optimized" }),
  ];
  process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
} finally {
  for (const root of roots.reverse()) fs.rmSync(root, { recursive: true, force: true });
}
