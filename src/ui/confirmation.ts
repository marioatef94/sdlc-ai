import { confirm } from "@inquirer/prompts";
import { poimenPromptTheme, question } from "./prompt-theme.js";

/**
 * Render every interactive yes/no prompt with Yes as the visible default.
 * Callers must check Deps.isInteractive() first and fail safely when no
 * terminal is attached — approval is never assumed outside an active prompt.
 */
export function yesNoPrompt(message: string): Promise<boolean> {
  return confirm({
    message: question(message.replace(/\s*\[[yY]\/[nN]\]\s*$/, "")),
    default: true,
    theme: poimenPromptTheme,
  });
}

async function confirmInteractive(message: string): Promise<boolean> {
  return yesNoPrompt(message);
}

export const interactiveConfirm = Object.assign(confirmInteractive, { navigation: true as const });

export function stdinIsInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}
