export type TerminalTone = "brand" | "success" | "active" | "warning" | "error" | "muted";
export type HeadingSurface = "workspace" | "agents" | "repos" | "integrations" |
  "review" | "plannedChanges" | "validation" | "nextAction";

export interface TerminalPresentation {
  line(tone: TerminalTone, text: string): string;
  wordmark(): string;
  symbol(kind: "success" | "warning" | "error" | "pending" | "active" | "selected"): string;
  heading(surface: HeadingSurface): string;
}

const CODES: Record<TerminalTone, string> = {
  brand: "36", success: "32", active: "36", warning: "33", error: "31", muted: "2",
};
const HEADINGS: Record<HeadingSurface, { unicode: string; plain: string }> = {
  workspace: { unicode: "🏗 Workspace", plain: "Workspace" },
  agents: { unicode: "🤖 AI coding agents", plain: "AI coding agents" },
  repos: { unicode: "📦 Registered repos", plain: "Registered repos" },
  integrations: { unicode: "🔌 Integrations", plain: "Integrations" },
  review: { unicode: "🧾 Review", plain: "Review" },
  plannedChanges: { unicode: "📝 Planned changes", plain: "Planned changes" },
  validation: { unicode: "🔎 Validation", plain: "Validation" },
  nextAction: { unicode: "➡ Next action", plain: "Next action" },
};

export function colorsEnabled(env: NodeJS.ProcessEnv = process.env, isTty = Boolean(process.stdout.isTTY)): boolean {
  return isTty && !("NO_COLOR" in env) && env.POIMEN_PLAIN !== "1" && !env.CI && env.TERM !== "dumb";
}

export function createTerminalPresentation(enabled = colorsEnabled()): TerminalPresentation {
  const style = (tone: TerminalTone, text: string) => enabled ? `\u001b[${CODES[tone]}m${text}\u001b[0m` : text;
  const unicode = unicodeSymbolsEnabled();
  const symbols = unicode
    ? { success: "✓", warning: "⚠", error: "✕", pending: "○", active: "…", selected: "❯" }
    : { success: "OK", warning: "WARN", error: "ERROR", pending: "PENDING", active: "...", selected: ">" };
  return {
    line: style,
    wordmark: () => style("brand", "POIMEN"),
    symbol: (kind) => symbols[kind],
    heading: (surface) => unicode ? HEADINGS[surface].unicode : HEADINGS[surface].plain,
  };
}

export function unicodeSymbolsEnabled(
  env: NodeJS.ProcessEnv = process.env,
  isTty = Boolean(process.stdout.isTTY),
  platform = process.platform,
): boolean {
  if (!isTty || env.POIMEN_PLAIN === "1" || env.TERM === "dumb" || env.CI) return false;
  return platform !== "win32" || Boolean(env.WT_SESSION || env.TERM_PROGRAM);
}
