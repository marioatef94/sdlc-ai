import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import type { ContextResolverIo } from "./types.js";
import { MAX_REPOSITORY_TEXT_BYTES, openRegularFile, readBoundedText } from "../utils/filesystem.js";
import { knowledgeApprovalState } from "../knowledge/approval-drift.js";

const FRONTMATTER_LIMIT = 64 * 1024;

export function defaultContextResolverIo(): ContextResolverIo {
  return {
    exists: fs.existsSync,
    realpath: (file) => fs.realpathSync.native(file),
    readIndex: (file) => readBoundedText(file, MAX_REPOSITORY_TEXT_BYTES, `Knowledge index ${path.basename(file)}`),
    readFrontmatter: readFrontmatterOnly,
    readDocument: (file) => readBoundedText(file, MAX_REPOSITORY_TEXT_BYTES, `Knowledge document ${path.basename(file)}`),
    now: () => new Date().toISOString(),
    monotonicMs: () => Number(process.hrtime.bigint() / 1_000_000n),
    approvalState: knowledgeApprovalState,
  };
}

export function readFrontmatterOnly(file: string): { metadata: Record<string, unknown> | null; bytesRead: number } {
  const handle = openRegularFile(file, `Knowledge document ${path.basename(file)}`);
  try {
    const buffer = Buffer.alloc(FRONTMATTER_LIMIT);
    let total = 0;
    while (total < FRONTMATTER_LIMIT) {
      const count = fs.readSync(handle, buffer, total, 1, total);
      if (!count) break;
      total += count;
      if (total === 4 && buffer.subarray(0, 4).toString("utf8") !== "---\n" && buffer.subarray(0, 4).toString("utf8") !== "---\r") return { metadata: null, bytesRead: total };
      if (total === 5 && buffer[3] === 0x0d && buffer[4] !== 0x0a) return { metadata: null, bytesRead: total };
      const lfClosed = total >= 5 && buffer.subarray(total - 5, total).toString("utf8") === "\n---\n";
      const crlfClosed = total >= 7 && buffer.subarray(total - 7, total).toString("utf8") === "\r\n---\r\n";
      if (lfClosed || crlfClosed) {
        const text = buffer.subarray(0, total).toString("utf8").replaceAll("\r\n", "\n");
        return { metadata: parseYaml(text.slice(4, text.lastIndexOf("\n---\n"))) as Record<string, unknown>, bytesRead: total };
      }
    }
    return { metadata: null, bytesRead: total };
  } finally { fs.closeSync(handle); }
}

export function parseIndexReferences(indexText: string): string[] {
  const end = indexText.startsWith("---\n") ? indexText.indexOf("\n---", 4) : -1;
  const body = end >= 0 ? indexText.slice(end + 4) : indexText;
  const found = new Set<string>();
  for (const match of body.matchAll(/\[[^\]]*\]\(([^)]+\.md)(?:#[^)]+)?\)|`([^`]+\.md)`/g)) {
    const value = (match[1] ?? match[2] ?? "").trim().replace(/^<|>$/g, "").replaceAll("\\", "/").replace(/^\.\//, "");
    if (!value || value.includes("<") || /^https?:/i.test(value) || path.isAbsolute(value) || value.split("/").includes("..")) continue;
    found.add(value.replace(/^.*?knowledge\//, ""));
  }
  return [...found].sort();
}
