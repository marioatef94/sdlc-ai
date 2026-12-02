import { withPromptSignal } from "./native-prompts.js";

// Inquirer owns terminal input and raw-mode state. Never start a second
// Inquirer prompt alongside the active question merely to detect Escape.

export type NavigationAction<T> =
  | { type: "submit"; value: T }
  | { type: "back" }
  | { type: "cancel" };

export class BackPromptError extends Error {
  override name = "BackPromptError";
}

export class JourneyRestartError extends Error {
  override name = "JourneyRestartError";
}

export class JourneyCancelledError extends Error {
  override name = "JourneyCancelledError";
}

export function requestBack(): never {
  throw new BackPromptError("Back requested");
}

export function isWholeJourneyCancellation(error: unknown): boolean {
  return error instanceof JourneyCancelledError ||
    (error instanceof Error && error.name === "ExitPromptError");
}

/**
 * Back uses Inquirer's supported AbortSignal and the active keypress stream,
 * never an additional Inquirer question. Ctrl+C remains a distinct cancellation.
 * The active native prompt is aborted BEFORE another step can begin.
 */
export async function promptWithNavigation<T>(
  prompt: () => Promise<T>,
  options: { allowBack: boolean; interactiveKeypress: boolean; propagateCancel?: boolean; keypressInput?: Pick<NodeJS.ReadStream, "on" | "off"> },
): Promise<NavigationAction<T>> {
  if (!options.interactiveKeypress || !options.allowBack) {
    try { return { type: "submit", value: await prompt() }; }
    catch (error) {
      if (error instanceof BackPromptError) return { type: "back" };
      if (!options.propagateCancel && error instanceof Error && error.name === "ExitPromptError") return { type: "cancel" };
      throw error;
    }
  }

  const controller = new AbortController();
  const input = options.keypressInput ?? process.stdin;
  let backRequested = false;
  const onKeypress = (_character: string, key: { name?: string; ctrl?: boolean }) => {
    if (key?.name === "escape" && !key.ctrl) {
      backRequested = true;
      controller.abort();
    }
  };
  input.on("keypress", onKeypress);
  try {
    return { type: "submit", value: await withPromptSignal(controller.signal, prompt) };
  } catch (error) {
    if (backRequested && error instanceof Error && error.name === "AbortPromptError") return { type: "back" };
    if (error instanceof BackPromptError) return { type: "back" };
    if (!options.propagateCancel && error instanceof Error && error.name === "ExitPromptError") return { type: "cancel" };
    throw error;
  } finally {
    input.off("keypress", onKeypress);
  }
}

interface HistoryEntry {
  id: string;
  value: unknown;
  editable: boolean;
}

export class NavigationJourney {
  private history: HistoryEntry[] = [];
  private defaults = new Map<string, unknown>();
  private counts = new Map<string, number>();
  private cursor = 0;
  private editing: string | undefined;

  constructor(private readonly confirmFirstStepCancel: () => Promise<boolean>) {}

  beginPass(): void {
    this.counts.clear();
    this.cursor = 0;
  }

  stepId(prefix: string, method: string): string {
    const key = `${prefix}.${method}`;
    const occurrence = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, occurrence);
    return `${key}.${occurrence}`;
  }

  async ask<T>(
    id: string,
    prompt: (restored: T | undefined) => Promise<T>,
    interactiveKeypress: boolean,
    editable = true,
  ): Promise<T> {
    const recorded = this.history[this.cursor];
    if (recorded?.id === id && this.editing !== id) {
      this.cursor += 1;
      return recorded.value as T;
    }

    const prior = this.defaults.get(id) as T | undefined;
    const result = await promptWithNavigation(() => prompt(prior), {
      allowBack: true,
      interactiveKeypress,
    });
    if (result.type === "cancel") throw new JourneyCancelledError();
    if (result.type === "back") {
      let previousEditable = -1;
      for (let index = Math.min(this.cursor, this.history.length) - 1; index >= 0; index -= 1) {
        if (this.history[index]!.editable) {
          previousEditable = index;
          break;
        }
      }
      if (previousEditable < 0) {
        if (await this.confirmFirstStepCancel()) throw new JourneyCancelledError();
        throw new JourneyRestartError();
      }
      const removed = this.history.splice(previousEditable);
      for (const entry of removed) this.defaults.set(entry.id, entry.value);
      this.editing = removed[0]!.id;
      throw new JourneyRestartError();
    }

    if (this.editing === id) {
      if (!sameValue(prior, result.value)) {
        for (const key of this.defaults.keys()) {
          if (key !== id) this.defaults.delete(key);
        }
      }
      this.editing = undefined;
    }
    this.defaults.set(id, result.value);
    this.history.push({ id, value: result.value, editable });
    this.cursor += 1;
    return result.value;
  }
}

export function navigablePrompts<T extends object>(
  prompts: T,
  prefix: string,
  journey: NavigationJourney,
): T {
  const interactiveKeypress = (prompts as { navigation?: boolean }).navigation === true;
  return new Proxy(prompts, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (typeof value !== "function" || property === "navigation") return value;
      return (...originalArgs: unknown[]) => {
        const id = journey.stepId(prefix, String(property));
        return journey.ask(id, (restored) => {
          const args = restoreArgs(originalArgs, restored);
          return Reflect.apply(value, target, args);
        }, interactiveKeypress);
      };
    },
  });
}

export function navigableConfirm(
  confirm: (message: string) => Promise<boolean>,
  journey: NavigationJourney,
): (message: string) => Promise<boolean> {
  let occurrence = 0;
  const interactiveKeypress = (confirm as { navigation?: boolean }).navigation === true;
  return (message) => {
    occurrence += 1;
    const editable = !/^Review the full file list\?/i.test(message.trim());
    return journey.ask(`confirmation.${occurrence}`, (restored) =>
      confirmWithRestoredDefault(confirm, message, restored), interactiveKeypress, editable);
  };
}

async function confirmWithRestoredDefault(
  confirm: (message: string) => Promise<boolean>,
  message: string,
  _restored: boolean | undefined,
): Promise<boolean> {
  return confirm(message);
}

function restoreArgs(args: unknown[], restored: unknown): unknown[] {
  if (restored === undefined) return args;
  if (args.length === 0) return args;
  const next = [...args];
  if (Array.isArray(args[0])) {
    if (Array.isArray(restored)) {
      const chosen = new Set(restored);
      next[0] = (args[0] as Array<Record<string, unknown>>).map((choice) => ({
        ...choice,
        checked: chosen.has(choice.value),
      }));
    } else {
      next[1] = restored;
    }
  } else if (typeof args[0] !== "object" && typeof args[0] === typeof restored) {
    next[0] = restored;
  }
  return next;
}

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function navigationHint(unicode: boolean): string {
  return unicode
    ? "Esc back · Ctrl+C cancel"
    : "Esc back - Ctrl+C cancel";
}
