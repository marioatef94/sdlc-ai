import { describe, expect, it } from "../test-api.js";
import { parseReviewerInvocation } from "../../src/lifecycle/reviewer-selection.js";

const specialists = ["code-reviewer", "architecture-reviewer", "security-reviewer", "test-reviewer"];

describe("reviewer selection", () => {
  it("treats omitted selection and explicit full as equivalent", () => {
    expect(parseReviewerInvocation([], specialists)).toEqual(parseReviewerInvocation(["--reviewers", "full"], specialists));
  });

  it("preserves auto and explicit specialist selections", () => {
    expect(parseReviewerInvocation(["--reviewers", "auto"], specialists).selection).toEqual({ mode: "auto", reviewerIds: [] });
    expect(parseReviewerInvocation(["--reviewers", "code-reviewer,security-reviewer"], specialists).selection).toEqual({
      mode: "explicit",
      reviewerIds: ["code-reviewer", "security-reviewer"],
    });
  });

  it("rejects unknown, duplicate, conflicting, and malformed selections before work starts", () => {
    expect(() => parseReviewerInvocation(["--reviewers", "unknown"], specialists)).toThrow(/Unknown reviewer ID/);
    expect(() => parseReviewerInvocation(["--reviewers", "code-reviewer,code-reviewer"], specialists)).toThrow(/duplicate reviewer ID/);
    expect(() => parseReviewerInvocation(["--reviewers", "full,code-reviewer"], specialists)).toThrow(/cannot be combined/);
    expect(() => parseReviewerInvocation(["--reviewers"], specialists)).toThrow(/requires full, auto/);
    expect(() => parseReviewerInvocation(["--reviewers", "full", "--resume"], specialists)).toThrow(/cannot be combined/);
  });
});
