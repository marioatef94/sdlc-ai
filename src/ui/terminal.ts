export type TerminalTone = "brand" | "success" | "active" | "warning" | "error" | "muted";

export interface TerminalPresentation {
  line(tone: TerminalTone, text: string): string;
  wordmark(): string;
  symbol(kind: "success" | "warning" | "error" | "pending" | "active"): string;
}

const CODES: Record<TerminalTone, string> = {
  brand: "36", success: "32", active: "36", warning: "33", error: "31", muted: "2",
};

export function colorsEnabled(env: NodeJS.ProcessEnv = process.env, isTty = Boolean(process.stdout.isTTY)): boolean {
  return isTty && !("NO_COLOR" in env) && !env.CI && env.TERM !== "dumb";
}

/** Presentation-only terminal styling; business logic receives plain text. */
export function createTerminalPresentation(enabled = colorsEnabled()): TerminalPresentation {
  const style = (tone: TerminalTone, text: string) => enabled ? `\u001b[${CODES[tone]}m${text}\u001b[0m` : text;
  const unicode = unicodeSymbolsEnabled();
  const symbols = unicode
    ? { success: "✓", warning: "!", error: "✕", pending: "◌", active: "…" }
    : { success: "OK", warning: "WARN", error: "ERROR", pending: "PENDING", active: "..." };
  return { line: style, wordmark: () => style("brand", "POIMEN"), symbol: (kind) => symbols[kind] };
}

export function unicodeSymbolsEnabled(
  env: NodeJS.ProcessEnv = process.env,
  isTty = Boolean(process.stdout.isTTY),
  platform = process.platform,
): boolean {
  if (!isTty || env.POIMEN_PLAIN === "1") return false;
  return platform !== "win32" || Boolean(env.WT_SESSION || env.TERM_PROGRAM);
}
