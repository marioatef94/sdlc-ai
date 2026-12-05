import { Separator } from "@inquirer/prompts";
import { select } from "./native-prompts.js";
import { poimenPromptTheme, selection } from "./prompt-theme.js";
import { CATEGORY_LABEL, type SmartProposal } from "../materialization/smart-merge.js";

/** Per-workspace choice after the consolidated Smart Merge summary. */
export type WorkspaceChoice = "accept-safe" | "one-by-one" | "unresolved" | "review" | "generated" | "keep" | "cancel";
/** Per-file choice for a change decided individually. */
export type FileChoice = "merge" | "generated" | "keep" | "diff";

/** Counts shown in the consolidated summary (see `mergeGroup`). */
export interface MergeSummaryCounts {
  /** Validated safe merges eligible for Accept All Safe Merges. */
  safe: number;
  /** No merge proposal exists; a version must be chosen. */
  unresolved: number;
  /** A proposal exists but needs an individual decision. */
  special: number;
  /** Ledger-proven updates that do not require conflict resolution. */
  generatedUpdates: number;
  /** Managed files that already match the current render. */
  unchanged: number;
}

export interface UpgradePrompts {
  navigation?: boolean;
  workspaceAction(input: { root: string } & MergeSummaryCounts): Promise<WorkspaceChoice>;
  fileDecision(input: { proposal: SmartProposal; canMerge: boolean }): Promise<FileChoice>;
}

export const interactiveUpgradePrompts: UpgradePrompts = {
  navigation: true,
  workspaceAction: ({ safe, unresolved, special }) => {
    const rest = unresolved + special;
    return select<WorkspaceChoice>({
      message: selection(`Choose how to resolve ${safe + rest} generated-file conflict(s)`),
      theme: poimenPromptTheme,
      default: safe ? "accept-safe" : "one-by-one",
      choices: [
        {
          value: "accept-safe",
          name: safe ? "Accept All Safe Merges (recommended)" : "Accept All Safe Merges",
          description: `Approve the ${safe} validated safe merge(s) listed above together${rest ? `, then decide the ${rest} remaining file(s) one by one` : ""}.`,
          disabled: safe ? false : "(no validated safe merges)",
        },
        { value: "one-by-one", name: "Review & Accept One by One", description: "Decide every file individually, including the safe merges." },
        {
          value: "unresolved",
          name: "Review Only Unresolved Conflicts",
          description: `Decide only the ${rest} file(s) that are not safe; the safe merges are left unchanged for this run.`,
          disabled: rest ? false : "(no unresolved conflicts)",
        },
        new Separator(),
        { value: "review", name: "Show All Differences", description: "Print every difference and explanation, then choose again." },
        { value: "generated", name: "Use Poimen Version for All", description: "Replace every changed file with the current render; originals are backed up." },
        { value: "keep", name: "Keep Local Version for All", description: "Leave every changed file as it is for this run." },
        new Separator(),
        { value: "cancel", name: "Cancel", description: "Skip this workspace; nothing is written." },
      ],
    });
  },
  fileDecision: ({ proposal, canMerge }) => select<FileChoice>({
    message: selection(`Decide ${proposal.path} (${CATEGORY_LABEL[proposal.category]})`),
    theme: poimenPromptTheme,
    default: canMerge ? "merge" : "diff",
    choices: [
      ...(canMerge ? [{ value: "merge" as const, name: proposal.adoptLocal ? "Accept proposal (keep local file, record its baseline)" : "Accept merge proposal" }] : []),
      { value: "diff" as const, name: "Review Changes" },
      { value: "generated" as const, name: "Use Poimen Version" },
      { value: "keep" as const, name: "Keep Local Version (this run)" },
    ],
  }),
};
