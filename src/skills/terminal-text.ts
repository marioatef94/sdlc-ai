/**
 * Render untrusted text safely for a terminal: C0/C1 control characters (keeping tab and
 * newline unless `singleLine`), Unicode format characters such as bidi embeddings,
 * overrides, and isolates (U+202A–U+202E, U+2066–U+2069), marks (U+200E/U+200F, U+061C),
 * zero-width characters, and line/paragraph separators are shown as visible `\uXXXX`
 * escapes instead of being interpreted.
 */
export function escapeTerminalControls(text: string, options: { singleLine?: boolean } = {}): string {
  const pattern = options.singleLine
    ? /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu
    : /(?![\t\n])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
  return text.replace(pattern, (char) => {
    const code = char.codePointAt(0)!;
    return code > 0xffff ? `\\u{${code.toString(16)}}` : `\\u${code.toString(16).padStart(4, "0")}`;
  });
}

/** Escape a single-line untrusted preview field (names, paths, URLs, revisions). */
export function escapeTerminalField(text: string | undefined): string {
  return escapeTerminalControls(text ?? "", { singleLine: true });
}

