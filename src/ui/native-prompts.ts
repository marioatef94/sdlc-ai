import { AsyncLocalStorage } from "node:async_hooks";
import {
  checkbox as nativeCheckbox,
  confirm as nativeConfirm,
  input as nativeInput,
  select as nativeSelect,
  search as nativeSearch,
  password as nativePassword,
  editor as nativeEditor,
  expand as nativeExpand,
  number as nativeNumber,
} from "@inquirer/prompts";

/** Shared cancellation context for one sequential, active native prompt journey.
 * Inquirer 8 cancels through AbortSignal; its Promise has no cancel() method. */
const activeSignal = new AsyncLocalStorage<AbortSignal>();

export function withPromptSignal<T>(signal: AbortSignal, run: () => Promise<T>): Promise<T> {
  return activeSignal.run(signal, run);
}

/** Exposed for prompt adapter validation; no mutation or independent cancellation. */
export function currentPromptSignal(): AbortSignal | undefined { return activeSignal.getStore(); }

function contextual<T extends (config: any, context?: any) => Promise<any>>(native: T): T {
  return ((config: Parameters<T>[0], context?: Parameters<T>[1]) =>
    native(config, { ...context, signal: context?.signal ?? activeSignal.getStore() })) as T;
}

export const checkbox = contextual(nativeCheckbox);
export const confirm = contextual(nativeConfirm);
export const input = contextual(nativeInput);
export const select = contextual(nativeSelect);
export const search = contextual(nativeSearch);
export const password = contextual(nativePassword);
export const editor = contextual(nativeEditor);
export const expand = contextual(nativeExpand);
export const number = contextual(nativeNumber);
