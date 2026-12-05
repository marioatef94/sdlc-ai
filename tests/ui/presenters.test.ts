import { describe, expect, it } from "../test-api.js";
import { renderCancelled } from "../../src/ui/presenters/cancel.js";
import { renderError, renderNotConfigured } from "../../src/ui/presenters/error.js";
import { checkboxInstructions, count } from "../../src/ui/prompt-theme.js";

function sink() {
  const lines: string[] = [];
  return { lines, out: (line: string) => lines.push(line), err: (line: string) => lines.push(line) };
}

describe("shared presenters", () => {
  it("renders the full error shape: what, why, state, next", () => {
    const s = sink();
    renderError({ err: s.err }, {
      what: "Repo path is unavailable",
      why: "The local binding does not resolve on this machine.",
      next: ["poimen config --manage-repos"],
    });
    expect(s.lines).toEqual([
      "ERROR  Repo path is unavailable",
      "",
      "The local binding does not resolve on this machine.",
      "",
      "State:",
      "  No files were changed.",
      "",
      "Next:",
      "  poimen config --manage-repos",
    ]);
  });

  it("suppresses the state block only when explicitly unknown", () => {
    const s = sink();
    renderError({ err: s.err }, { what: "boom", state: [] });
    expect(s.lines).toEqual(["ERROR  boom"]);
  });

  it("keeps one not-configured presentation", () => {
    const s = sink();
    renderNotConfigured({ err: s.err });
    expect(s.lines.join("\n")).toContain("ERROR  Poimen is not configured");
    expect(s.lines.join("\n")).toContain("poimen setup");
    expect(s.lines.join("\n")).toContain("No files were changed.");
  });

  it("keeps one cancellation voice", () => {
    const s = sink();
    renderCancelled({ out: s.out }, "Setup");
    renderCancelled({ out: s.out });
    expect(s.lines).toEqual([
      "Setup cancelled. No files were changed.",
      "Cancelled. No files were changed.",
    ]);
  });

  it("pluralizes counts without the (s) shortcut", () => {
    expect(count(1, "repo")).toBe("1 repo");
    expect(count(2, "repo")).toBe("2 repos");
    expect(count(1, "change is", "changes are")).toBe("1 change is");
    expect(count(3, "change is", "changes are")).toBe("3 changes are");
  });

  it("degrades checkbox instructions to ASCII", () => {
    expect(checkboxInstructions(true)).toBe("Space select · Enter continue · Esc back · Ctrl+C cancel");
    expect(checkboxInstructions(false)).toBe("Space select - Enter continue - Esc back - Ctrl+C cancel");
  });
});
