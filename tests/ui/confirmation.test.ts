import { beforeEach, describe, expect, it, mock } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { createYesNoPrompt } from "../../src/ui/confirmation.js";

const confirmMock = mock.fn(async () => true);
const yesNoPrompt = createYesNoPrompt(confirmMock);

describe("CLI yes/no confirmations", () => {
  beforeEach(() => confirmMock.mock.resetCalls());

  it("uses Yes as the default for normal binary approval", async () => {
    await yesNoPrompt("Apply these changes");

    expect(confirmMock).toHaveBeenCalledWith(expect.objectContaining({
      message: "Apply these changes?",
      default: true,
    }));
  });

  it("can render the prompt on a caller-chosen output stream (stderr for --json)", async () => {
    const output = { write() { return true; } } as unknown as NodeJS.WritableStream;
    await createYesNoPrompt(confirmMock, { output })("Record the decision");

    expect(confirmMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Record the decision?" }),
      expect.objectContaining({ output }),
    );
  });

  it("normalizes legacy and current inline hints through the shared prompt", async () => {
    await yesNoPrompt("Apply this setup? [y/N]");
    await yesNoPrompt("Save these changes? [Y/n]");

    expect(confirmMock).toHaveBeenNthCalledWith(1, expect.objectContaining({ message: "Apply this setup?" }));
    expect(confirmMock).toHaveBeenNthCalledWith(2, expect.objectContaining({ message: "Save these changes?" }));
  });

  it("routes every source-level Inquirer confirmation through the shared default", () => {
    const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src");
    const sharedConfirmation = path.join(srcRoot, "ui", "confirmation.ts");
    const nativeAdapter = path.join(srcRoot, "ui", "native-prompts.ts");
    const directImports: string[] = [];

    const walk = (directory: string): void => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          walk(fullPath);
          continue;
        }
        if (!entry.name.endsWith(".ts")) continue;
        const source = fs.readFileSync(fullPath, "utf8");
        if (fullPath !== sharedConfirmation && fullPath !== nativeAdapter && /import\s*\{[^}]*\bconfirm\b[^}]*\}\s*from\s*["']@inquirer\/prompts["']/.test(source)) {
          directImports.push(fullPath);
        }
      }
    };

    walk(srcRoot);
    expect(directImports).toEqual([]);
  });
});
