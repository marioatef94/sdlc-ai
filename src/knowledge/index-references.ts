import * as path from "node:path";

/** Preserve occurrences so validation can diagnose duplicates before selection deduplicates. */
export function indexReferences(body: string): string[] {
  const references: string[] = [];
  for (const match of body.matchAll(/\[[^\]]*\]\(([^)]+)\)|`([^`]+\.md)`/g)) {
    const value = (match[1] ?? match[2] ?? "").trim().replace(/^<|>$/g, "").split("#")[0]!
      .replaceAll("\\", "/").replace(/^\.\//, "");
    if (!value.endsWith(".md") || value.includes("<") || /^[a-z]+:/i.test(value) || path.isAbsolute(value) || value.split("/").includes("..")) continue;
    references.push(value.replace(/^.*?knowledge\//, ""));
  }
  return references;
}
