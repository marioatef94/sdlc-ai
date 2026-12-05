import { POIMEN_VERSION } from "../version.js";
import { colorsEnabled, unicodeSymbolsEnabled } from "./terminal.js";
import { auroraText } from "./aurora.js";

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

function style(tone: "active" | "brand" | "error" | "muted", value: string, enabled: boolean, env: NodeJS.ProcessEnv): string {
  return auroraText(tone, value, enabled, env);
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
  const accent = style("error", "●", options.color, options.env);
  const version = style("muted", `v${options.version}`, options.color, options.env);
  const tagline = style("muted", TAGLINE, options.color, options.env);
  return [
    style("active", "╷╭───╮", options.color, options.env),
    style("brand", "├╯   ●  poimen", options.color, options.env),
    `${accent}        ${version}`,
    `         ${tagline}`,
  ].join("\n");
}

function compactWordmark(options: ResolvedWordmarkOptions): string {
  const accent = style("error", "●", options.color, options.env);
  const version = style("muted", `v${options.version}`, options.color, options.env);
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
