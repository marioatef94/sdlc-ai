import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { cleanup, makeDeps, makeRepo, snapshot, snapshotsEqual } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { runTaskDashboardCommand } from "../../src/commands/task-view-command.js";
import { loadTaskDashboard } from "../../src/reporting/task-dashboard.js";
import { loadPhaseSummary } from "../../src/reporting/phase-summary.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

describe("task dashboard artifact loading", () => {
  it("loads a valid task through paths.tasks and renders without writing or leaking local paths", async () => {
    const root = makeRepo(); dirs.push(root);
    const { deps } = makeDeps({ probeVersion: (command) => ({ ok: true, output: `${command} 1.2.3` }) });
    expect(await runConfigCommand(root, { agent: ["claude-code"], dryRun: false, yes: true }, deps)).toBe(0);
    const project: any = parseYaml(fs.readFileSync(path.join(root, ".poimen-project", "project.yaml"), "utf8"));
    const manifest: any = parseYaml(fs.readFileSync(path.join(process.cwd(), "framework", "templates", "task-manifest.yaml"), "utf8"));
    manifest.task = { id: "TASK-9", title: "Example <task>" }; manifest.repos.primary = project.repo.id;
    manifest.lifecycle.current_phase = "testing";
    const dir = path.join(root, ".poimen-local", "tasks", "TASK-9"); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "manifest.yaml"), stringifyYaml(manifest));
    const before = snapshot(root);
    const report = loadTaskDashboard(root, "TASK-9");
    expect(report.task.id).toBe("TASK-9");
    expect(report.testing.status).toBe("unavailable");
    const output = makeDeps();
    expect(runTaskDashboardCommand(root, "TASK-9", "html", output.deps)).toBe(0);
    expect(output.output.join("\n")).toContain("&lt;task&gt;");
    expect(output.output.join("\n")).not.toContain(root);
    expect(snapshotsEqual(before, snapshot(root))).toBe(true);
  });

  it("loads local testing evidence with tracked task history and keeps legacy reports readable", async () => {
    const root = makeRepo(); dirs.push(root);
    const { deps } = makeDeps({ probeVersion: (command) => ({ ok: true, output: `${command} 1.2.3` }) });
    expect(await runConfigCommand(root, { agent: ["claude-code"], taskHistory: "tracked", dryRun: false, yes: true }, deps)).toBe(0);
    const project = parseYaml(fs.readFileSync(path.join(root, ".poimen-project", "project.yaml"), "utf8"));
    const manifest = parseYaml(fs.readFileSync(path.join(process.cwd(), "framework", "templates", "task-manifest.yaml"), "utf8"));
    const task = { id: "TASK-10", title: "Tracked task" };
    manifest.task = task;
    manifest.repos.primary = project.repo.id;
    manifest.lifecycle.current_phase = "testing";
    const tracked = path.join(root, ".poimen-project", "tasks", task.id);
    const local = path.join(root, ".poimen-local", "tasks", task.id);
    fs.mkdirSync(tracked, { recursive: true });
    fs.writeFileSync(path.join(tracked, "manifest.yaml"), stringifyYaml(manifest));

    const report = JSON.parse(fs.readFileSync(path.join(process.cwd(), "framework", "reporting", "fixtures", "lifecycle-testing-demo.json"), "utf8"));
    report.task = task;
    const failures = report.test_cases.filter((row: { status: string }) => row.status === "EXECUTED-FAIL");
    expect(failures.length).toBeGreaterThan(0);
    for (const dir of [tracked, local]) {
      fs.mkdirSync(path.join(dir, "reports"), { recursive: true });
      fs.writeFileSync(path.join(dir, "reports", "testing-results.json"), JSON.stringify(report));
      expect(loadTaskDashboard(root, task.id).testing.counts["EXECUTED-FAIL"]).toBe(failures.length);
      expect(loadPhaseSummary(root, task.id).attention.some(item => item.text.includes(`${failures.length} failing test(s)`))).toBe(true);
      fs.rmSync(path.join(dir, "reports", "testing-results.json"));
    }
  });
});
