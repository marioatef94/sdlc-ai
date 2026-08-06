import { beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const { confirmMock } = vi.hoisted(() => ({
  confirmMock: vi.fn(async () => true),
}));

vi.mock("@inquirer/prompts", () => ({ confirm: confirmMock }));

import { interactiveConfirm, yesNoPrompt } from "../../src/ui/confirmation.js";

describe("CLI yes/no confirmations", () => {
  beforeEach(() => confirmMock.mockClear());

  it("uses Yes as the default so Inquirer renders the (Y/n) hint", async () => {
    await yesNoPrompt("Apply these changes");

    expect(confirmMock).toHaveBeenCalledWith(expect.objectContaining({
      message: "Apply these changes?",
      default: true,
    }));
  });

  it("normalizes legacy and current inline hints through the shared prompt", async () => {
    await interactiveConfirm("Apply this setup? [y/N]");
    await interactiveConfirm("Save these changes? [Y/n]");

    expect(confirmMock).toHaveBeenNthCalledWith(1, expect.objectContaining({ message: "Apply this setup?" }));
    expect(confirmMock).toHaveBeenNthCalledWith(2, expect.objectContaining({ message: "Save these changes?" }));
  });

  it("routes every source-level Inquirer confirmation through the shared default", () => {
    const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src");
    const sharedConfirmation = path.join(srcRoot, "ui", "confirmation.ts");
    const directImports: string[] = [];
    const legacyHints: string[] = [];

    const walk = (directory: string): void => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          walk(fullPath);
          continue;
        }
        if (!entry.name.endsWith(".ts")) continue;
        const source = fs.readFileSync(fullPath, "utf8");
        if (fullPath !== sharedConfirmation && /import\s*\{[^}]*\bconfirm\b[^}]*\}\s*from\s*["']@inquirer\/prompts["']/.test(source)) {
          directImports.push(fullPath);
        }
        if (source.includes("[y/N]")) legacyHints.push(fullPath);
      }
    };

    walk(srcRoot);
    expect(directImports).toEqual([]);
    expect(legacyHints).toEqual([]);
  });
});
