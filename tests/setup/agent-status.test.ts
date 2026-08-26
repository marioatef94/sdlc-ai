import { describe, expect, it } from "../test-api.js";
import { presentAgentStatus } from "../../src/ui/agent-status.js";

describe("setup agent status", () => {
  it("maps evidence-backed states without relying on decoration", () => {
    expect(presentAgentStatus("Claude Code", {
      installed: true,
      available: true,
      verificationStatus: "passed",
      version: "2.1.205",
    })).toEqual({ text: "Claude Code 2.1.205 detected", tone: "success", verified: true });

    expect(presentAgentStatus("Claude Code", {
      installed: false,
      available: true,
      verificationStatus: "pending",
    })).toEqual({ text: "Claude Code verification pending", tone: "warning", verified: false });

    expect(presentAgentStatus("Claude Code", {
      installed: false,
      available: false,
      verificationStatus: "pending",
    })).toEqual({ text: "Claude Code not available", tone: "muted", verified: false });
  });

  it("fails closed when evidence is contradictory", () => {
    expect(presentAgentStatus("Claude Code", {
      installed: false,
      available: true,
      verificationStatus: "passed",
      version: "2.1.205",
    })).toEqual({ text: "Claude Code verification failed", tone: "error", verified: false });
  });
});
