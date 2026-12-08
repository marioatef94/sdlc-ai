import { checkbox, input, select } from "./native-prompts.js";
import type { Deps } from "../types/index.js";
import { CliError } from "../types/index.js";
import { assertRepoId } from "../config/scope.js";
import {
  canonicalRepoPaths,
  splitRepoPathList,
  expandHomePath,
  inferRepoRegistrationDefaults,
  knowledgePlacementChoices,
  prepareRepoRegistrations,
  repoTypeChoices,
  validateRepoRegistrationPath,
  type RepoRegistrationInput,
  type RepoType,
  type KnowledgePlacementPolicy,
} from "../workspace/repo-registration.js";
import { RepoPathError } from "../workspace/repo-binding.js";
import { createProgressPresenter } from "./progress.js";
import { checkboxPromptTheme, poimenPromptTheme, question, selection } from "./prompt-theme.js";
import { yesNoPrompt } from "./confirmation.js";

export interface RepoRegistrationPrompts {
  readonly navigation?: boolean;
  /** Values come from flags: a failed validation can never change on retry, so fail fast. */
  readonly scripted?: boolean;
  addReposNow(initial: boolean): Promise<boolean>;
  repoPath(initial?: string): Promise<string>;
  repoId(initial?: string): Promise<string>;
  repoDisplayName(initial?: string): Promise<string>;
  repoType(initial: RepoType): Promise<RepoType>;
  knowledgePlacementPolicy?(initial: KnowledgePlacementPolicy): Promise<KnowledgePlacementPolicy>;
  confirmRoutingOnly?(): Promise<boolean>;
  repoEnabled?(initial: boolean): Promise<boolean>;
  baseBranch?(initial: string): Promise<string>;
  addAnotherRepo(initial: boolean): Promise<boolean>;
  /** Optional: extra folders (any location) to scan for Git repositories. Empty skips. */
  discoveryRoots?(controlRoot: string): Promise<string[]>;
  /** Optional: confirm which discovered repositories to register. */
  selectDiscovered?(candidates: ReadonlyArray<{ value: string; name: string }>): Promise<string[]>;
  /** Optional: repository paths typed by hand, one or many. */
  manualRepoPaths?(controlRoot: string): Promise<string[]>;
}

/** The typed path-list questions; relative answers are read against the control root. */
export function repoPathListPrompts(ask: (message: string) => Promise<string>): Required<Pick<RepoRegistrationPrompts, "discoveryRoots" | "manualRepoPaths">> {
  return {
    discoveryRoots: async (controlRoot) => splitRepoPathList(await ask(question("Other folders to scan for repos (comma-separated, optional; ~ is expanded)")), controlRoot),
    manualRepoPaths: async (controlRoot) => splitRepoPathList(await ask(question("Repo paths to add by hand (comma-separated, optional; ~ is expanded)")), controlRoot),
  };
}

export const interactiveRepoRegistrationPrompts: RepoRegistrationPrompts = {
  navigation: true,
  addReposNow: (_initial) => yesNoPrompt("Add source repos to this workspace now"),
  repoPath: (initial) => input({
    message: question("Repo path"),
    default: initial,
    required: true,
    theme: poimenPromptTheme,
  }),
  repoId: (initial) => input({
    message: question("Repo ID"),
    default: initial,
    required: true,
    theme: poimenPromptTheme,
  }),
  repoDisplayName: (initial) => input({
    message: question("Display name"),
    default: initial,
    required: true,
    theme: poimenPromptTheme,
  }),
  repoType: (initial) => select({
    message: selection("Select the repo type"),
    default: initial,
    choices: repoTypeChoices.map((choice) => ({
      value: choice.value,
      name: choice.label,
    })), theme: poimenPromptTheme,
  }),
  knowledgePlacementPolicy: (initial) => select({
    message: selection("Select the knowledge placement"),
    default: initial,
    choices: knowledgePlacementChoices.map((choice) => ({
      value: choice.value,
      name: choice.label,
    })), theme: poimenPromptTheme,
  }),
  confirmRoutingOnly: () => yesNoPrompt("Continue with reference-only registration"),
  repoEnabled: (_initial) => yesNoPrompt("Enable this repo"),
  baseBranch: (initial) => input({
    message: question("Base branch"),
    default: initial,
    required: true,
    theme: poimenPromptTheme,
  }),
  addAnotherRepo: (_initial) => yesNoPrompt("Register another repo"),
  ...repoPathListPrompts((message) => input({ message, default: "", theme: poimenPromptTheme })),
  selectDiscovered: (candidates) => checkbox({
    message: selection("Select discovered repos to register (space to toggle; none to skip)"),
    choices: candidates.map((candidate) => ({ value: candidate.value, name: candidate.name })),
    theme: checkboxPromptTheme(),
  }),
};

/** Values for a fully scripted, non-interactive registration of exactly one repo. */
export interface ScriptedRepoValues {
  path: string;
  id?: string;
  displayName?: string;
  repoType?: RepoType;
  knowledgePlacementPolicy?: KnowledgePlacementPolicy;
  enabled?: boolean;
  baseBranch?: string;
}

/** Prompt set that answers from flags (falling back to the same defaults the wizard proposes). */
export function scriptedRepoRegistrationPrompts(values: ScriptedRepoValues): RepoRegistrationPrompts {
  return {
    scripted: true,
    addReposNow: async () => true,
    repoPath: async () => values.path,
    repoId: async (initial) => values.id ?? initial ?? "",
    repoDisplayName: async (initial) => values.displayName ?? initial ?? "",
    repoType: async (initial) => values.repoType ?? initial,
    knowledgePlacementPolicy: async (initial) => values.knowledgePlacementPolicy ?? initial,
    confirmRoutingOnly: async () => true,
    repoEnabled: async (initial) => values.enabled ?? initial,
    baseBranch: async (initial) => values.baseBranch ?? initial,
    addAnotherRepo: async () => false,
  };
}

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
      if (!(error instanceof RepoPathError)) throw error;
      if (prompts.scripted) throw new CliError(`${error.message} (--path ${configuredPath})`);
      deps.err(`${error.message} (path: ${configuredPath})`);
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
      if (prompts.scripted) throw error instanceof CliError ? error : new CliError(String(error));
      deps.err(error instanceof Error ? error.message : String(error));
      deps.err("Use a stable lower-case kebab-case identifier, for example apollo-external-api.");
    }
  }

  let displayName = "";
  while (!displayName) {
    displayName = (await prompts.repoDisplayName(defaults.displayName)).trim();
    if (!displayName && prompts.scripted) throw new CliError("Display name is required: pass --display-name <name>.");
    if (!displayName) deps.err("Display name is required. The entered value was preserved for correction.");
  }
  const repoType = await prompts.repoType("unspecified");
  let knowledgePlacementPolicy: KnowledgePlacementPolicy = "target-repo";
  while (true) {
    deps.out("Knowledge placement determines where generated business and technical");
    deps.out("knowledge may be stored for this repo.");
    deps.out("");
    deps.out("Target repo stores detailed knowledge with the repo.");
    deps.out("Reference-only creates no permanent Poimen files in the referenced repo.");
    deps.out("");
    deps.out("PLACEMENT       STORAGE");
    knowledgePlacementPolicy = await prompts.knowledgePlacementPolicy?.("target-repo") ?? "target-repo";
    if (knowledgePlacementPolicy !== "reference-only") break;
    deps.out("");
    deps.out("Reference-only registration permits only explicit task-scoped read-only inspection");
    deps.out("and never promotes findings to approved persistent knowledge automatically.");
    if (await prompts.confirmRoutingOnly?.()) break;
    deps.out("Reference-only was not confirmed. Select the knowledge placement again.");
  }
  const enabled = await prompts.repoEnabled?.(true) ?? true;
  const inheritedBase = project.source_control?.default_base_branch ?? "master";
  const baseBranch = (await prompts.baseBranch?.(inheritedBase) ?? inheritedBase).trim();
  return { path: configuredPath, id, displayName, repoType, knowledgePlacementPolicy, enabled, baseBranch };
}

/**
 * Discovery-first registration shared by setup and `config`: scan bounded roots, let the human
 * confirm discovered repos and add paths by hand, then return validated inputs. Returns undefined
 * when the prompts do not support discovery so callers keep their existing one-by-one flow.
 */
export async function collectDiscoveredRegistrations(
  controlRoot: string, project: any, local: any, prior: readonly RepoRegistrationInput[],
  prompts: RepoRegistrationPrompts, deps: Pick<Deps, "out" | "err">,
): Promise<RepoRegistrationInput[] | undefined> {
  if (!prompts.selectDiscovered || !prompts.manualRepoPaths) return undefined;
  const { discoverRepositories, registrationInputsFromPaths } = await import("../workspace/repo-discovery.js");
  const extraRoots = prompts.discoveryRoots ? await prompts.discoveryRoots(controlRoot) : [];
  const registered = new Set(canonicalRepoPaths(controlRoot, local));
  const candidates = discoverRepositories(controlRoot, extraRoots).filter((candidate) => !registered.has(candidate.path));
  let chosen: string[] = [];
  if (candidates.length) {
    deps.out(`Found ${candidates.length} Git repo${candidates.length === 1 ? "" : "s"} (read-only scan; nothing is registered yet):`);
    chosen = await prompts.selectDiscovered(candidates.map((candidate) => ({
      value: candidate.path,
      name: `${candidate.suggestedId}  ${candidate.path}  [${candidate.kind}${candidate.monorepo ? ", monorepo" : ""}]`,
    })));
  } else deps.out("No unregistered Git repos were found in the scanned folders.");
  // One mistyped path must not abort the wizard: report it and ask again (bounded), keeping the valid choices.
  const MAX_ATTEMPTS = 5;
  for (let attempt = 1; ; attempt += 1) {
    const manual = await prompts.manualRepoPaths(controlRoot);
    try {
      return registrationInputsFromPaths(controlRoot, project, local, prior, [...chosen, ...manual]);
    } catch (error) {
      // Only a typed path can be corrected by asking again; every other error surfaces.
      const typed = error instanceof RepoPathError && error.repoPath !== undefined && manual.map(expandHomePath).includes(error.repoPath);
      if (!typed || prompts.scripted || attempt >= MAX_ATTEMPTS) throw error;
      deps.err(error.message);
      deps.err("Enter the corrected repo paths (or leave empty to skip the typed ones).");
    }
  }
}
