import { describe, expect, it } from "../test-api.js";
import {
  createProgressPresenter,
  progressAnimationEnabled,
} from "../../src/ui/progress.js";
import { unicodeSymbolsEnabled } from "../../src/ui/terminal.js";

function exitPrompt(): Error {
  const error = new Error("User force closed the prompt");
  error.name = "ExitPromptError";
  return error;
}

describe("terminal progress presentation", () => {
  it("uses deterministic plain symbols for redirected output", () => {
    const output: string[] = [];
    const progress = createProgressPresenter({ out: (line) => output.push(line) }, { isTty: false });
    expect(progress.run("Preparing plan", () => 42, "Plan prepared")).toBe(42);
    expect(output).toEqual(["... Preparing plan", "OK Plan prepared"]);
  });

  it("reports failure and cancellation in plain output", () => {
    const failed: string[] = [];
    const progress = createProgressPresenter({ out: (line) => failed.push(line) }, { isTty: false });
    expect(() => progress.run("Validating path", () => { throw new Error("boom"); })).toThrow("boom");
    expect(failed).toEqual(["... Validating path", "ERROR Validating path failed"]);

    const cancelled: string[] = [];
    const prompt = createProgressPresenter({ out: (line) => cancelled.push(line) }, { isTty: false });
    expect(() => prompt.run("Preparing input", () => { throw exitPrompt(); })).toThrow(/force closed/);
    expect(cancelled).toEqual(["... Preparing input", "PENDING Preparing input cancelled"]);
  });

  it.each([
    ["NO_COLOR", { NO_COLOR: "1" }],
    ["empty NO_COLOR", { NO_COLOR: "" }],
    ["CI", { CI: "1" }],
    ["TERM=dumb", { TERM: "dumb" }],
  ])("disables ANSI for %s", (_name, env) => {
    expect(progressAnimationEnabled(env, true)).toBe(false);
  });

  it("uses a Windows-safe symbol fallback unless a UTF-8 terminal is known", () => {
    expect(unicodeSymbolsEnabled({}, true, "win32")).toBe(false);
    expect(unicodeSymbolsEnabled({ WT_SESSION: "1" }, true, "win32")).toBe(true);
    expect(unicodeSymbolsEnabled({ MSYSTEM: "MINGW64" }, true, "win32")).toBe(true);
    expect(unicodeSymbolsEnabled({ MSYSTEM: "MSYS" }, true, "win32")).toBe(true);
    expect(unicodeSymbolsEnabled({}, false, "linux")).toBe(false);
  });
});
