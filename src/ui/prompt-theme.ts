import type { Theme } from "@inquirer/core";
import { navigationHint } from "./navigation.js";
import { unicodeSymbolsEnabled } from "./terminal.js";

/** One plain, log-safe presentation contract for every Poimen prompt. */
export const poimenPromptTheme: Partial<Theme> = {
  prefix: "\u001b[38;5;135m✨\u001b[0m",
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
  return unicode
    ? `Space select · Enter continue · ${navigationHint(true)}`
    : `Space select - Enter continue - ${navigationHint(false)}`;
}

/** Discoverable, non-color key guidance for navigable prompt journeys. */
export function promptNavigationInstructions(unicode = unicodeSymbolsEnabled()): string {
  const arrows = `${String.fromCodePoint(0x2191)}${String.fromCodePoint(0x2193)}`;
  return unicode
    ? `${arrows} navigate · Enter select · ${navigationHint(true)}`
    : `Up/Down navigate - Enter select - ${navigationHint(false)}`;
}

/** One pluralizer for every count in human output: "1 repo", "2 repos". */
export function count(n: number, singular: string, plural = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : plural}`;
}
