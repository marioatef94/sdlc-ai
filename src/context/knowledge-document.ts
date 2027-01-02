import * as fs from "node:fs";
import * as path from "node:path";
import { resolveRepositoryFile } from "./repository-router.js";

/**
 * The one safety check for a knowledge document named by an index entry or by a caller.
 * `reference` is relative to `knowledgeRoot`. It refuses absolute paths, `..`, symlinks that
 * leave the root, a symlinked leaf, non-regular or non-Markdown targets, and (on case-insensitive
 * filesystems) a spelling that differs from the on-disk name, so a selected or read document is
 * always one the approved content revision covers. Returns the canonical absolute path.
 */
export function assertKnowledgeDocumentFile(knowledgeRoot: string, reference: string): string {
  const absolutePath = resolveRepositoryFile(knowledgeRoot, reference);
  if (/^adopted(?:[\\/]|$)/i.test(path.relative(fs.realpathSync.native(knowledgeRoot), absolutePath))) throw new Error("Migrated references cannot be used as canonical knowledge.");
  const declared = path.resolve(knowledgeRoot, reference);
  const leaf = fs.lstatSync(declared, { throwIfNoEntry: false });
  if (leaf?.isSymbolicLink()) throw new Error(`Knowledge document is a symlink and cannot be trusted: ${reference}`);
  if (leaf && (!leaf.isFile() || path.extname(reference) !== ".md")) throw new Error(`Knowledge document must be a regular .md file: ${reference}`);
  if (leaf && !fs.readdirSync(path.dirname(declared)).includes(path.basename(declared))) {
    throw new Error(`Knowledge document name does not match the file on disk exactly: ${reference}`);
  }
  return absolutePath;
}
