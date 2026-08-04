import { POIMEN_VERSION } from "../version.js";
import { colorsEnabled, unicodeSymbolsEnabled } from "./terminal.js";

export type WordmarkVariant = "full" | "compact" | "plain" | "hidden";

export interface WordmarkOptions {
  version?: string;
  columns?: number;
  env?: NodeJS.ProcessEnv;
  isTty?: boolean;
  platform?: NodeJS.Platform;
  color?: boolean;
  unicode?: boolean;
}

const FULL_MIN_COLUMNS = 52;
const TAGLINE = "AI-assisted engineering delivery";
const ANSI_PATTERN = /\u001b\[[0-9;]*m/g;
const GOLD = "38;5;214";
const MUTED = "38;5;244";

interface ResolvedWordmarkOptions {
  version: string;
  columns: number;
  env: NodeJS.ProcessEnv;
  isTty: boolean;
  platform: NodeJS.Platform;
  color: boolean;
  unicode: boolean;
}

function visibleWidth(value: string): number {
  return value.replace(ANSI_PATTERN, "").length;
}

function linesFit(value: string, columns: number): boolean {
  return value.split("\n").every((line) => visibleWidth(line) <= columns);
}

function style(code: string, value: string, enabled: boolean): string {
  return enabled ? `\u001b[${code}m${value}\u001b[0m` : value;
}

function resolveOptions(options: WordmarkOptions = {}): ResolvedWordmarkOptions {
  const env = options.env ?? process.env;
  const isTty = options.isTty ?? Boolean(process.stdout.isTTY);
  const platform = options.platform ?? process.platform;
  const columns = Number.isFinite(options.columns) && Number(options.columns) > 0
    ? Math.floor(Number(options.columns))
    : (process.stdout.columns || 80);
  const plainRequested = "NO_COLOR" in env || env.POIMEN_PLAIN === "1" || env.TERM === "dumb";
  const color = !plainRequested && !("CI" in env) && (options.color ?? colorsEnabled(env, isTty));
  const unicode = !plainRequested && (options.unicode ?? unicodeSymbolsEnabled(env, isTty, platform));
  return { version: options.version ?? POIMEN_VERSION, columns, env, isTty, platform, color, unicode };
}

function fullWordmark(options: ResolvedWordmarkOptions): string {
  const accent = style(GOLD, "●", options.color);
  const version = style(MUTED, `v${options.version}`, options.color);
  const tagline = style(MUTED, TAGLINE, options.color);
  return [
    "╷╭───╮",
    "├╯   ●  poimen",
    `${accent}        ${version}`,
    `         ${tagline}`,
  ].join("\n");
}

function compactWordmark(options: ResolvedWordmarkOptions): string {
  const accent = style(GOLD, "●", options.color);
  const version = style(MUTED, `v${options.version}`, options.color);
  return `${accent}  poimen ${version}`;
}

function plainWordmark(options: ResolvedWordmarkOptions): string {
  const lockup = `poimen v${options.version}`;
  if (visibleWidth(lockup) <= options.columns) {
    return visibleWidth(TAGLINE) <= options.columns ? `${lockup}\n${TAGLINE}` : lockup;
  }
  const version = `v${options.version}`;
  if (visibleWidth("poimen") <= options.columns && visibleWidth(version) <= options.columns) {
    return `poimen\n${version}`;
  }
  return visibleWidth("poimen") <= options.columns ? "poimen" : "";
}

export function selectWordmarkVariant(options: WordmarkOptions = {}): WordmarkVariant {
  const resolved = resolveOptions(options);
  if (!resolved.isTty || "CI" in resolved.env) return "hidden";
  if (!resolved.unicode || "NO_COLOR" in resolved.env || resolved.env.POIMEN_PLAIN === "1" || resolved.env.TERM === "dumb") {
    return "plain";
  }
  if (resolved.columns >= FULL_MIN_COLUMNS && linesFit(fullWordmark(resolved), resolved.columns)) return "full";
  if (linesFit(compactWordmark(resolved), resolved.columns)) return "compact";
  return "plain";
}

export function renderWordmark(options: WordmarkOptions = {}): string {
  const resolved = resolveOptions(options);
  const variant = selectWordmarkVariant(resolved);
  if (variant === "hidden") return "";
  const rendered = variant === "full"
    ? fullWordmark(resolved)
    : variant === "compact"
      ? compactWordmark(resolved)
      : plainWordmark(resolved);
  return linesFit(rendered, resolved.columns) ? rendered : "";
}
