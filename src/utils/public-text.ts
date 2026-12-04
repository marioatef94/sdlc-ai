/** Bound presentation text before it enters a derived task view. */
export function safeDisplayText(value: unknown): string {
  return String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, "").replace(/\b[A-Za-z]:[\\/][^\s,;]+/g, "[local path]")
    .replace(/\/(?:Users|home|tmp|var\/folders)\/[^\s,;]+/g, "[local path]")
    .replace(/\b(?:ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9_-]{20,})\b/g, "[credential]")
    .replace(/\b(password|token|secret)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]");
}
