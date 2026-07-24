import { confirm, input, select } from "@inquirer/prompts";
import type { Deps } from "../types/index.js";
import { CliError } from "../types/index.js";
import { assertRepoId } from "../config/scope.js";
import {
  canonicalRepoPaths,
  inferRepoRegistrationDefaults,
  knowledgePlacementChoices,
  prepareRepoRegistrations,
  repoTypeChoices,
  validateRepoRegistrationPath,
  type RepoRegistrationInput,
  type RepoType,
  type KnowledgePlacementPolicy,
} from "../workspace/repo-registration.js";
import { createProgressPresenter } from "./progress.js";

export interface RepoRegistrationPrompts {
  addReposNow(initial: boolean): Promise<boolean>;
  repoPath(initial?: string): Promise<string>;
  repoId(initial?: string): Promise<string>;
  repoDisplayName(initial?: string): Promise<string>;
  repoType(initial: RepoType): Promise<RepoType>;
  knowledgePlacementPolicy?(initial: KnowledgePlacementPolicy): Promise<KnowledgePlacementPolicy>;
  repoEnabled?(initial: boolean): Promise<boolean>;
  addAnotherRepo(initial: boolean): Promise<boolean>;
}

export const interactiveRepoRegistrationPrompts: RepoRegistrationPrompts = {
  addReposNow: (initial) => confirm({
    message: "Add source repos to this workspace now?",
    default: initial,
  }),
  repoPath: (initial) => input({
    message: "Repo path",
    default: initial,
    required: true,
  }),
  repoId: (initial) => input({
    message: "Repo ID (lower-case kebab-case)",
    default: initial,
    required: true,
  }),
  repoDisplayName: (initial) => input({
    message: "Display name",
    default: initial,
    required: true,
  }),
  repoType: (initial) => select({
    message: "Repo type",
    default: initial,
    choices: repoTypeChoices.map((choice) => ({
      value: choice.value,
      name: choice.label,
    })),
  }),
  knowledgePlacementPolicy: (initial) => select({
    message: "Knowledge placement",
    default: initial,
    choices: knowledgePlacementChoices.map((choice) => ({
      value: choice.value,
      name: choice.label,
    })),
  }),
  repoEnabled: (initial) => confirm({
    message: "Enable this repo?",
    default: initial,
  }),
  addAnotherRepo: (initial) => confirm({
    message: "Add another repo?",
    default: initial,
  }),
};

export async function collectRepoRegistration(
  controlRoot: string,
  project: any,
  local: any,
  prepared: readonly RepoRegistrationInput[],
  prompts: RepoRegistrationPrompts,
  deps: Pick<Deps, "out" | "err">,
): Promise<RepoRegistrationInput> {
  const progress = createProgressPresenter(deps);
  const existingPaths = canonicalRepoPaths(controlRoot, local);
  const preparedState = prepareRepoRegistrations(controlRoot, project, local, prepared);
  existingPaths.push(...preparedState.registrations.map((entry) => entry.canonicalPath));

  let configuredPath = "";
  let defaults: ReturnType<typeof inferRepoRegistrationDefaults>;
  while (true) {
    configuredPath = (await prompts.repoPath()).trim();
    try {
      progress.run(
        "Validating repo path",
        () => validateRepoRegistrationPath(controlRoot, configuredPath, existingPaths),
        "Repo path is available",
      );
      defaults = inferRepoRegistrationDefaults(controlRoot, configuredPath);
      break;
    } catch (error) {
      if (error instanceof Error && error.name === "ExitPromptError") throw error;
      deps.err(error instanceof Error ? error.message : String(error));
      deps.err("Enter an accessible Git repo path that is not already registered.");
    }
  }

  const knownIds = new Set<string>([
    ...(project.workspace?.repos ?? []).map((entry: any) => entry.id),
    ...prepared.map((entry) => entry.id),
  ]);
  let id = "";
  while (true) {
    id = (await prompts.repoId(defaults.id)).trim();
    try {
      assertRepoId(id);
      if (knownIds.has(id)) throw new CliError(`Repo "${id}" is already registered. Choose a different repo ID.`);
      break;
    } catch (error) {
      if (error instanceof Error && error.name === "ExitPromptError") throw error;
      deps.err(error instanceof Error ? error.message : String(error));
      deps.err("Use a stable lower-case kebab-case identifier, for example apollo-external-api.");
    }
  }

  let displayName = "";
  while (!displayName) {
    displayName = (await prompts.repoDisplayName(defaults.displayName)).trim();
    if (!displayName) deps.err("Display name is required. The entered value was preserved for correction.");
  }
  const repoType = await prompts.repoType("unspecified");
  const knowledgePlacementPolicy = await prompts.knowledgePlacementPolicy?.("target-repo") ?? "target-repo";
  const enabled = await prompts.repoEnabled?.(true) ?? true;
  return { path: configuredPath, id, displayName, repoType, knowledgePlacementPolicy, enabled };
}
