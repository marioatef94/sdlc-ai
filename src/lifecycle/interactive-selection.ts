import { checkbox, select } from "../ui/native-prompts.js";
import { CliError } from "../types/index.js";
import { promptWithNavigation } from "../ui/navigation.js";
import { DELIVERY_PHASES, createWorkflowSelection, previewSelection, type DeliveryPhase, type WorkflowSelection } from "./selection.js";
import type { LifecycleExecutionMode } from "./execution.js";

export interface SelectionPrompts {
  navigation?: boolean;
  pick(): Promise<string[]>;
  decide(): Promise<"confirm" | "edit" | "cancel">;
}

export async function runInteractiveSelection(mode: LifecycleExecutionMode, interactive: boolean, prompts: SelectionPrompts, out: (line: string) => void): Promise<WorkflowSelection | null> {
  if (!interactive) throw new CliError("Custom lifecycle selection requires an interactive session; no task was started.");
  for (;;) {
    let selection: WorkflowSelection;
    try {
      const chosen = await promptWithNavigation(() => prompts.pick(), { allowBack: true, interactiveKeypress: prompts.navigation === true });
      if (chosen.type !== "submit") return null;
      selection = createWorkflowSelection("custom", mode, chosen.value);
    }
    catch (error) { out(`Invalid selection: ${(error as Error).message}`); continue; }
    for (const line of previewSelection(selection)) out(line);
    const decision = await promptWithNavigation(() => prompts.decide(), { allowBack: true, interactiveKeypress: prompts.navigation === true });
    if (decision.type === "cancel") return null;
    if (decision.type === "back") continue;
    if (decision.value === "confirm") return selection;
    if (decision.value === "cancel") return null;
  }
}

export const terminalSelectionPrompts: SelectionPrompts = {
  navigation: true,
  pick: () => checkbox({
    message: "Select Poimen lifecycle phases in order (Space toggles; Enter previews)",
    choices: DELIVERY_PHASES.map((phase, index) => ({ name: `${index + 1}. ${phase.replaceAll("_", " ")}`, value: phase, checked: phase === "requirements" })),
    required: true,
  }) as Promise<DeliveryPhase[]>,
  decide: () => select({ message: "Start this workflow?", choices: [
    { name: "Confirm", value: "confirm" }, { name: "Edit selection", value: "edit" }, { name: "Cancel", value: "cancel" },
  ] }),
};
