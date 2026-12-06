import { describe, expect, it } from "../test-api.js";
import { openFindingSeverities, reviewVerdict } from "../../src/lifecycle/review-verdict.js";
import { safeDisplayText } from "../../src/utils/public-text.js";
import { summaryHookShows } from "../../src/commands/phase-change-command.js";
import { cleanup, makeRepo } from "../helpers.js";
import * as fs from "node:fs";
import * as path from "node:path";

describe("review report details", () => {
  it("counts only unresolved findings by severity", () => {
    const report = "## Findings (M)\n| # | Severity | Finding | Location | Resolution |\n|---|---|---|---|---|\n| 1 | Medium | a | x | open |\n| 2 | low | b | y | open |\n| 3 | High | c | z | fixed |\n\n## Verdict (M)\n";
    expect(openFindingSeverities(report)).toBe("1 Medium, 1 Low");
    expect(openFindingSeverities(undefined)).toBe("");
  });

  it("reads the latest review round and tolerates emphasis", () => {
    expect(reviewVerdict("## Verdict\nSTATUS: BLOCKED\n\n## Verdict (rerun)\nSTATUS: PASS\n")).toBe("PASS");
    expect(reviewVerdict("## Verdict\n**STATUS:** PASS\n\n## Notes\nSTATUS: BLOCKED\n")).toBe("PASS");
    expect(reviewVerdict("## Verdict\nSTATUS: **WARN**\n")).toBe("WARN");
    expect(reviewVerdict("## Old\nSTATUS: BLOCKED\n## New\nSTATUS: PASS\n")).toBe("PASS");
    expect(reviewVerdict("## Verdict\nSTATUS: PASS | WARN | BLOCKED\n")).toBe(undefined);
    expect(openFindingSeverities("## Findings\n| 1 | **Medium** | a | x | open |\n")).toBe("1 Medium");
  });

  it("removes terminal control characters from displayed text", () => {
    expect(safeDisplayText("Fix \u001b[31mred\u001b[0m title")).toBe("Fix [31mred[0m title");
  });

  it("tells the agent not to repeat the summary only when the hook will show it", () => {
    const root = makeRepo();
    try {
      fs.mkdirSync(path.join(root, ".claude"), { recursive: true });
      fs.writeFileSync(path.join(root, ".claude", "settings.json"), JSON.stringify({ hooks: { PostToolUse: [{ hooks: [{ command: "poimen context summary-hook || true" }] }] } }));
      expect(summaryHookShows(root, { CLAUDECODE: "1" })).toBe(true);
      expect(summaryHookShows(root, { CLAUDECODE: "1", POIMEN_SUMMARY_HOOK: "off" })).toBe(false);
      expect(summaryHookShows(root, {})).toBe(false);
      fs.writeFileSync(path.join(root, ".claude", "settings.json"), "{}");
      expect(summaryHookShows(root, { CLAUDECODE: "1" })).toBe(false);
    } finally { cleanup(root); }
  });
});

describe("reviewVerdict STATUS heading", () => {
  it("reads the first line under a ## STATUS heading", () => {
    expect(reviewVerdict("# Independent Review: x\n\n## STATUS\n\nWARN\n\n## SUMMARY\nfine\n")).toBe("WARN");
    expect(reviewVerdict("## Status\nPASS\n")).toBe("PASS");
    expect(reviewVerdict("## Verdict\n\nBLOCKED\n")).toBe("BLOCKED");
  });
  it("accepts lowercase and Markdown emphasis", () => {
    expect(reviewVerdict("## STATUS\n\nwarn\n")).toBe("WARN");
    expect(reviewVerdict("## STATUS\n\n**WARN**\n")).toBe("WARN");
    expect(reviewVerdict("## STATUS\n\n_unavailable_\n")).toBe("UNAVAILABLE");
  });
  it("ignores a heading whose first line is not a verdict word", () => {
    expect(reviewVerdict("## STATUS\n\nAll good here\nWARN\n")).toBe(undefined);
  });
  it("lets the latest round win", () => {
    expect(reviewVerdict("## STATUS\n\nBLOCKED\n\n## SUMMARY\nx\n\n## STATUS\n\nPASS\n\n## SUMMARY\ny\n")).toBe("PASS");
  });
});

describe("reviewVerdict newest round across layouts (P-01)", () => {
  it("lets a later heading-style block override an earlier Verdict pass", () => {
    expect(reviewVerdict("## Verdict\nSTATUS: PASS\n\n## STATUS\n\nBLOCKED\n")).toBe("BLOCKED");
    expect(reviewVerdict("## Verdict\n\nPASS\n\n## STATUS\n\nUNAVAILABLE\n\n## SUMMARY\nx\n")).toBe("UNAVAILABLE");
  });
  it("lets a later Verdict section override an earlier heading-style block", () => {
    expect(reviewVerdict("## STATUS\n\nBLOCKED\n\n## Verdict (rerun)\nSTATUS: PASS\n")).toBe("PASS");
    expect(reviewVerdict("## STATUS\n\nPASS\n\n## Verdict (rerun)\nSTATUS: BLOCKED\n")).toBe("BLOCKED");
  });
  it("treats an unreadable newest round as unresolved, not as the older verdict", () => {
    expect(reviewVerdict("## Verdict\nSTATUS: PASS\n\n## Verdict (rerun)\nSTATUS: PASS | WARN | BLOCKED\n")).toBe(undefined);
    expect(reviewVerdict("## Verdict\nSTATUS: PASS\n\n## STATUS\n\nAll good\n")).toBe(undefined);
  });
  it("does not treat unrelated headings that start with Status as verdicts", () => {
    expect(reviewVerdict("## Verdict\nSTATUS: PASS\n\n## Status of tests\nall green\n")).toBe("PASS");
  });
});
