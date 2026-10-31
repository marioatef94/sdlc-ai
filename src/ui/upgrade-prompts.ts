import { select } from "./native-prompts.js";
import { poimenPromptTheme, selection } from "./prompt-theme.js";
import { yesNoPrompt } from "./confirmation.js";
import { CATEGORY_LABEL, type SmartProposal } from "../materialization/smart-merge.js";

/** Per-workspace choice when generated files differ from the current render. */
export type WorkspaceChoice = "smart" | "review" | "generated" | "keep" | "cancel";
/** Per-file choice for a change Smart Merge cannot approve as part of the safe group. */
export type FileChoice = "merge" | "generated" | "keep" | "diff";

export interface UpgradePrompts {
  workspaceAction(input: { root: string; safe: number; individual: number }): Promise<WorkspaceChoice>;
  approveSafeGroup(input: { root: string; paths: string[] }): Promise<boolean>;
  fileDecision(input: { proposal: SmartProposal; canMerge: boolean }): Promise<FileChoice>;
}

export const interactiveUpgradePrompts: UpgradePrompts = {
  workspaceAction: ({ safe, individual }) => select<WorkspaceChoice>({
    message: selection(`Choose how to reconcile ${safe + individual} changed generated file(s) (${safe} safe to merge, ${individual} need a decision)`),
    theme: poimenPromptTheme,
    default: "smart",
    choices: [
      { value: "smart", name: "Smart Merge (recommended)", description: "Approve verified safe merges together, then decide each remaining file." },
      { value: "review", name: "Review Changes", description: "Show every difference and explanation, then choose again." },
      { value: "generated", name: "Use Poimen Version", description: "Replace every changed file with the current render; originals are backed up." },
      { value: "keep", name: "Keep Local Version", description: "Leave every changed file as it is for this run." },
      { value: "cancel", name: "Cancel", description: "Skip this workspace; nothing is written." },
    ],
  }),
  approveSafeGroup: ({ paths }) => yesNoPrompt(`Apply ${paths.length} verified safe merge(s)`),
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
