import { describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  generateSessionTitle,
  recordSessionNamingOutcome,
  shouldApplySessionNaming,
  summarizeTaskTitle,
} from "../../src/lifecycle/session-naming.js";

describe("summarizeTaskTitle / generateSessionTitle", () => {
  it("produces a 2-4 word verb+object summary for a plain local task title", () => {
    const summary = summarizeTaskTitle("Fix the login redirect bug", "poimen-fix-login-redirect");
    const words = summary.split(" ");
    expect(words.length).toBeGreaterThanOrEqual(2);
    expect(words.length).toBeLessThanOrEqual(4);
    for (const word of words) {
      expect(word[0]).toBe(word[0]!.toUpperCase());
    }
  });

  it("builds the full title as branch + space + summary", () => {
    const title = generateSessionTitle("poimen-fix-login-redirect", {
      kind: "task-title",
      text: "Fix the login redirect bug",
    });
    expect(title.startsWith("poimen-fix-login-redirect ")).toBe(true);
  });

  it("handles a slash-containing branch (feature/IGNITE-1021)", () => {
    const title = generateSessionTitle("feature/IGNITE-1021", {
      kind: "issue-title",
      text: "Support both legacy and new payment models",
    });
    expect(title.startsWith("feature/IGNITE-1021 ")).toBe(true);
    const summary = title.slice("feature/IGNITE-1021 ".length);
    const words = summary.split(" ");
    expect(words.length).toBeGreaterThanOrEqual(2);
    expect(words.length).toBeLessThanOrEqual(4);
  });

  it("handles a hyphenated branch", () => {
    const title = generateSessionTitle("poimen-support-both-models", {
      kind: "task-title",
      text: "Support both legacy and modern payment models",
    });
    expect(title.startsWith("poimen-support-both-models ")).toBe(true);
  });

  it("summarizes a local task with no external ID", () => {
    const summary = summarizeTaskTitle("Add caching layer for search results", "poimen-add-caching-layer");
    expect(summary.split(" ").length).toBeGreaterThanOrEqual(2);
    expect(summary.split(" ").length).toBeLessThanOrEqual(4);
  });

  it("produces a concise summary from an external issue title source", () => {
    const summary = summarizeTaskTitle(
      "As a user I want to reset my password from the settings page",
      "IGNITE-1021",
    );
    const words = summary.split(" ");
    expect(words.length).toBeGreaterThanOrEqual(2);
    expect(words.length).toBeLessThanOrEqual(4);
  });

  it("produces a concise summary from a long issue title, not a blind first-4-words slice", () => {
    const longTitle =
      "The the please we need to please handle updating the shared authentication token refresh logic across every downstream consuming service";
    const summary = summarizeTaskTitle(longTitle, "poimen-01");
    const words = summary.split(" ");
    expect(words.length).toBeGreaterThanOrEqual(2);
    expect(words.length).toBeLessThanOrEqual(4);
    // A blind first-4-words slice of the raw text would produce junk like "The The Please We";
    // the heuristic must filter stopwords/lifecycle words instead.
    expect(summary.toLowerCase()).not.toContain("the the");
    expect(summary.toLowerCase()).not.toBe("the the please we");
  });

  it("never duplicates the branch/ticket token in the summary", () => {
    const summary = summarizeTaskTitle("IGNITE-1021 needs a fix for the search icon", "IGNITE-1021");
    expect(summary.toLowerCase()).not.toContain("ignite-1021");
    expect(summary.toLowerCase().split(" ")).not.toContain("ignite");
  });

  it("excludes lifecycle/meta words from the summary", () => {
    const cases = [
      "Requirements task to analyze the ticket",
      "Implement the plan for testing",
      "Create a new feature for the dashboard",
      "Work on the search icons",
    ];
    for (const text of cases) {
      const summary = summarizeTaskTitle(text, "poimen-01").toLowerCase();
      for (const meta of ["requirements", "analyze", "implement", "plan", "test", "create", "new feature", "work on"]) {
        expect(summary).not.toContain(meta);
      }
    }
  });

  it("throws if called with an empty/unresolved branch", () => {
    expect(() => generateSessionTitle("", { kind: "task-title", text: "Fix search icons" })).toThrow();
  });
});

describe("shouldApplySessionNaming", () => {
  it("is true when the manifest has no session_naming block at all", () => {
    expect(shouldApplySessionNaming({})).toBe(true);
    expect(shouldApplySessionNaming(undefined)).toBe(true);
  });

  it("is false once status is applied", () => {
    const manifest = { session_naming: { status: "applied", title: "poimen-01 Fix Search", applied_at_phase: "requirements" } };
    expect(shouldApplySessionNaming(manifest)).toBe(false);
  });

  it("is false once status is unavailable", () => {
    const manifest = { session_naming: { status: "unavailable", reason: "adapter unsupported", applied_at_phase: "requirements" } };
    expect(shouldApplySessionNaming(manifest)).toBe(false);
  });

  it("is false once status is failed (never auto-retried)", () => {
    const manifest = { session_naming: { status: "failed", reason: "rename call errored", applied_at_phase: "requirements" } };
    expect(shouldApplySessionNaming(manifest)).toBe(false);
  });
});

describe("recordSessionNamingOutcome", () => {
  it("is a single manifest-level value, independent of any active workspace repo target", () => {
    const manifest = { task: { id: "T-001", title: "x" }, repos: { primary: "repo-a", affected: [] } };
    const updated = recordSessionNamingOutcome(manifest, {
      status: "applied",
      title: "poimen-01 Fix Search",
      applied_at_phase: "requirements",
    });
    expect(updated.session_naming.status).toBe("applied");
    // The fragment does not reference or depend on any repo_id — one workspace-wide event.
    expect(Object.keys(updated.session_naming)).not.toContain("repo_id");
  });

  it("never affects unrelated manifest fields (non-blocking, independent field)", () => {
    const manifest = { phases: { requirements: "passed" }, task: { id: "T-002", title: "y" } };
    const updated = recordSessionNamingOutcome(manifest, {
      status: "unavailable",
      reason: "adapter capability is unsupported",
      applied_at_phase: "requirements",
    });
    expect((updated as any).phases.requirements).toBe("passed");
    expect(updated.session_naming.status).toBe("unavailable");
  });

  it("rename failure/unavailable never affects phase pass/fail on the manifest fragment", () => {
    const manifest = { phases: { requirements: "passed" } };
    const failed = recordSessionNamingOutcome(manifest, {
      status: "failed",
      reason: "unexpected error",
      applied_at_phase: "requirements",
    });
    expect((failed as any).phases.requirements).toBe("passed");
  });
});

describe("requirements workflow ↔ manifest schema contract for session_naming", () => {
  it("names every schema-required session_naming field so an agent following the prose writes a valid manifest", () => {
    const root = path.resolve(import.meta.dirname, "..", "..");
    const schema = JSON.parse(fs.readFileSync(path.join(root, "framework", "schemas", "task-manifest.schema.json"), "utf8"));
    const workflow = fs.readFileSync(path.join(root, "framework", "workflows", "requirements.md"), "utf8");
    for (const field of schema.properties.session_naming.required as string[]) expect(workflow).toContain(field);
    expect(workflow).toContain("poimen workspace readiness --task <task-id>");
  });
});
