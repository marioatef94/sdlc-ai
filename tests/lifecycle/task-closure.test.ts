import { describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { loadFramework } from "../../src/config/framework-loader.js";
import { SchemaValidator } from "../../src/validation/schema-validator.js";
import { CliError } from "../../src/types/index.js";
import { stringify as stringifyYaml } from "yaml";
import { cleanup, makeDeps, makeRepo } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { runApproveCommand } from "../../src/commands/approve-command.js";
import { discoverNamespace } from "../../src/framework/namespace-discovery.js";
import {
  applyApprove,
  applyAbandon,
  buildFourWayMenu,
  checkAbandonEligibility,
  checkApproveEligibility,
  emptyDisposition,
  isAiIdentity,
  isTaskTerminal,
  type TaskClosureManifest,
} from "../../src/lifecycle/task-closure.js";

function baseManifest(overrides: Partial<TaskClosureManifest> = {}): TaskClosureManifest {
  return {
    task: { id: "T-1" },
    lifecycle: {
      current_phase: "human-review",
      execution_mode: "manual",
      disposition: emptyDisposition(),
    },
    phases: {
      testing: "passed",
      ai_review: "passed",
    },
    approvals: {
      human_review: {
        status: "pending",
        decided_by: null,
        decided_at: null,
        conditions: [],
        source_reference: null,
        reason: "",
        history: [],
      },
    },
    review_findings: [],
    ...overrides,
  } as TaskClosureManifest;
}

const decision = { decidedBy: "alex.reviewer", decidedAt: "2026-08-11T12:00:00Z", sourceReference: "conversation-123" };

describe("task-closure: approve eligibility", () => {
  it("allows a reasoned Tasks skip in a full workflow without bypassing readiness, testing or review", () => {
    const ctx = loadFramework();
    const manifest = parseYaml(ctx.readText("templates/task-manifest.yaml"));
    manifest.lifecycle.current_phase = "human-review";
    for (const phase of manifest.lifecycle.workflow_selection.selected) if (phase !== "human_review") manifest.phases[phase] = "passed";
    manifest.phases.readiness_validation = "passed";
    manifest.phases.tasks = "skipped";
    manifest.lifecycle.workflow_selection.status.tasks = "skipped";
    const eligible = () => checkApproveEligibility(manifest, { verdict: "PASS" }).eligible;
    expect(eligible()).toBe(false);
    manifest.lifecycle.tasks_skip_reason = "One explicit edit in the approved plan";
    new SchemaValidator(ctx).assertValid("task-manifest.schema.json", manifest, "task manifest");
    expect(eligible()).toBe(true);
    expect(checkApproveEligibility(manifest, { verdict: "BLOCKED" }).eligible).toBe(false);
    for (const phase of ["plan", "readiness_validation", "testing", "ai_review"]) {
      manifest.phases[phase] = "failed";
      expect(eligible()).toBe(false);
      manifest.phases[phase] = "passed";
    }
  });

  it("is eligible when every condition holds", () => {
    const result = checkApproveEligibility(baseManifest());
    expect(result.eligible).toBe(true);
    expect(result.reasons).toEqual([]);
  });

  it("is blocked when testing has not passed", () => {
    const result = checkApproveEligibility(baseManifest({ phases: { testing: "pending", ai_review: "passed" } }));
    expect(result.eligible).toBe(false);
    expect(result.reasons.some((r) => r.includes("phases.testing"))).toBe(true);
  });

  it("is blocked when ai_review has not passed", () => {
    const result = checkApproveEligibility(baseManifest({ phases: { testing: "passed", ai_review: "pending" } }));
    expect(result.eligible).toBe(false);
    expect(result.reasons.some((r) => r.includes("phases.ai_review"))).toBe(true);
  });

  it("accepts conditionally-passed as a passing status", () => {
    const result = checkApproveEligibility(baseManifest({ phases: { testing: "conditionally-passed", ai_review: "conditionally-passed" } }));
    expect(result.eligible).toBe(true);
  });

  it("is blocked by an unresolved BLOCKED review finding", () => {
    const result = checkApproveEligibility(baseManifest({ review_findings: [{ id: "F-1", status: "BLOCKED" }] }));
    expect(result.eligible).toBe(false);
    expect(result.reasons.some((r) => r.includes("BLOCKED"))).toBe(true);
  });

  it("treats a lowercase blocked finding as blocking", () => {
    expect(checkApproveEligibility(baseManifest({ review_findings: [{ id: "F-1", status: "blocked" }] })).eligible).toBe(false);
  });

  it("is blocked when review.md disagrees with a passing manifest", () => {
    for (const review of [{ verdict: "BLOCKED" }, { verdict: "UNAVAILABLE" }, { unreadable: true }]) {
      expect(checkApproveEligibility(baseManifest(), review).eligible).toBe(false);
    }
    expect(checkApproveEligibility(baseManifest(), { verdict: "WARN" }).eligible).toBe(true);
  });

  it("is blocked when current_phase is not human-review", () => {
    const result = checkApproveEligibility(baseManifest({ lifecycle: { current_phase: "implementation", execution_mode: "manual" } }));
    expect(result.eligible).toBe(false);
  });

  it("is blocked when approvals.human_review.status is not pending", () => {
    const manifest = baseManifest();
    manifest.approvals.human_review.status = "approved";
    const result = checkApproveEligibility(manifest);
    expect(result.eligible).toBe(false);
  });

  it("auto-mode task awaiting human review still requires the approve workflow — auto_run alone is insufficient", () => {
    // auto_run has no field in TaskClosureManifest; the point is execution_mode/auto state
    // is never consulted by checkApproveEligibility at all — only phase/approval/review state.
    const manual = checkApproveEligibility(baseManifest({ lifecycle: { current_phase: "human-review", execution_mode: "manual", disposition: emptyDisposition() } }));
    const auto = checkApproveEligibility(baseManifest({ lifecycle: { current_phase: "human-review", execution_mode: "auto", disposition: emptyDisposition() } }));
    expect(manual.eligible).toBe(auto.eligible);
    expect(manual.eligible).toBe(true);
  });

  it("is blocked once a disposition already exists", () => {
    const result = checkApproveEligibility(baseManifest({ lifecycle: { current_phase: "human-review", execution_mode: "manual", disposition: { ...emptyDisposition(), state: "approved" } } }));
    expect(result.eligible).toBe(false);
  });
});

describe("task-closure: applyApprove", () => {
  it("persists disposition and approvals.human_review with genuine metadata, preserving history", () => {
    const manifest = baseManifest();
    const next = applyApprove(manifest, decision);
    expect(next.lifecycle.disposition?.state).toBe("approved");
    expect(next.lifecycle.disposition?.decided_by).toBe("alex.reviewer");
    expect(next.lifecycle.disposition?.decided_at).toBe("2026-08-11T12:00:00Z");
    expect(next.lifecycle.disposition?.source_reference).toBe("conversation-123");
    expect(next.lifecycle.current_phase).toBe("done");
    expect(next.approvals.human_review.status).toBe("approved");
    expect(next.approvals.human_review.decided_by).toBe("alex.reviewer");
    // The prior record was an undecided pending placeholder, not a decision, so
    // approval history (decisions only, per the schema) stays empty.
    expect(next.approvals.human_review.history).toHaveLength(0);
    // original object is untouched (pure function)
    expect(manifest.lifecycle.current_phase).toBe("human-review");
  });

  it("allows a subsequent Requirements invocation once approved", () => {
    const next = applyApprove(baseManifest(), decision);
    expect(isTaskTerminal(next)).toBe(true);
  });

  it("throws and does not mutate when ineligible", () => {
    const manifest = baseManifest({ phases: { testing: "pending", ai_review: "passed" } });
    expect(() => applyApprove(manifest, decision)).toThrow(CliError);
    expect(manifest.lifecycle.disposition?.state).toBe("none");
  });

  it("rejects a known AI identity as decided_by", () => {
    expect(() => applyApprove(baseManifest(), { ...decision, decidedBy: "Claude" })).toThrow(CliError);
    expect(() => applyApprove(baseManifest(), { ...decision, decidedBy: "gpt-5-agent" })).toThrow(CliError);
    expect(() => applyApprove(baseManifest(), { ...decision, decidedBy: "poimen-agent" })).toThrow(CliError);
  });
});

describe("task-closure: abandon", () => {
  it("is eligible from a non-terminal, non-human-review phase", () => {
    const manifest = baseManifest({ lifecycle: { current_phase: "implementation", execution_mode: "manual", disposition: emptyDisposition() } });
    expect(checkAbandonEligibility(manifest).eligible).toBe(true);
  });

  it("records disposition abandoned, preserves approvals.human_review untouched, deletes nothing", () => {
    const manifest = baseManifest();
    const next = applyAbandon(manifest, decision);
    expect(next.lifecycle.disposition?.state).toBe("abandoned");
    expect(next.lifecycle.disposition?.decided_by).toBe("alex.reviewer");
    expect(next.lifecycle.current_phase).toBe("done");
    // approvals.human_review is left exactly as it was — never forced to approved/rejected
    expect(next.approvals.human_review.status).toBe("pending");
    expect(next.approvals.human_review).toEqual(manifest.approvals.human_review);
  });

  it("allows a subsequent Requirements invocation once abandoned", () => {
    const next = applyAbandon(baseManifest(), decision);
    expect(isTaskTerminal(next)).toBe(true);
  });

  it("is blocked once a disposition already exists (idempotent, no double-abandon)", () => {
    const manifest = baseManifest({ lifecycle: { current_phase: "human-review", execution_mode: "manual", disposition: { ...emptyDisposition(), state: "abandoned" } } });
    expect(checkAbandonEligibility(manifest).eligible).toBe(false);
    expect(() => applyAbandon(manifest, decision)).toThrow(CliError);
  });

  it("rejects a known AI identity as decided_by", () => {
    expect(() => applyAbandon(baseManifest(), { ...decision, decidedBy: "codex" })).toThrow(CliError);
  });

});

describe("task-closure: source has no reachable destructive fs/git call", () => {
  it("the task-closure.ts source contains no fs, child_process, or git-mutating call", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const source = fs.readFileSync(path.resolve(here, "../../src/lifecycle/task-closure.ts"), "utf8");
    expect(source).not.toMatch(/from ["']node:fs["']|from ["']fs["']/);
    expect(source).not.toMatch(/child_process|execSync|spawn\(/);
    expect(source).not.toMatch(/rimraf|rm -rf|git branch -[dD]|worktree remove|git reset|git clean|git stash/);
  });
});

describe("task-closure: Stop and wait / Other", () => {
  it("buildFourWayMenu never marks a default; stop and other never mutate", () => {
    const manifest = baseManifest();
    const menu = buildFourWayMenu("T-100", manifest);
    expect(menu.map((o) => o.choice)).toEqual(["stop", "approve", "abandon", "other"]);
    expect(menu.find((o) => o.choice === "approve")!.enabled).toBe(true);
    expect(menu.find((o) => o.choice === "abandon")!.enabled).toBe(true);
    // No option carries any "default"/"selected" marker field at all.
    for (const option of menu) expect((option as any).default).toBeUndefined();
  });

  it("shows Approve disabled with the exact reason when ineligible", () => {
    const manifest = baseManifest({ phases: { testing: "pending", ai_review: "passed" } });
    const menu = buildFourWayMenu("T-100", manifest);
    const approve = menu.find((o) => o.choice === "approve")!;
    expect(approve.enabled).toBe(false);
    expect(approve.reason).toContain("phases.testing");
  });
});

describe("task-closure: isAiIdentity", () => {
  it("flags known AI-identity sentinels case-insensitively", () => {
    expect(isAiIdentity("Claude")).toBe(true);
    expect(isAiIdentity("codex-assistant")).toBe(true);
    expect(isAiIdentity("alex.reviewer")).toBe(false);
    expect(isAiIdentity(null)).toBe(false);
  });
});

describe("task-closure: isTaskTerminal", () => {
  it("is false for a genuinely active task", () => {
    expect(isTaskTerminal({ lifecycle: { current_phase: "implementation", execution_mode: "manual", disposition: emptyDisposition() } })).toBe(false);
  });

  it("treats manifests without a disposition field as non-terminal, not an error", () => {
    expect(isTaskTerminal({ lifecycle: { current_phase: "implementation", execution_mode: "manual" } })).toBe(false);
  });
});

describe("task-manifest.schema.json: disposition is additive and optional", () => {
  it("an old manifest fixture without disposition still validates", () => {
    const ctx = loadFramework();
    const schemas = new SchemaValidator(ctx);
    const manifest = parseYaml(ctx.readText("templates/task-manifest.yaml")) as any;
    expect(manifest.lifecycle.disposition).toBeUndefined();
    schemas.assertValid("task-manifest.schema.json", manifest, "legacy manifest without disposition");
  });

  it("a manifest with a fully-populated approved disposition validates", () => {
    const ctx = loadFramework();
    const schemas = new SchemaValidator(ctx);
    const manifest = parseYaml(ctx.readText("templates/task-manifest.yaml")) as any;
    manifest.lifecycle.disposition = {
      state: "approved",
      decided_by: "alex.reviewer",
      decided_at: "2026-08-11T12:00:00Z",
      source_reference: "conversation-123",
      reason: "",
      history: [],
    };
    schemas.assertValid("task-manifest.schema.json", manifest, "manifest with approved disposition");
  });

  it("rejects an approved disposition with a null decided_by", () => {
    const ctx = loadFramework();
    const schemas = new SchemaValidator(ctx);
    const manifest = parseYaml(ctx.readText("templates/task-manifest.yaml")) as any;
    manifest.lifecycle.disposition = {
      state: "approved", decided_by: null, decided_at: null, source_reference: null, reason: "", history: [],
    };
    expect(schemas.isValid("task-manifest.schema.json", manifest)).toBe(false);
  });
});

// R12 regression: recording approval rewrites the task manifest through applyStaged and
// must keep a private (0600) manifest private instead of widening it to the umask default.
describe("approve command: manifest permissions", () => {
  it("keeps a 0600 task manifest at 0600 after approval (POSIX)", async () => {
    if (process.platform === "win32") return;
    const root = makeRepo();
    const previous = process.umask(0o022);
    try {
      const configured = await runConfigCommand(root, { agent: ["claude-code"], dryRun: false, yes: false }, makeDeps().deps);
      expect(configured).toBe(0);
      const discovery = discoverNamespace(root);
      if (discovery.status !== "configured") throw new Error("fixture namespace is not configured");
      const manifestFile = path.join(root, discovery.ns.tasksDir, "T-1", "manifest.yaml");
      fs.mkdirSync(path.dirname(manifestFile), { recursive: true });
      const mismatch = stringifyYaml(baseManifest({ task: { id: "T-99" } }));
      fs.writeFileSync(manifestFile, mismatch);
      for (const disposition of ["approve", "abandon"] as const) {
        await expect(runApproveCommand(root, { taskId: "T-1", disposition, decidedBy: "a.human", sourceReference: "ref-1", json: true }, makeDeps().deps)).rejects.toThrow(/identity mismatch/);
        expect(fs.readFileSync(manifestFile, "utf8")).toBe(mismatch);
      }
      fs.writeFileSync(manifestFile, stringifyYaml(baseManifest()), { mode: 0o600 });
      fs.chmodSync(manifestFile, 0o600);
      fs.writeFileSync(path.join(path.dirname(manifestFile), "review.md"), "## Verdict (M)\nSTATUS: BLOCKED\n");
      expect(await runApproveCommand(root, { taskId: "T-1", disposition: "approve", decidedBy: "a.human", sourceReference: "ref-1", json: true }, makeDeps().deps)).toBe(1);
      fs.writeFileSync(path.join(path.dirname(manifestFile), "review.md"), "## Verdict (M)\nSTATUS: PASS\n");
      const code = await runApproveCommand(root, { taskId: "T-1", disposition: "approve", decidedBy: "a.human", sourceReference: "ref-1", json: true }, makeDeps().deps);
      expect(code).toBe(0);
      expect(parseYaml(fs.readFileSync(manifestFile, "utf8")).approvals.human_review.status).toBe("approved");
      expect(fs.statSync(manifestFile).mode & 0o777).toBe(0o600);
    } finally {
      process.umask(previous);
      cleanup(root);
    }
  });
});

// Review-4 N-1: an ambiguous review.md must block `poimen approve` end to end, also for a manifest without a
// workflow selection, while the shipped template filled in normally (with a code snippet) still approves.
describe("approve command: ambiguous review.md fails closed", () => {
  it("refuses ambiguous or blocking reports and approves a normal filled template", async () => {
    const root = makeRepo();
    try {
      expect(await runConfigCommand(root, { agent: ["claude-code"], dryRun: false, yes: false }, makeDeps().deps)).toBe(0);
      const discovery = discoverNamespace(root);
      if (discovery.status !== "configured") throw new Error("fixture namespace is not configured");
      const taskDir = path.join(root, discovery.ns.tasksDir, "T-1");
      const manifestFile = path.join(taskDir, "manifest.yaml");
      fs.mkdirSync(taskDir, { recursive: true });
      fs.writeFileSync(manifestFile, stringifyYaml(baseManifest()));
      const template = fs.readFileSync(path.join(process.cwd(), "framework", "templates", "review.md"), "utf8");
      const fill = (word: string, details: string) => template.replace("STATUS: PASS | WARN | BLOCKED", `STATUS: ${word}`).replace("DETAILS: …", `DETAILS: ${details}`);
      const approve = async (report: string) => {
        fs.writeFileSync(path.join(taskDir, "review.md"), report);
        const { deps, output } = makeDeps();
        const code = await runApproveCommand(root, { taskId: "T-1", disposition: "approve", decidedBy: "a.human", sourceReference: "ref-1", json: true }, deps);
        return { code, reasons: (JSON.parse(output.join("\n")) as { reasons: string[] }).reasons.join("\n") };
      };
      const strayFence = await approve(fill("PASS", "see\n```\nlog"));
      expect(strayFence.code).toBe(1);
      expect(strayFence.reasons).toContain("review.md has no clear verdict (a code fence opened on line");
      expect(strayFence.reasons).toContain("Close every code fence");
      const hiddenBlocked = await approve(fill("BLOCKED", "see\n```js\nx\n```") + "\n## Notes\n```\nlog\n");
      expect(hiddenBlocked.code).toBe(1);
      expect(hiddenBlocked.reasons).toContain("review.md verdict is BLOCKED");
      expect((await approve(`${fill("PASS", "ok")}\n## Notes\n\n\`\`\`\nSTATUS: BLOCKED\n\`\`\`\n`)).code).toBe(1);
      expect(parseYaml(fs.readFileSync(manifestFile, "utf8")).approvals.human_review.status).toBe("pending");
      const normal = await approve(fill("WARN", "one Low finding; repro:\n```js\nconst x = 1;\n```"));
      expect(normal.code).toBe(0);
      expect(parseYaml(fs.readFileSync(manifestFile, "utf8")).approvals.human_review.status).toBe("approved");
    } finally {
      cleanup(root);
    }
  });
});

describe("approve command: forbidden hand-written selection", () => {
  it("refuses approval for a code change selected without independent AI review", async () => {
    const root = makeRepo();
    try {
      expect(await runConfigCommand(root, { agent: ["claude-code"], dryRun: false, yes: false }, makeDeps().deps)).toBe(0);
      const discovery = discoverNamespace(root);
      if (discovery.status !== "configured") throw new Error("fixture namespace is not configured");
      const manifestFile = path.join(root, discovery.ns.tasksDir, "T-1", "manifest.yaml");
      fs.mkdirSync(path.dirname(manifestFile), { recursive: true });
      const selected = ["requirements", "implementation", "human_review"];
      const manifest = baseManifest();
      manifest.lifecycle.workflow_selection = { kind: "custom", mode: "manual", selected, amendments: [],
        status: { requirements: "completed", analysis: "skipped", clarification: "skipped", plan: "skipped", tasks: "skipped", implementation: "completed", testing: "skipped", ai_review: "skipped", human_review: "pending" } };
      manifest.phases = { requirements: "passed", implementation: "passed", analysis: "skipped", clarification: "skipped", plan: "skipped", tasks: "skipped", testing: "skipped", ai_review: "skipped", readiness_validation: "skipped", human_review: "pending" };
      fs.writeFileSync(manifestFile, stringifyYaml(manifest));
      const code = await runApproveCommand(root, { taskId: "T-1", disposition: "approve", decidedBy: "a.human", sourceReference: "ref-1", json: true }, makeDeps().deps);
      expect(code).toBe(1);
      expect(parseYaml(fs.readFileSync(manifestFile, "utf8")).approvals.human_review.status).toBe("pending");
    } finally {
      cleanup(root);
    }
  });
});

// D-093: the closure record says where the human decided.
describe("approve command: closure channel", () => {
  for (const [agentSession, expected] of [[true, "agent-session"], [false, "terminal"]] as const) {
    it(`records channel ${expected}`, async () => {
      const root = makeRepo();
      try {
        expect(await runConfigCommand(root, { agent: ["claude-code"], dryRun: false, yes: false }, makeDeps().deps)).toBe(0);
        const discovery = discoverNamespace(root);
        if (discovery.status !== "configured") throw new Error("fixture namespace is not configured");
        const manifestFile = path.join(root, discovery.ns.tasksDir, "T-1", "manifest.yaml");
        fs.mkdirSync(path.dirname(manifestFile), { recursive: true });
        fs.writeFileSync(manifestFile, stringifyYaml(baseManifest()));
        const code = await runApproveCommand(root, { taskId: "T-1", disposition: "abandon", decidedBy: "a.human", sourceReference: "Claude Code session: chose Abandon", json: true, agentSession }, makeDeps().deps);
        expect(code).toBe(0);
        const saved = parseYaml(fs.readFileSync(manifestFile, "utf8"));
        expect(saved.lifecycle.disposition.state).toBe("abandoned");
        expect(saved.lifecycle.disposition.channel).toBe(expected);
      } finally {
        cleanup(root);
      }
    });
  }
});

describe("task manifest schema: closure channel", () => {
  it("accepts terminal and agent-session channels and rejects anything else", () => {
    const ctx = loadFramework();
    const schemas = new SchemaValidator(ctx);
    const manifest = parseYaml(ctx.readText("templates/task-manifest.yaml")) as any;
    manifest.lifecycle.disposition = { state: "abandoned", decided_by: "a.human", decided_at: "2026-12-02T10:00:00Z", source_reference: "Codex session", reason: "", history: [], channel: "agent-session" };
    expect(schemas.isValid("task-manifest.schema.json", manifest)).toBe(true);
    manifest.lifecycle.disposition.channel = "terminal";
    expect(schemas.isValid("task-manifest.schema.json", manifest)).toBe(true);
    manifest.lifecycle.disposition.channel = "chat-bot";
    expect(schemas.isValid("task-manifest.schema.json", manifest)).toBe(false);
  });
});

describe("approve command: normal manual task (N-03)", () => {
  it("approves a task created from the template whose selected phases all passed, with the selection status left at its template default", async () => {
    const root = makeRepo();
    try {
      expect(await runConfigCommand(root, { agent: ["claude-code"], dryRun: false, yes: false }, makeDeps().deps)).toBe(0);
      const discovery = discoverNamespace(root);
      if (discovery.status !== "configured") throw new Error("fixture namespace is not configured");
      const ctx = loadFramework();
      const manifest = parseYaml(ctx.readText("templates/task-manifest.yaml")) as any;
      manifest.task = { id: "T-N03", title: "Normal manual task" };
      manifest.lifecycle.current_phase = "human-review";
      manifest.lifecycle.execution_mode = "manual";
      manifest.lifecycle.workflow_selection.mode = "manual";
      for (const phase of ["requirements", "analysis", "clarification", "plan", "tasks", "implementation", "testing", "ai_review", "readiness_validation"]) manifest.phases[phase] = "passed";
      const statuses = Object.values(manifest.lifecycle.workflow_selection.status);
      expect(statuses.every((s) => s === "pending")).toBe(true); // nothing in the manual flow rewrites these
      const manifestFile = path.join(root, discovery.ns.tasksDir, "T-N03", "manifest.yaml");
      fs.mkdirSync(path.dirname(manifestFile), { recursive: true });
      fs.writeFileSync(manifestFile, stringifyYaml(manifest));
      fs.writeFileSync(path.join(path.dirname(manifestFile), "review.md"), "## Verdict (M)\nSTATUS: PASS\n");
      expect(await runApproveCommand(root, { taskId: "T-N03", disposition: "approve", decidedBy: "a.human", sourceReference: "ref-1", json: true }, makeDeps().deps)).toBe(0);
      expect(parseYaml(fs.readFileSync(manifestFile, "utf8")).approvals.human_review.status).toBe("approved");
      // An unfinished phase still blocks, even though the selection status looks the same.
      manifest.phases.testing = "pending"; manifest.approvals.human_review.status = "pending"; delete manifest.lifecycle.disposition;
      fs.writeFileSync(manifestFile, stringifyYaml(manifest));
      expect(await runApproveCommand(root, { taskId: "T-N03", disposition: "approve", decidedBy: "a.human", sourceReference: "ref-1", json: true }, makeDeps().deps)).toBe(1);
    } finally {
      cleanup(root);
    }
  });
});

describe("approve command: newest review round is authoritative (P-01)", () => {
  it("rejects a later blocking or unreadable round after an earlier pass, in either layout", async () => {
    const root = makeRepo();
    try {
      const configured = await runConfigCommand(root, { agent: ["claude-code"], dryRun: false, yes: false }, makeDeps().deps);
      expect(configured).toBe(0);
      const discovery = discoverNamespace(root);
      if (discovery.status !== "configured") throw new Error("fixture namespace is not configured");
      const manifestFile = path.join(root, discovery.ns.tasksDir, "T-P01", "manifest.yaml");
      fs.mkdirSync(path.dirname(manifestFile), { recursive: true });
      const attempt = async (review: string) => {
        const manifest = parseYaml(loadFramework().readText("templates/task-manifest.yaml")) as any;
        manifest.task = { id: "T-P01", title: "Review order" };
        manifest.lifecycle.current_phase = "human-review";
        manifest.lifecycle.execution_mode = "manual";
        manifest.lifecycle.workflow_selection.mode = "manual";
        for (const phase of ["requirements", "analysis", "clarification", "plan", "tasks", "implementation", "testing", "ai_review", "readiness_validation"]) manifest.phases[phase] = "passed";
        fs.writeFileSync(manifestFile, stringifyYaml(manifest));
        fs.writeFileSync(path.join(path.dirname(manifestFile), "review.md"), review);
        return runApproveCommand(root, { taskId: "T-P01", disposition: "approve", decidedBy: "a.human", sourceReference: "ref-1", json: true }, makeDeps().deps);
      };
      expect(await attempt("## Verdict\nSTATUS: PASS\n\n## STATUS\n\nBLOCKED\n")).toBe(1);
      expect(await attempt("## Verdict\nSTATUS: PASS\n\n## STATUS\n\nAll good\n")).toBe(1);
      expect(await attempt("## Verdict\nSTATUS: PASS\n\n## Verdict (rerun)\nSTATUS: PASS | WARN | BLOCKED\n")).toBe(1);
      expect(await attempt("## STATUS\n\nBLOCKED\n\n## Verdict (rerun)\nSTATUS: PASS\n")).toBe(0);
    } finally { cleanup(root); }
  });
});
