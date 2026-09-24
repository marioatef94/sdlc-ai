export const STANDALONE_TEST_TYPES = ["smoke", "sanity", "regression", "feature", "full", "custom"] as const;
export type StandaloneTestType = typeof STANDALONE_TEST_TYPES[number];

export interface StandaloneTestRequest {
  type: StandaloneTestType;
  objective?: string;
  scope?: string;
  environment?: string;
  repositories: string[];
}

/** Parse agent-supplied arguments before discovery or execution. No task state is read. */
export function parseStandaloneTestArgs(args: readonly string[]): StandaloneTestRequest {
  const [type, ...rest] = args;
  if (!STANDALONE_TEST_TYPES.includes(type as StandaloneTestType)) {
    throw new Error(`Invalid test type. Use: ${STANDALONE_TEST_TYPES.join(", ")}.`);
  }
  let scope: string | undefined;
  let environment: string | undefined;
  const repositories: string[] = [];
  const words: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i]!;
    if (token === "--scope" || token === "--repo" || token === "--env") {
      const value = rest[++i];
      if (!value || value.startsWith("--")) throw new Error(`${token} requires a value.`);
      if (token === "--scope") {
        if (scope) throw new Error("--scope may be specified only once.");
        scope = value;
      } else if (token === "--env") {
        if (environment) throw new Error("--env may be specified only once.");
        environment = value;
      } else {
        if (repositories.includes(value)) throw new Error(`Duplicate repository: ${value}.`);
        repositories.push(value);
      }
    } else if (token.startsWith("--")) {
      throw new Error(`Unknown test option: ${token}.`);
    } else {
      words.push(token);
    }
  }
  if (type === "custom" && !words.join(" ").trim()) throw new Error("custom requires a testing objective.");
  if (type !== "custom" && words.length) throw new Error("Free-form objective is valid only with custom.");
  if (type === "feature" && !scope) throw new Error("feature requires --scope <feature>.");
  return { type: type as StandaloneTestType, ...(scope ? { scope } : {}), ...(environment ? { environment } : {}), ...(words.length ? { objective: words.join(" ") } : {}), repositories };
}
