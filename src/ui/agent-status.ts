import type { AgentDetection } from "../config/local-config.js";
import type { TerminalTone } from "./terminal.js";

export interface AgentStatusPresentation {
  text: string;
  tone: TerminalTone;
  verified: boolean;
}

/**
 * Present adapter runtime evidence consistently wherever setup shows an agent.
 * Success is fail-closed: availability, installation, and passed verification
 * must agree before a version or successful detection is shown.
 */
export function presentAgentStatus(
  product: string,
  detection: AgentDetection,
): AgentStatusPresentation {
  if (!detection.available) {
    return { text: `○ ${product} not available`, tone: "muted", verified: false };
  }

  if (
    detection.verificationStatus === "passed" &&
    detection.installed
  ) {
    const version = detection.version ? ` ${detection.version}` : "";
    return {
      text: `✓ ${product}${version} detected`,
      tone: "success",
      verified: true,
    };
  }

  if (
    detection.verificationStatus === "failed" ||
    detection.verificationStatus === "passed"
  ) {
    return {
      text: `⚠ ${product} verification failed`,
      tone: "error",
      verified: false,
    };
  }

  return {
    text: `⚠ ${product} verification pending`,
    tone: "warning",
    verified: false,
  };
}
