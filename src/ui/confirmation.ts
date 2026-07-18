import { confirm } from "@inquirer/prompts";

/**
 * Interactive confirmation via @inquirer/prompts; default is ALWAYS "No".
 * Callers must check Deps.isInteractive() first and fail safely when no
 * terminal is attached — approval is never assumed.
 */
export async function interactiveConfirm(message: string): Promise<boolean> {
  return confirm({ message, default: false });
}

export function stdinIsInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}
