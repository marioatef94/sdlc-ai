import { describe, expect, it } from "vitest";
import type { AgentDetection } from "../../src/config/local-config.js";
import { presentAgentStatus } from "../../src/ui/agent-status.js";
import { createTerminalPresentation } from "../../src/ui/terminal.js";

describe("setup agent-status presentation", () => {
  it.each([
    {
      name: "verified runtime",
      detection: {
        installed: true,
        available: true,
        verificationStatus: "passed",
        version: "2.1.205",
      },
      expected: "✓ Claude Code 2.1.205 detected",
      excluded: ["pending", "failed", "not available"],
      verified: true,
    },
    {
      name: "available runtime with pending verification",
      detection: {
        installed: false,
        available: true,
        verificationStatus: "pending",
        version: "unverified-version",
      },
      expected: "⚠ Claude Code verification pending",
      excluded: ["detected", "failed", "not available", "unverified-version"],
      verified: false,
    },
    {
      name: "available runtime with failed verification",
      detection: {
        installed: false,
        available: true,
        verificationStatus: "failed",
        version: "unverified-version",
      },
      expected: "⚠ Claude Code verification failed",
      excluded: ["detected", "pending", "not available", "unverified-version"],
      verified: false,
    },
    {
      name: "unavailable runtime",
      detection: {
        installed: false,
        available: false,
        verificationStatus: "pending",
      },
      expected: "○ Claude Code not available",
      excluded: ["detected", "installed", "pending", "failed"],
      verified: false,
    },
  ] as Array<{
    name: string;
    detection: AgentDetection;
    expected: string;
    excluded: string[];
    verified: boolean;
  }>)("maps $name without relying on color", ({ detection, expected, excluded, verified }) => {
    const presentation = presentAgentStatus("Claude Code", detection);

    expect(presentation.text).toBe(expected);
    expect(presentation.verified).toBe(verified);
    for (const text of excluded) expect(presentation.text).not.toContain(text);
    expect(createTerminalPresentation(false).line(presentation.tone, presentation.text)).toBe(expected);
    expect(createTerminalPresentation(false).line(presentation.tone, presentation.text)).not.toContain("\u001b[");
  });

  it("fails closed for contradictory unavailable and passed evidence", () => {
    const presentation = presentAgentStatus("Claude Code", {
      installed: true,
      available: false,
      verificationStatus: "passed",
      version: "2.1.205",
    });

    expect(presentation).toEqual({
      text: "○ Claude Code not available",
      tone: "muted",
      verified: false,
    });
    expect(presentation.text).not.toContain("2.1.205");
    expect(presentation.text).not.toContain("detected");
  });

  it("fails closed when passed verification contradicts a missing installation", () => {
    expect(
      presentAgentStatus("Claude Code", {
        installed: false,
        available: true,
        verificationStatus: "passed",
        version: "2.1.205",
      }),
    ).toEqual({
      text: "⚠ Claude Code verification failed",
      tone: "error",
      verified: false,
    });
  });
});
