import { confirm } from "./native-prompts.js";
import { poimenPromptTheme, question } from "./prompt-theme.js";

/**
 * Render normal binary confirmation prompts with Yes as the visible default.
 * Callers must check Deps.isInteractive() first and fail safely when no
 * terminal is attached — approval is never assumed outside an active prompt.
 */
type ConfirmPrompt = typeof confirm;

export function createYesNoPrompt(
  confirmPrompt: ConfirmPrompt = confirm,
  context?: Parameters<ConfirmPrompt>[1],
): (message: string) => Promise<boolean> {
  return (message) => {
    const config = {
      message: question(message.replace(/\s*\[[yY]\/[nN]\]\s*$/, "")),
      default: true,
      theme: poimenPromptTheme,
    };
    return context === undefined ? confirmPrompt(config) : confirmPrompt(config, context);
  };
}

export const yesNoPrompt = createYesNoPrompt();

async function confirmInteractive(message: string): Promise<boolean> {
  return yesNoPrompt(message);
}

export const interactiveConfirm = Object.assign(confirmInteractive, { navigation: true as const });

export function stdinIsInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

/**
 * Confirmation rendered on stderr, so a command whose stdout is a machine-readable
 * document (`--json`) keeps stdout pure. Requires a terminal on stdin and stderr.
 */
export const stderrYesNoPrompt = createYesNoPrompt(confirm, { output: process.stderr });
export const stderrConfirm = Object.assign((message: string) => stderrYesNoPrompt(message), { navigation: true as const });

export function stderrIsInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stderr.isTTY);
}
