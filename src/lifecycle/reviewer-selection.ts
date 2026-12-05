import { CliError } from "../types/index.js";

export type ReviewerSelectionMode = "full" | "auto" | "explicit";
export type ReviewerControl = "start" | "resume" | "cancel";

export interface ReviewerInvocation {
  control: ReviewerControl;
  selection: { mode: ReviewerSelectionMode; reviewerIds: string[] };
}

/** Provider-neutral reviewer argument validation. Specialist routing remains catalog-driven. */
export function parseReviewerInvocation(
  args: readonly string[],
  availableSpecialistIds: readonly string[],
): ReviewerInvocation {
  let control: ReviewerControl = "start";
  let rawSelection: string | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const value = args[index]!;
    if (value === "--reviewers") {
      if (rawSelection !== undefined) throw new CliError("--reviewers may be supplied only once.");
      const selected = args[++index];
      if (selected === undefined || selected.startsWith("--")) {
        throw new CliError("--reviewers requires full, auto, or a comma-separated reviewer ID list.");
      }
      rawSelection = selected;
    } else if (value === "--resume" || value === "--cancel") {
      if (control !== "start") throw new CliError("--resume and --cancel are mutually exclusive and may be supplied only once.");
      control = value === "--resume" ? "resume" : "cancel";
    } else if (value.startsWith("--")) {
      throw new CliError(`Unknown reviewer option: ${value}.`);
    } else {
      throw new CliError(`Unexpected reviewer argument: ${value}.`);
    }
  }

  if (control !== "start" && rawSelection !== undefined) {
    throw new CliError("Reviewer selection cannot be combined with --resume or --cancel.");
  }
  if (control !== "start") return { control, selection: { mode: "full", reviewerIds: [] } };
  if (rawSelection === undefined || rawSelection === "full") {
    return { control, selection: { mode: "full", reviewerIds: [] } };
  }
  if (rawSelection === "auto") return { control, selection: { mode: "auto", reviewerIds: [] } };

  const reviewerIds = rawSelection.split(",").map((id) => id.trim());
  if (reviewerIds.some((id) => id.length === 0)) throw new CliError("Reviewer selection contains an empty reviewer ID.");
  if (reviewerIds.includes("full") || reviewerIds.includes("auto")) {
    throw new CliError("full and auto are selection modes and cannot be combined with reviewer IDs.");
  }
  const duplicate = reviewerIds.find((id, index) => reviewerIds.indexOf(id) !== index);
  if (duplicate) throw new CliError(`Reviewer selection contains duplicate reviewer ID: ${duplicate}.`);
  const available = new Set(availableSpecialistIds);
  const unknown = reviewerIds.find((id) => !available.has(id));
  if (unknown) throw new CliError(`Unknown reviewer ID: ${unknown}.`);
  return { control, selection: { mode: "explicit", reviewerIds } };
}
