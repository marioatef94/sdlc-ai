/** Poimen Aurora — approved terminal palette (D-088).
 * Do not set the terminal background: honor the user's terminal theme.
 * RGB for truecolor TTY, semantic fallback for 256/16 color terminals.
 */
export const AURORA = Object.freeze({
  blue: "#367CF5",
  violet: "#8B5CF6",
  coral: "#F07891",
  heading: "#83B4FF",
  text: "#F1F4FC",
  secondary: "#AAB6CB",
  success: "#55D6A0",
  warning: "#F5BE68",
  error: "#F07891",
  border: "#394256",
  referenceCanvas: "#11151E",
  referenceSurface: "#1C2331",
});

export type AuroraTone = "brand" | "success" | "active" | "warning" | "error" | "muted";

const HEX: Record<AuroraTone, string> = {
  brand: AURORA.violet, success: AURORA.success, active: AURORA.heading,
  warning: AURORA.warning, error: AURORA.error, muted: AURORA.secondary,
};
const ANSI_256: Record<AuroraTone, number> = {
  brand: 99, success: 79, active: 111, warning: 221, error: 211, muted: 146,
};
const ANSI_16: Record<AuroraTone, number> = {
  brand: 35, success: 32, active: 36, warning: 33, error: 31, muted: 90,
};

/** Color capability affects presentation only, never command semantics. */
export function terminalColorDepth(env: NodeJS.ProcessEnv = process.env): 16 | 256 | 16777216 {
  if (env.COLORTERM === "truecolor" || env.COLORTERM === "24bit" || env.TERM_PROGRAM === "vscode" || env.WT_SESSION) return 16777216;
  if (env.TERM?.includes("256color")) return 256;
  return 16;
}

export function colorCode(tone: AuroraTone, env: NodeJS.ProcessEnv = process.env): string {
  const depth = terminalColorDepth(env);
  if (depth === 16) return String(ANSI_16[tone]);
  if (depth === 256) return `38;5;${ANSI_256[tone]}`;
  const hex = HEX[tone].slice(1);
  return `38;2;${parseInt(hex.slice(0, 2), 16)};${parseInt(hex.slice(2, 4), 16)};${parseInt(hex.slice(4, 6), 16)}`;
}

/** Color a segment but never alter its printable content. */
export function auroraText(
  tone: AuroraTone, value: string, enabled: boolean, env: NodeJS.ProcessEnv = process.env,
): string {
  return enabled ? `\u001b[${colorCode(tone, env)}m${value}\u001b[0m` : value;
}

/** Preserve Poimen's original ASCII/unicode logo; only its existing accents change. */
export function auroraWordmarkAccent(index: number): AuroraTone {
  return index === 0 ? "active" : index === 1 ? "brand" : "error";
}
