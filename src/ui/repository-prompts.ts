import { confirm, input, select } from "@inquirer/prompts";
import type { Deps } from "../types/index.js";
import { CliError } from "../types/index.js";
import { assertRepositoryId } from "../config/scope.js";
import {
  canonicalRepositoryPaths,
  inferRepositoryRegistrationDefaults,
  prepareRepositoryRegistrations,
  repositoryTypeChoices,
  validateRepositoryRegistrationPath,
  type RepositoryRegistrationInput,
  type RepositoryType,
} from "../workspace/repository-registration.js";
import { createProgressPresenter } from "./progress.js";

export interface RepositoryRegistrationPrompts {
  addRepositoriesNow(initial: boolean): Promise<boolean>;
  repositoryPath(initial?: string): Promise<string>;
  repositoryId(initial?: string): Promise<string>;
  repositoryDisplayName(initial?: string): Promise<string>;
  repositoryType(initial: RepositoryType): Promise<RepositoryType>;
  addAnotherRepository(initial: boolean): Promise<boolean>;
}

export const interactiveRepositoryRegistrationPrompts: RepositoryRegistrationPrompts = {
  addRepositoriesNow: (initial) => confirm({
    message: "Add source repositories to this workspace now?",
    default: initial,
  }),
  repositoryPath: (initial) => input({
    message: "Repository path",
    default: initial,
    required: true,
  }),
  repositoryId: (initial) => input({
    message: "Repository ID (lower-case kebab-case)",
    default: initial,
    required: true,
  }),
  repositoryDisplayName: (initial) => input({
    message: "Display name",
    default: initial,
    required: true,
  }),
  repositoryType: (initial) => select({
    message: "Repository type",
    default: initial,
    choices: repositoryTypeChoices.map((choice) => ({
      value: choice.value,
      name: choice.label,
    })),
  }),
  addAnotherRepository: (initial) => confirm({
    message: "Add another repository?",
    default: initial,
  }),
};

export async function collectRepositoryRegistration(
  controlRoot: string,
  project: any,
  local: any,
  prepared: readonly RepositoryRegistrationInput[],
  prompts: RepositoryRegistrationPrompts,
  deps: Pick<Deps, "out" | "err">,
): Promise<RepositoryRegistrationInput> {
  const progress = createProgressPresenter(deps);
  const existingPaths = canonicalRepositoryPaths(controlRoot, local);
  const preparedState = prepareRepositoryRegistrations(controlRoot, project, local, prepared);
  existingPaths.push(...preparedState.registrations.map((entry) => entry.canonicalPath));

  let configuredPath = "";
  let defaults: ReturnType<typeof inferRepositoryRegistrationDefaults>;
  while (true) {
    configuredPath = (await prompts.repositoryPath()).trim();
    try {
      progress.run(
        "Validating repository path",
        () => validateRepositoryRegistrationPath(controlRoot, configuredPath, existingPaths),
        "Repository path is available",
      );
      defaults = inferRepositoryRegistrationDefaults(controlRoot, configuredPath);
      break;
    } catch (error) {
      if (error instanceof Error && error.name === "ExitPromptError") throw error;
      deps.err(error instanceof Error ? error.message : String(error));
      deps.err("Enter an accessible Git repository path that is not already registered.");
    }
  }

  const knownIds = new Set<string>([
    ...(project.workspace?.repositories ?? []).map((entry: any) => entry.id),
    ...prepared.map((entry) => entry.id),
  ]);
  let id = "";
  while (true) {
    id = (await prompts.repositoryId(defaults.id)).trim();
    try {
      assertRepositoryId(id);
      if (knownIds.has(id)) throw new CliError(`Repository "${id}" is already registered. Choose a different repository ID.`);
      break;
    } catch (error) {
      if (error instanceof Error && error.name === "ExitPromptError") throw error;
      deps.err(error instanceof Error ? error.message : String(error));
      deps.err("Use a stable lower-case kebab-case identifier, for example apollo-external-api.");
    }
  }

  let displayName = "";
  while (!displayName) {
    displayName = (await prompts.repositoryDisplayName(defaults.displayName)).trim();
    if (!displayName) deps.err("Display name is required. The entered value was preserved for correction.");
  }
  const repositoryType = await prompts.repositoryType("unspecified");
  return { path: configuredPath, id, displayName, repositoryType };
}
