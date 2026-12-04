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
