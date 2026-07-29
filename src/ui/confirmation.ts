import { confirm } from "@inquirer/prompts";
import { poimenPromptTheme, question } from "./prompt-theme.js";

/**
 * Interactive confirmation via @inquirer/prompts; default is ALWAYS "No".
 * Callers must check Deps.isInteractive() first and fail safely when no
 * terminal is attached — approval is never assumed.
 */
async function confirmInteractive(message: string): Promise<boolean> {
  return confirm({ message: question(message.replace(/\s*\[y\/N\]\s*$/i, "")), default: false, theme: poimenPromptTheme });
}

export const interactiveConfirm = Object.assign(confirmInteractive, { navigation: true as const });

export function stdinIsInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}
