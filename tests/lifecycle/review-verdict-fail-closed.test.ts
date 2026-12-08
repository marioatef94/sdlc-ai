import { describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { parseReviewVerdict, reviewVerdict } from "../../src/lifecycle/review-verdict.js";
import { checkApproveEligibility, emptyDisposition, type TaskClosureManifest } from "../../src/lifecycle/task-closure.js";

// Fail-closed rule (review-4 N-1, N-2): anything ambiguous blocks approval; filled templates stay approvable.

const FENCE = "```";
const template = fs.readFileSync(path.join(process.cwd(), "framework", "templates", "review.md"), "utf8");
const filled = (word: string, details = "…") => template.replace("STATUS: PASS | WARN | BLOCKED", `STATUS: ${word}`).replace("DETAILS: …", `DETAILS: ${details}`);
const fenced = (word: string, details = "d") => `## Verdict (M)\n\n${FENCE}\nSTATUS: ${word}\nSUMMARY: s\nDETAILS: ${details}\n${FENCE}\n`;

// The legacy manifest (no workflow_selection) is the path where an unresolved verdict used to be accepted.
const legacy: TaskClosureManifest = {
  lifecycle: { current_phase: "human-review", execution_mode: "manual", disposition: emptyDisposition() },
  phases: { testing: "passed", ai_review: "passed" },
  approvals: { human_review: { status: "pending", decided_by: null, decided_at: null, conditions: [], source_reference: null, reason: "", history: [] } },
  review_findings: [],
};
const approvable = (report: string): boolean => {
  const parsed = parseReviewVerdict(report);
  return checkApproveEligibility(legacy, { verdict: parsed.verdict, problem: parsed.problem }).eligible;
};

describe("review verdict fail-closed matrix: normal reports stay approvable", () => {
  const cases: [string, string, string][] = [
    ["filled template PASS", filled("PASS"), "PASS"],
    ["filled template WARN", filled("WARN"), "WARN"],
    ["filled template PASS with CRLF", filled("PASS").replace(/\n/g, "\r\n"), "PASS"],
    ["template DETAILS with a nested js snippet", filled("PASS", `see\n${FENCE}js\nconst x = 1;\n${FENCE}`), "PASS"],
    ["template DETAILS with a bare fenced snippet", filled("WARN", `output was\n${FENCE}\nok 12 tests\n${FENCE}`), "WARN"],
    ["template DETAILS with a tilde snippet", filled("PASS", "log\n~~~\nnpm test: ok\n~~~"), "PASS"],
    ["four-backtick verdict fence around a snippet", "## Verdict\n\n````\nSTATUS: PASS\nDETAILS:\n```ts\nlet a = 1;\n```\n````\n", "PASS"],
    ["round 2 PASS after a BLOCKED round 1", `${filled("BLOCKED")}`.replace("## External Context Used", `## Verdict (round 2)\n\n${FENCE}\nSTATUS: PASS\nSUMMARY: fixed\nDETAILS: d\n${FENCE}\n\n## External Context Used`), "PASS"],
    ["return contract without a heading", "STATUS: WARN\nSUMMARY: 1 Low\nDETAILS: review.md\n", "WARN"],
    ["STATUS heading layout", "# Independent Review: x\n\n## STATUS\n\nWARN\n\n## SUMMARY\nfine\n", "WARN"],
    ["prose before the verdict fence", "## Verdict (M)\n\nFinal result:\n\n```\nSTATUS: PASS\n```\n", "PASS"],
    ["emphasis on the STATUS line", "## Verdict\n**STATUS:** PASS\n", "PASS"],
    ["a verdict sub-heading inside a round", "## Verdict (M)\n\n### Details\n\nSTATUS: PASS\n", "PASS"],
    ["a specialist BLOCKED row before the verdict", filled("PASS").replace("|---|---|---|---|\n\n## Scope", "|---|---|---|---|\n| security-reviewer | BLOCKED | fixed later | reviewers/security-reviewer.md |\n\n## Scope"), "PASS"],
  ];
  for (const [name, report, word] of cases) {
    it(name, () => {
      expect(parseReviewVerdict(report)).toEqual({ verdict: word });
      expect(approvable(report)).toBe(true);
    });
  }
});

describe("review verdict fail-closed matrix: blocking signals win", () => {
  const cases: [string, string][] = [
    // review-4 N-1 repros
    ["unclosed fence after a BLOCKED verdict", `${fenced("BLOCKED")}\n## Notes\n${FENCE}\nlog\n`],
    ["unclosed comment after a BLOCKED verdict", `${fenced("BLOCKED")}\n<!-- todo\n`],
    ["one stray fence line in BLOCKED DETAILS", fenced("BLOCKED", `see\n${FENCE}\nlog`)],
    ["bare fenced snippet in BLOCKED DETAILS", fenced("BLOCKED", `see\n${FENCE}\nlog\n${FENCE}`)],
    ["js snippet in BLOCKED DETAILS", fenced("BLOCKED", `see\n${FENCE}js\nx\n${FENCE}`)],
    ["js snippet in the BLOCKED template", filled("BLOCKED", `see\n${FENCE}js\nx\n${FENCE}`)],
    // review-4 N-2 repros
    ["round heading with a fenced BLOCKED", `${fenced("PASS")}\n## Review round 2\n\n${FENCE}\nSTATUS: BLOCKED\n${FENCE}\n`],
    ["Round 2 verdict heading with a fenced BLOCKED", `${fenced("PASS")}\n## Round 2 verdict\n\n${FENCE}\nSTATUS: BLOCKED\n${FENCE}\n`],
    ["prose then a fenced BLOCKED in the same section", `${fenced("PASS").trimEnd()}\n\nRerun:\n\n${FENCE}\nSTATUS: BLOCKED\n${FENCE}\n`],
    ["mid-line comment hiding a fake PASS round", `${fenced("BLOCKED")}\n## Notes\nold <!--\n## Verdict\nSTATUS: PASS\n-->\n`],
    ["bold verdict heading with a fenced BLOCKED", `${fenced("PASS")}\n## **Verdict** (round 2)\n\n${FENCE}\nSTATUS: BLOCKED\n${FENCE}\n`],
    ["BLOCKED with trailing text", `${fenced("PASS")}\nSTATUS: BLOCKED - regression\n`],
    ["level-1 verdict heading with a fenced BLOCKED", `${fenced("PASS")}\n# Verdict (round 2)\n\n${FENCE}\nSTATUS: BLOCKED\n${FENCE}\n`],
    ["inline STATUS: BLOCKED in later prose", `${fenced("PASS")}\n## Notes\nRound 1 said STATUS: BLOCKED; now fixed.\n`],
    ["wrapped BLOCKED line in DETAILS", fenced("PASS", "round 1 returned\nSTATUS: BLOCKED\nnow resolved")],
    ["nested tilde fence with BLOCKED", fenced("PASS", "output\n~~~\nSTATUS: BLOCKED\n~~~")],
    ["quoted BLOCKED in a later fence", `${fenced("PASS")}\n## Notes\n${FENCE}\nSTATUS: BLOCKED\n${FENCE}\n`],
    ["BLOCKED inside a later comment", `${fenced("PASS")}\n<!-- STATUS: BLOCKED -->\n`],
    ["fake newer round inside a fence", `${fenced("PASS")}\n${FENCE}md\n## Verdict (round 2)\nSTATUS: BLOCKED\n${FENCE}\n`],
    ["UNAVAILABLE bare word after the verdict", `${fenced("PASS")}\n## Specialists\n\nUNAVAILABLE\n`],
  ];
  for (const [name, report] of cases) {
    it(name, () => {
      expect(["BLOCKED", "UNAVAILABLE"].includes(reviewVerdict(report) ?? "")).toBe(true);
      expect(approvable(report)).toBe(false);
    });
  }
});

describe("review verdict fail-closed matrix: ambiguous reports block with a recovery message", () => {
  const cases: [string, string, RegExp][] = [
    ["stray fence line in PASS DETAILS", fenced("PASS", `see\n${FENCE}\nlog`), /code fence opened on line \d+ is never closed/],
    ["unclosed comment after PASS", `${fenced("PASS")}\n<!-- unfinished\n`, /HTML comment opened on line \d+ is never closed/],
    ["stray comment closer", `${fenced("PASS")}\nnote -->\n`, /"-->" outside an HTML comment/],
    ["unfilled template", template, /newest verdict section \(line \d+\) has no/],
    ["unfilled newest round after PASS", `${fenced("PASS")}\n## Verdict (round 2)\n\n${FENCE}\nSTATUS: PASS | WARN | BLOCKED\n${FENCE}\n`, /newest verdict section/],
    ["verdict word with trailing text", "## Verdict\n\n```\nSTATUS: PASS (no findings)\n```\n", /newest verdict section/],
    ["STATUS lines outside the verdict section", "## Verdict (M)\n\n## External Context Used (M)\nSTATUS: PASS\n", /newest verdict section/],
    ["empty report", "", /no "## Verdict" section/],
  ];
  for (const [name, report, problem] of cases) {
    it(name, () => {
      const parsed = parseReviewVerdict(report);
      expect(parsed.verdict).toBe(undefined);
      expect(problem.test(parsed.problem ?? "")).toBe(true);
      const reasons = checkApproveEligibility(legacy, parsed).reasons.join("\n");
      expect(reasons.includes("review.md has no clear verdict")).toBe(true);
      expect(reasons.includes("STATUS: PASS")).toBe(true);
    });
  }

  it("keeps a missing review.md out of the parser's problems", () => {
    expect(parseReviewVerdict(undefined)).toEqual({});
  });
});

describe("a later heading or quoted round never hides a BLOCKED verdict", () => {
  it.each([
    ["a specialist verdict sub-heading", `${fenced("BLOCKED")}\n### Specialist verdict\n\nSTATUS: PASS\n`],
    ["a quoted numbered round", fenced("BLOCKED", `\n${FENCE}\n## Verdict (round 1)\nSTATUS: PASS\n${FENCE}`)],
    ["a quoted unnumbered round", fenced("BLOCKED", `\n${FENCE}\n## Verdict\nSTATUS: PASS\n${FENCE}`)],
    ["a prose status line under PASS", fenced("PASS", "Round 1 status: BLOCKED, now fixed.")],
  ])("%s", (_name, report) => {
    expect(approvable(report)).toBe(false);
  });

  it("names the offending line", () => {
    expect(/line \d+ reads as a BLOCKED status/.test(parseReviewVerdict(fenced("PASS", "Round 1 status: BLOCKED, now fixed.")).problem ?? "")).toBe(true);
  });
});
