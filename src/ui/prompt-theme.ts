import type { Theme } from "@inquirer/core";
import { unicodeSymbolsEnabled } from "./terminal.js";

/** One plain, log-safe presentation contract for every Poimen prompt. */
export const poimenPromptTheme: Partial<Theme> = {
  prefix: "",
};

/** Input prompts: short noun-phrase label ending in a question mark. */
export function question(message: string): string {
  return `${message.replace(/[?:.]\s*$/, "")}?`;
}

/** Select prompts: imperative sentence ending in a period. */
export function selection(message: string): string {
  return `${message.replace(/[?:.]\s*$/, "")}.`;
}

export const requireSelection = (choices: readonly unknown[]): boolean | string =>
  choices.length > 0 || "Select at least one AI coding agent.";

/** Inline checkbox validator with a caller-specific subject. */
export const requireSelectionOf = (subject: string) =>
  (choices: readonly unknown[]): boolean | string =>
    choices.length > 0 || `Select at least one ${subject}.`;

/** Checkbox key hints; glyphs degrade with the shared symbol policy. */
export function checkboxInstructions(unicode = unicodeSymbolsEnabled()): string {
  return unicode ? "Space select · Enter continue" : "Space select - Enter continue";
}

/** One pluralizer for every count in human output: "1 repo", "2 repos". */
export function count(n: number, singular: string, plural = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : plural}`;
}
