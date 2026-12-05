import { describe, expect, it } from "../test-api.js";
import {
  checkboxInstructions,
  poimenPromptTheme,
  promptNavigationInstructions,
  question,
  requireSelection,
  selection,
} from "../../src/ui/prompt-theme.js";
import { createTerminalPresentation } from "../../src/ui/terminal.js";
import { renderDataTable } from "../../src/ui/data-table.js";

describe("Poimen prompt presentation", () => {
  it("uses trailing English punctuation and removes the library question-mark prefix", () => {
    expect(question("Repo ID")).toBe("Repo ID?");
    expect(question("Workspace ID?")).toBe("Workspace ID?");
    expect(question("Repo mode:")).toBe("Repo mode?");
    expect(selection("Select the AI coding agents to configure")).toBe("Select the AI coding agents to configure.");
    expect(selection("Select the repo mode.")).toBe("Select the repo mode.");
    expect(poimenPromptTheme.prefix).toBe("");
    expect(`${poimenPromptTheme.prefix}${question("Repo ID")}`).not.toMatch(/^\?/);
  });

  it("validates empty checkbox submission inline", () => {
    expect(requireSelection([])).toBe("Select at least one AI coding agent.");
    expect(requireSelection([{}])).toBe(true);
  });

  it("makes Back and whole-command cancellation discoverable with ASCII fallback", () => {
    expect(promptNavigationInstructions(true)).toContain("Esc back · Ctrl+C cancel");
    expect(promptNavigationInstructions(false)).toBe(
      "Up/Down navigate - Enter select - Esc back - Ctrl+C cancel",
    );
    expect(checkboxInstructions(true)).toContain("Esc back · Ctrl+C cancel");
    expect(checkboxInstructions(false)).toContain("Esc back - Ctrl+C cancel");
  });

  it("preserves ANSI, plain, and narrow-terminal presentation", () => {
    expect(createTerminalPresentation(true).line("active", "Repo ID?")).toContain("\u001b[");
    expect(createTerminalPresentation(false).line("active", "Repo ID?")).toBe("Repo ID?");
    const narrow = renderDataTable([{ prompt: "Configure integrations now?" }], [
      { header: "PROMPT", value: (row) => row.prompt },
    ], { width: 20 }).join("\n");
    expect(narrow).toContain("Configure integrations now?");
  });
});
