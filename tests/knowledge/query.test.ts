import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { defaultContextResolverIo } from "../../src/context/index-reader.js";
import { resolveTaskContext } from "../../src/context/resolver.js";
import { loadKnowledgeStore, readKnowledge, resolveKnowledge, summarizeKnowledgeIndex, KNOWLEDGE_QUERY_LIMITS, type KnowledgeSource } from "../../src/knowledge/query.js";
import { parseSections, slugifyHeading, bodyLines, sectionText } from "../../src/knowledge/sections.js";

const roots: string[] = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop()!, { recursive: true, force: true }); });

const REFUNDS_BODY = [
  "# Refunds", "Overview text.", "", "## Refund rules", "Rules live in `src/payments/RefundService.ts`.", "", "### Edge cases", "Partial refunds.", "",
  "## Settlement", "Unrelated to refunds paths.", "", "```", "## not a heading", "```", "", "## Settlement", "Second one.", "",
].join("\n");

function doc(feature: string, options: { status?: string; trust?: string; topics?: string[]; paths?: string[]; body?: string; extra?: string } = {}): string {
  return `---\nfeature: ${feature}\ncategory: business\nclassification: CONFIRMED\nstatus: ${options.status ?? "approved"}\ntrust: ${options.trust ?? "approved"}\ntopic_triggers: [${(options.topics ?? []).join(", ")}]\npath_triggers: [${(options.paths ?? []).join(", ")}]\nlast_validated: 2026-08-01\nlast_validated_commit: abc1234\n${options.extra ?? ""}---\n${options.body ?? `# ${feature}\nBody.\n`}`;
}

function fixture(docs: Record<string, string>): { root: string; source: KnowledgeSource } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-kq-")); roots.push(root);
  const knowledge = path.join(root, "knowledge");
  fs.mkdirSync(knowledge, { recursive: true });
  fs.writeFileSync(path.join(knowledge, "index.md"), `---\nlayout: repo-feature-oriented\nrepo_id: svc\nscan_mode: full\ncoverage: fixture\nstatus: approved\ntrust: approved\n---\n${Object.keys(docs).sort().map((file) => `- [${file}](${file})`).join("\n")}\n`);
  for (const [relative, content] of Object.entries(docs)) {
    const file = path.join(knowledge, relative); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content);
  }
  const io = { ...defaultContextResolverIo(), approvalState: () => "matches-approved" as const };
  return { root, source: { knowledgeRoot: fs.realpathSync(knowledge), repoRoot: fs.realpathSync(root), repoId: "svc", io } };
}

const standard = () => fixture({
  "business/refunds.md": doc("refunds", { topics: ["refunds"], paths: ["src/payments/**"], body: REFUNDS_BODY }),
  "business/settlement.md": doc("settlement", { topics: ["settlement"], paths: ["src/settlement/**"] }),
  "business/conflicted.md": doc("conflicted", { status: "conflicted", trust: "conflicted", topics: ["refunds"] }),
  "business/draft.md": doc("draft-refunds", { status: "draft", trust: "draft", topics: ["refunds"] }),
});

describe("heading slugs and sections", () => {
  it("slugs are deterministic", () => {
    expect(slugifyHeading("Refund rules")).toBe("refund-rules");
    expect(slugifyHeading("The `RefundService` [API](http://x) & more!")).toBe("the-refundservice-api-more");
    expect(slugifyHeading("  --  ")).toBe("section");
    expect(slugifyHeading("Ünï Çode 2")).toBe("ünï-çode-2");
  });

  it("slices a section through its sub-sections, ignores fenced headings, and de-duplicates ids", () => {
    const lines = bodyLines(REFUNDS_BODY);
    const sections = parseSections(lines);
    expect(sections.map((section) => section.id)).toEqual(["refunds", "refund-rules", "edge-cases", "settlement", "settlement-2"]);
    const rules = sections.find((section) => section.id === "refund-rules")!;
    expect(sectionText(lines, rules)).toContain("Partial refunds.");
    expect(sectionText(lines, rules)).not.toContain("Unrelated");
    expect(sectionText(lines, sections.find((section) => section.id === "settlement")!)).toContain("## not a heading");
  });
});

describe("task-less resolve", () => {
  it("matches path and topic triggers, ranks deterministically, and returns metadata plus section ids without bodies", () => {
    const { source } = standard();
    const store = loadKnowledgeStore(source);
    const result = resolveKnowledge(store, { paths: ["src/payments/RefundService.ts"], topics: ["refunds"] });
    expect(result.documents.map((entry) => entry.id)).toEqual(["refunds", "draft-refunds"]);
    const refunds = result.documents[0]!;
    expect(refunds).toMatchObject({ path: "business/refunds.md", status: "approved", classification: "CONFIRMED", last_validated_commit: "abc1234" });
    expect(refunds.reasons).toEqual(["path:src/payments/**", "topic:refunds"]);
    // heading "Refunds" matches the topic; "Refund rules" is covered by the outer "Refunds" section, which includes it.
    expect(refunds.sections.map((section) => section.id)).toEqual(["refunds"]);
    expect(JSON.stringify(result)).not.toContain("Overview text.");
    expect(result.diagnostics.some((entry) => entry.state === "conflicted")).toBe(true);
    expect(resolveKnowledge(store, { paths: ["src/payments/RefundService.ts"], topics: ["refunds"] })).toEqual(result);
  });

  it("includes only matching section text with withSections, and falls back to an outline when no heading matches", () => {
    const { source } = fixture({ "business/refunds.md": doc("refunds", { paths: ["src/payments/**"], body: REFUNDS_BODY }) });
    const store = loadKnowledgeStore(source);
    const withText = resolveKnowledge(store, { paths: ["src/payments/RefundService.ts"], withSections: true });
    const sections = withText.documents[0]!.sections;
    expect(sections.map((section) => section.id)).toEqual(["refund-rules"]); // its own text names the changed path
    expect(sections[0]!.text).toContain("Partial refunds.");
    expect(sections[0]!.text).not.toContain("Overview text.");
    const none = resolveKnowledge(store, { paths: ["src/payments/Other.ts"], withSections: true });
    expect(none.documents[0]!.sections).toEqual([]);
    expect(none.documents[0]!.outline?.map((entry) => entry.id)).toContain("refund-rules");
  });

  it("returns nothing for a path no trigger covers, and rejects empty or oversized input", () => {
    const { source } = standard();
    const store = loadKnowledgeStore(source);
    expect(resolveKnowledge(store, { paths: ["docs/readme.md"] }).documents).toEqual([]);
    expect(() => resolveKnowledge(store, {})).toThrow(/at least one path or topic/);
    expect(() => resolveKnowledge(store, { paths: Array.from({ length: KNOWLEDGE_QUERY_LIMITS.maxPaths + 1 }, (_, index) => `a${index}`) })).toThrow(/Too many/);
  });

  it("demotes approved labels to draft when the approval record does not match", () => {
    const { source } = standard();
    const store = loadKnowledgeStore({ ...source, io: { ...source.io!, approvalState: () => "changed-since-approval" } });
    expect(resolveKnowledge(store, { topics: ["refunds"] }).documents.find((entry) => entry.id === "refunds")?.status).toBe("draft");
  });

  it("bounds section text per response and marks truncation", () => {
    const big = `# Big refunds\n${"x".repeat(KNOWLEDGE_QUERY_LIMITS.maxResolveTextBytes + 500)}\n`;
    const { source } = fixture({ "business/big.md": doc("big", { topics: ["refunds"], body: big }) });
    const result = resolveKnowledge(loadKnowledgeStore(source), { topics: ["refunds"], withSections: true });
    expect(result.truncated).toBe(true);
    expect(Buffer.byteLength(result.documents[0]!.sections[0]!.text!, "utf8")).toBeLessThanOrEqual(KNOWLEDGE_QUERY_LIMITS.maxResolveTextBytes);
  });

  it("selects the same documents, in the same order, as the task-based resolver for the same triggers", () => {
    const { root, source } = standard();
    execFileSync("git", ["init", "--quiet"], { cwd: root });
    const control = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-kq-control-")); roots.push(control);
    const taskResult = resolveTaskContext({
      controlRoot: control, namespace: "atlas",
      project: { repo: { id: "control-hub" }, workspace: { role: "root", repos: [{ id: "svc", enabled: true, knowledge: { placement_policy: "target-repo" } }] } },
      local: { repo_connections: { svc: { path: root } } }, taskId: "T-1", phase: "analysis", repositories: { primary: "svc" },
      changedPaths: ["src/payments/RefundService.ts"], topics: ["refunds"], io: source.io, now: "2026-08-04T12:00:00.000Z",
    });
    expect(taskResult.status).toBe("resolved");
    const direct = resolveKnowledge(loadKnowledgeStore(source), { paths: ["src/payments/RefundService.ts"], topics: ["refunds"] });
    expect(direct.documents.map((entry) => `knowledge/${entry.path}`)).toEqual(taskResult.selected_context.map((entry) => entry.relative_path));
    expect(direct.documents.map((entry) => entry.reasons)).toEqual(taskResult.selected_context.map((entry) => entry.selection_reasons));
  });
});

describe("knowledge read", () => {
  it("returns frontmatter with the whole body or a single section", () => {
    const { source } = standard();
    const store = loadKnowledgeStore(source);
    const whole = readKnowledge(store, "refunds");
    expect(whole.frontmatter.feature).toBe("refunds");
    expect(whole.content).toContain("Overview text.");
    expect(whole.outline.map((entry) => entry.id)).toContain("edge-cases");
    const byPath = readKnowledge(store, "business/refunds.md", "refund-rules");
    expect(byPath.section?.id).toBe("refund-rules");
    expect(byPath.content).toContain("Partial refunds.");
    expect(byPath.content).not.toContain("Overview text.");
    expect(() => readKnowledge(store, "refunds", "nope")).toThrow(/No section "nope".*refund-rules/);
    expect(() => readKnowledge(store, "missing-doc")).toThrow(/No indexed knowledge document/);
  });

  it("truncates a response over the read limit", () => {
    const { source } = fixture({ "business/big.md": doc("big", { body: `# Big\n${"y".repeat(KNOWLEDGE_QUERY_LIMITS.maxReadBytes * 2)}\n` }) });
    const result = readKnowledge(loadKnowledgeStore(source), "big");
    expect(result.truncated).toBe(true);
    expect(Buffer.byteLength(result.content, "utf8")).toBeLessThanOrEqual(KNOWLEDGE_QUERY_LIMITS.maxReadBytes);
    expect(result.total_bytes).toBeGreaterThan(KNOWLEDGE_QUERY_LIMITS.maxReadBytes);
  });

  it("summarizes the index from frontmatter only", () => {
    const { source } = standard();
    const summary = summarizeKnowledgeIndex(loadKnowledgeStore(source));
    expect(summary.document_count).toBe(4);
    expect(summary.documents[0]).toHaveProperty("topic_triggers");
    expect(JSON.stringify(summary)).not.toContain("Overview text.");
  });
});

describe("path jail", () => {
  it("rejects .. and absolute paths", () => {
    const { root, source } = standard();
    fs.writeFileSync(path.join(root, "secret.md"), "top secret");
    const store = loadKnowledgeStore(source);
    expect(() => readKnowledge(store, "../secret.md")).toThrow(/Path refused/);
    expect(() => readKnowledge(store, "business/../../secret.md")).toThrow(/Path refused/);
    expect(() => readKnowledge(store, path.join(root, "secret.md"))).toThrow(/Path refused|Absolute/);
    expect(() => readKnowledge(store, "C:/secret.md")).toThrow(/Absolute/);
  });

  it("rejects a symlink that resolves outside the root, as a file and as a directory", () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "poimen-outside-")); roots.push(outside);
    fs.writeFileSync(path.join(outside, "leak.md"), "---\nfeature: leak\n---\n# Leak\nSECRET\n");
    const { source } = standard();
    fs.symlinkSync(path.join(outside, "leak.md"), path.join(source.knowledgeRoot, "business", "link.md"));
    fs.symlinkSync(outside, path.join(source.knowledgeRoot, "linked-dir"));
    fs.appendFileSync(path.join(source.knowledgeRoot, "index.md"), "- [l](business/link.md)\n- [d](linked-dir/leak.md)\n");
    const store = loadKnowledgeStore(source);
    expect(store.documents.some((entry) => entry.id === "leak")).toBe(false);
    expect(store.diagnostics.filter((entry) => entry.state === "blocked").length).toBeGreaterThanOrEqual(2);
    expect(() => readKnowledge(store, "business/link.md")).toThrow(/Path refused/);
    expect(() => readKnowledge(store, "linked-dir/leak.md")).toThrow(/Path refused/);
    expect(JSON.stringify(resolveKnowledge(store, { topics: ["leak", "refunds"], withSections: true }))).not.toContain("SECRET");
  });

  it("refuses an unindexed document inside the root", () => {
    const { source } = standard();
    fs.writeFileSync(path.join(source.knowledgeRoot, "business", "hidden.md"), doc("hidden"));
    expect(() => readKnowledge(loadKnowledgeStore(source), "business/hidden.md")).toThrow(/Not an indexed/);
  });
});

describe("review regressions", () => {
  it("reads CRLF documents, ids that contain a slash, and a fence closed only by a bare marker", () => {
    const crlf = doc("payments/refunds", { topics: ["refunds"], body: "# Top\nText\n" }).replaceAll("\n", "\r\n");
    const { source } = fixture({ "business/crlf.md": crlf });
    const store = loadKnowledgeStore(source);
    expect(store.documents.map((entry) => entry.id)).toEqual(["payments/refunds"]);
    expect(readKnowledge(store, "payments/refunds").frontmatter.feature).toBe("payments/refunds");
    expect(readKnowledge(store, "business/crlf.md").path).toBe("business/crlf.md");
    const lines = bodyLines("# A\n```md\n```js\n# fake\n```\n# real\n");
    expect(parseSections(lines).map((section) => section.id)).toEqual(["a", "real"]);
  });

  it("matches changed paths only as complete references", () => {
    const body = "# Doc\n## One\nSee src/payments/a.tsx only.\n## Two\nSee `src/payments/a.ts`.\n";
    const { source } = fixture({ "business/d.md": doc("d", { paths: ["src/**"], body }) });
    const result = resolveKnowledge(loadKnowledgeStore(source), { paths: ["src/payments/a.ts"] });
    expect(result.documents[0]!.sections.map((section) => section.id)).toEqual(["two"]);
  });

  it("re-reads the approval record on every load", () => {
    const { source } = standard();
    let state: "matches-approved" | "not-approved" = "matches-approved";
    const live: KnowledgeSource = { ...source, approvalRecordProvider: () => state, io: { ...source.io!, approvalState: (_r, _k, _i, record) => (record === "matches-approved" ? "matches-approved" : "not-approved") } };
    expect(loadKnowledgeStore(live).documents.find((entry) => entry.id === "refunds")!.status).toBe("approved");
    state = "not-approved";
    expect(loadKnowledgeStore(live).documents.find((entry) => entry.id === "refunds")!.status).toBe("draft");
  });

  it("handles thousands of duplicate headings without stalling", () => {
    const body = Array.from({ length: 5000 }, () => "## Same\ntext").join("\n");
    const started = Date.now();
    const ids = parseSections(bodyLines(body)).map((section) => section.id);
    expect(new Set(ids).size).toBe(5000);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe("approval report and min trust", () => {
  it("reports why approved labels are trusted or demoted", () => {
    const { source } = standard();
    const ok = loadKnowledgeStore(source);
    expect(ok.approval.state).toBe("matches-approved");
    expect(ok.documents.find((entry) => entry.id === "refunds")!.approval).toBe("verified");
    expect(ok.documents.find((entry) => entry.id === "draft-refunds")!.approval).toBe("none");
    const bad = loadKnowledgeStore({ ...source, io: { ...source.io!, approvalState: () => "not-approved" } });
    expect(bad.approval.state).toBe("not-approved");
    expect(bad.approval.hint).toContain("human must approve");
    const result = resolveKnowledge(bad, { topics: ["refunds"] });
    expect(result.approval.state).toBe("not-approved");
    expect(result.documents.find((entry) => entry.id === "refunds")).toMatchObject({ status: "draft", approval: "demoted" });
    expect(summarizeKnowledgeIndex(bad).approval.state).toBe("not-approved");
  });

  it("filters by min trust and counts what it left out", () => {
    const { source } = standard();
    const store = loadKnowledgeStore(source);
    const any = resolveKnowledge(store, { topics: ["refunds"] });
    expect(any.documents.map((entry) => entry.id)).toEqual(["refunds", "draft-refunds"]);
    const approved = resolveKnowledge(store, { topics: ["refunds"], minTrust: "approved" });
    expect(approved.documents.map((entry) => entry.id)).toEqual(["refunds"]);
    expect(approved.excluded_by_min_trust).toBe(1);
    expect(approved.min_trust).toBe("approved");
    expect(resolveKnowledge(store, { topics: ["refunds"], minTrust: "draft" }).documents).toHaveLength(2);
    // Demoted knowledge is not approved, so min trust approved returns nothing.
    const demoted = loadKnowledgeStore({ ...source, io: { ...source.io!, approvalState: () => "changed-since-approval" } });
    expect(resolveKnowledge(demoted, { topics: ["refunds"], minTrust: "approved" }).documents).toEqual([]);
    expect(() => resolveKnowledge(store, { topics: ["refunds"], minTrust: "bogus" as any })).toThrow(/Invalid min trust/);
  });
});
