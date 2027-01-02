import { indexReferences } from "../knowledge/index-references.js";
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
      const offset = buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf ? 3 : 0;
      if (total === offset + 4 && !/^---[\r\n]$/.test(buffer.subarray(offset, total).toString("utf8"))) return { metadata: null, bytesRead: total };
      if (total === offset + 5 && buffer[offset + 3] === 0x0d && buffer[offset + 4] !== 0x0a) return { metadata: null, bytesRead: total };
      const lfClosed = total >= 5 && buffer.subarray(total - 5, total).toString("utf8") === "\n---\n";
      const crlfClosed = total >= 7 && buffer.subarray(total - 7, total).toString("utf8") === "\r\n---\r\n";
      if (lfClosed || crlfClosed) {
        const text = buffer.subarray(offset, total).toString("utf8").replaceAll("\r\n", "\n");
        return { metadata: parseYaml(text.slice(4, text.lastIndexOf("\n---\n"))) as Record<string, unknown>, bytesRead: total };
      }
    }
    return { metadata: null, bytesRead: total };
  } finally { fs.closeSync(handle); }
}

export function parseIndexReferences(indexText: string): string[] {
  const text = indexText.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  const end = text.startsWith("---\n") ? text.indexOf("\n---", 4) : -1;
  return [...new Set(indexReferences(end >= 0 ? text.slice(end + 4) : text))].sort();
}
