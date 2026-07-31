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
  brand: "38;5;135", success: "38;5;76", active: "38;5;39", warning: "38;5;220", error: "38;5;196", muted: "38;5;244",
};
const HEADINGS: Record<HeadingSurface, { unicode: string; plain: string }> = {
  workspace: { unicode: "✨ Workspace", plain: "Workspace" },
  agents: { unicode: "🤖 AI Agents", plain: "AI coding agents" },
  repos: { unicode: "📂 Repositories", plain: "Registered repos" },
  integrations: { unicode: "🔗 Integrations", plain: "Integrations" },
  review: { unicode: "📋 Review", plain: "Review" },
  plannedChanges: { unicode: "💡 Planned changes", plain: "Planned changes" },
  validation: { unicode: "🔍 Validation", plain: "Validation" },
  nextAction: { unicode: "🚀 Next action", plain: "Next action" },
};

export function colorsEnabled(env: NodeJS.ProcessEnv = process.env, isTty = Boolean(process.stdout.isTTY)): boolean {
  return isTty && !("NO_COLOR" in env) && env.POIMEN_PLAIN !== "1" && !env.CI && env.TERM !== "dumb";
}

export function createTerminalPresentation(enabled = colorsEnabled()): TerminalPresentation {
  const style = (tone: TerminalTone, text: string) => enabled ? `\u001b[${CODES[tone]}m${text}\u001b[0m` : text;
  const unicode = unicodeSymbolsEnabled();
  const symbols = unicode
    ? { success: "✨", warning: "⚠", error: "✖", pending: "○", active: "▶", selected: "❯" }
    : { success: "OK", warning: "WARN", error: "ERROR", pending: "PENDING", active: "...", selected: ">" };
  return {
    line: style,
    wordmark: () => {
      const art = [
        " █╗ ██████╗  ██████╗ ██╗███╗   ███╗███████╗███╗   ██╗",
        " ╚█╗██╔══██╗██╔═══██╗██║████╗ ████║██╔════╝████╗  ██║",
        "  █║██████╔╝██║   ██║██║██╔████╔██║█████╗  ██╔██╗ ██║",
        " █╔╝██╔═══╝ ██║   ██║██║██║╚██╔╝██║██╔══╝  ██║╚██╗██║",
        " █║ ██║     ╚██████╔╝██║██║ ╚═╝ ██║███████╗██║ ╚████║",
        " ╚╝ ╚═╝      ╚═════╝ ╚═╝╚═╝     ╚═╝╚══════╝╚═╝  ╚═══╝"
      ].join("\n");
      return `\n${style("brand", art)}\n\n${style("muted", "Poimen CLI v0.1.0")}\n`;
    },
    symbol: (kind) => symbols[kind],
    heading: (surface) => {
      const text = unicode ? HEADINGS[surface].unicode : HEADINGS[surface].plain;
      return `\n${style("brand", text)}`;
    },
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
