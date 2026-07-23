import { describe, expect, it } from "vitest";
import {
  createProgressPresenter,
  progressAnimationEnabled,
} from "../../src/ui/progress.js";

function exitPrompt(): Error {
  const error = new Error("User force closed the prompt");
  error.name = "ExitPromptError";
  return error;
}

describe("terminal progress presentation", () => {
  it("finalizes real work on success without timers", () => {
    const output: string[] = [];
    const progress = createProgressPresenter({ out: (line) => output.push(line) }, { isTty: false });

    expect(progress.run("Preparing plan", () => 42, "Plan prepared")).toBe(42);
    expect(output).toEqual(["… Preparing plan", "✓ Plan prepared"]);
  });

  it("finalizes failure and rethrows the implementation error", () => {
    const output: string[] = [];
    const progress = createProgressPresenter({ out: (line) => output.push(line) }, { isTty: false });

    expect(() => progress.run("Validating path", () => { throw new Error("boom"); })).toThrow("boom");
    expect(output).toEqual(["… Validating path", "! Validating path failed"]);
  });

  it("finalizes prompt cancellation and preserves ExitPromptError", () => {
    const output: string[] = [];
    const progress = createProgressPresenter({ out: (line) => output.push(line) }, { isTty: false });

    expect(() => progress.run("Preparing input", () => { throw exitPrompt(); })).toThrow(/force closed/);
    expect(output).toEqual(["… Preparing input", "○ Preparing input cancelled"]);
  });

  it.each([
    ["NO_COLOR", { NO_COLOR: "1" }],
    ["empty NO_COLOR", { NO_COLOR: "" }],
    ["CI", { CI: "1" }],
    ["TERM=dumb", { TERM: "dumb" }],
  ])("disables animation and ANSI for %s", (_name, env) => {
    const output: string[] = [];
    expect(progressAnimationEnabled(env, true)).toBe(false);
    createProgressPresenter({ out: (line) => output.push(line) }, { env, isTty: true })
      .run("Detecting agents", () => undefined, "Detection completed");
    expect(output.join("\n")).not.toContain("\u001b[");
  });

  it("disables animation and ANSI for non-TTY output", () => {
    const output: string[] = [];
    expect(progressAnimationEnabled({}, false)).toBe(false);
    createProgressPresenter({ out: (line) => output.push(line) }, { env: {}, isTty: false })
      .run("Preparing plan", () => undefined, "Plan prepared");
    expect(output.join("\n")).not.toContain("\u001b[");
  });
});
