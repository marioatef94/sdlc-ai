import { confirm } from "./native-prompts.js";
import { poimenPromptTheme, question } from "./prompt-theme.js";

/**
 * Render normal binary confirmation prompts with Yes as the visible default.
 * Callers must check Deps.isInteractive() first and fail safely when no
 * terminal is attached — approval is never assumed outside an active prompt.
 */
type ConfirmPrompt = typeof confirm;

export function createYesNoPrompt(confirmPrompt: ConfirmPrompt = confirm): (message: string) => Promise<boolean> {
  return (message) => confirmPrompt({
    message: question(message.replace(/\s*\[[yY]\/[nN]\]\s*$/, "")),
    default: true,
    theme: poimenPromptTheme,
  });
}

export const yesNoPrompt = createYesNoPrompt();

async function confirmInteractive(message: string): Promise<boolean> {
  return yesNoPrompt(message);
}

export const interactiveConfirm = Object.assign(confirmInteractive, { navigation: true as const });

export function stdinIsInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}
