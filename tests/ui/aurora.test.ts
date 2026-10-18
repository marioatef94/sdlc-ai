import { describe, expect, it } from "../test-api.js";
import { AURORA, auroraText, colorCode, terminalColorDepth } from "../../src/ui/aurora.js";
import { createTerminalPresentation, colorsEnabled } from "../../src/ui/terminal.js";
import { renderWordmark } from "../../src/ui/brand.js";

describe("Poimen Aurora terminal-only presentation", () => {
  it("locks approved distinct Poimen identity colors", () => {
    expect([AURORA.blue, AURORA.violet, AURORA.coral]).toEqual(["#367CF5", "#8B5CF6", "#F07891"]);
    expect(AURORA.success).toBe("#55D6A0");
    expect(AURORA.warning).toBe("#F5BE68");
    expect(AURORA.border).toBe("#394256");
  });

  it("renders truecolor, 256-color, and 16-color fallbacks without changing content", () => {
    expect(terminalColorDepth({ COLORTERM: "truecolor" })).toBe(16777216);
    expect(colorCode("brand", { COLORTERM: "truecolor" })).toBe("38;2;139;92;246");
    expect(terminalColorDepth({ TERM: "xterm-256color" })).toBe(256);
    expect(colorCode("brand", { TERM: "xterm-256color" })).toBe("38;5;99");
    expect(colorCode("brand", { TERM: "vt100" })).toBe("35");
    expect(auroraText("brand", "Poimen", true, { TERM: "vt100" })).toBe("\u001b[35mPoimen\u001b[0m");
    expect(auroraText("brand", "Poimen", false, { COLORTERM: "truecolor" })).toBe("Poimen");
  });

  it("retains semantic labels, unicode policies, and zero ANSI in plain terminals", () => {
    const plain = createTerminalPresentation(false);
    expect(plain.heading("workspace")).toContain("Workspace");
    expect(plain.line("error", "BLOCKED")).toBe("BLOCKED");
    expect(colorsEnabled({ NO_COLOR: "" }, true)).toBe(false);
    expect(colorsEnabled({ CI: "1" }, true)).toBe(false);
    expect(colorsEnabled({ TERM: "dumb" }, true)).toBe(false);
    expect(renderWordmark({ columns: 90, isTty: false, color: true })).toBe("");
    expect(renderWordmark({ columns: 90, isTty: true, env: { NO_COLOR: "" }, color: true })).not.toContain("\u001b[");
  });

  it("keeps the existing Poimen shape and characters in the enhanced wordmark", () => {
    const base = { columns: 100, isTty: true, platform: "linux" as const, unicode: true };
    const plain = renderWordmark({ ...base, color: false, env: {} });
    const styled = renderWordmark({ ...base, color: true, env: { COLORTERM: "truecolor" } });
    expect(styled.replace(/\u001b\[[0-9;]*m/g, "")).toBe(plain);
    expect(styled).toContain("\u001b[38;2;139;92;246m");
    expect(styled).toContain("\u001b[38;2;131;180;255m");
  });
});
